import { useEffect, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import type { Book, Chapter } from "../types";

// Chapter text for the bundled library is not part of the JS bundle. It is fetched the first
// time a book is opened and then kept in memory for the rest of the session.
const chapterCache = new Map<string, Chapter[]>();

export function needsLibraryContent(book: Book): boolean {
  return !!book.contentUrl && (!book.chapters || book.chapters.length === 0);
}

interface Props {
  book: Book;
  onBack: () => void;
  children: (fullBook: Book) => ReactNode;
}

export default function LibraryBookLoader({ book, onBack, children }: Props) {
  const [chapters, setChapters] = useState<Chapter[] | null>(chapterCache.get(book.id) ?? null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (chapterCache.has(book.id)) {
      setChapters(chapterCache.get(book.id)!);
      return;
    }
    let cancelled = false;
    setError(false);
    setChapters(null);
    fetch(book.contentUrl!)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data: { chapters: Chapter[] }) => {
        if (!Array.isArray(data.chapters) || data.chapters.length === 0) throw new Error("empty");
        chapterCache.set(book.id, data.chapters);
        if (!cancelled) setChapters(data.chapters);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [book.id, book.contentUrl, attempt]);

  if (chapters) return <>{children({ ...book, chapters })}</>;

  return (
    <div className="min-h-[70svh] flex flex-col items-center justify-center gap-4 px-6 text-center bg-[#FAF8F2] text-[#19334A]">
      {error ? (
        <>
          <p className="text-sm font-bold">We couldn't load “{book.title}”. Check your connection and try again.</p>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => setAttempt((n) => n + 1)}
              className="px-5 h-11 rounded-xl bg-[#FE987A] font-bold text-sm text-[#19334A] hover:bg-[#F5865F]"
            >
              Try again
            </button>
            <button
              type="button"
              onClick={onBack}
              className="px-5 h-11 rounded-xl border border-[#DCD9D0] font-bold text-sm hover:bg-white"
            >
              Back to library
            </button>
          </div>
        </>
      ) : (
        <>
          <Loader2 className="w-7 h-7 animate-spin text-[#016271]" />
          <p className="text-sm font-semibold">Opening “{book.title}”…</p>
        </>
      )}
    </div>
  );
}
