import React, { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import NaraLogo from "./NaraLogo";
import { Book, UserPreferences, Bookmark, ReadingPosition, FocusModeType, CharacterCard, ConceptCard, ThemeOption } from "../types";
import { SAMPLE_BOOKS, DIFFICULTY_SPECS, WORD_DICTIONARY } from "../data/books";
import {
  X,
  Volume2,
  Play,
  Pause,
  Ruler,
  Highlighter,
  Sliders,
  ChevronLeft,
  ChevronRight,
  Bookmark as BookmarkIcon,
  HelpCircle,
  Sparkles,
  ArrowLeft,
  Smile,
  Maximize2,
  FileText,
  RotateCcw,
  BookOpen,
  User,
  Loader2
} from "lucide-react";

interface ReaderViewProps {
  book: Book;
  preferences: UserPreferences;
  onUpdatePreferences: (updated: UserPreferences) => void;
  onBackToDashboard: () => void;
  bookmarks: Bookmark[];
  onAddBookmark: (b: Bookmark) => void;
  currentPosition: ReadingPosition;
  onUpdatePosition: (pos: ReadingPosition) => void;
  onReadingMinute: () => void;
}

// Splits a paragraph into sentences without ever losing characters. The old regex dropped any text
// where a full stop was not followed by a space (e.g. "Bistritz.--Left" or "P. M., on"), which
// silently removed words from classic texts. Each sentence keeps its trailing whitespace.
function splitSentences(text: string): string[] {
  const out: string[] = [];
  let cur = "";
  let ended = false;
  for (const tok of text.split(/(\s+)/)) {
    if (tok === "") continue;
    if (/^\s+$/.test(tok)) {
      cur += tok;
      if (ended) { out.push(cur); cur = ""; ended = false; }
    } else {
      if (ended) { out.push(cur); cur = ""; ended = false; }
      cur += tok;
      ended = /[.!?]+["'”’)\]]*$/.test(tok);
    }
  }
  if (cur) out.push(cur);
  return out.length > 0 ? out : [text];
}

// ── Syllable splitting (rule-based English approximation, no library) ─────────
// Returns the syllables of one run of letters. Used by the "Syllable Breaks" toggle.
const SYL_ONSETS = [
  "bl","br","ch","cl","cr","dr","fl","fr","gl","gr","pl","pr","sc","sh","sk","sl","sm","sn",
  "sp","st","sw","th","tr","tw","wh","wr","ph","gh","qu","str","spr","scr","spl","thr","shr","chr","sph",
];
function splitSyllables(run: string): string[] {
  const w = run.toLowerCase();
  const n = w.length;
  const isV = (i: number): boolean => {
    const c = w[i];
    if (c === "y") return i > 0;                    // "y" is a vowel except at the start
    if (c === "u" && i > 0 && w[i - 1] === "q") return false; // "qu" counts as a consonant sound
    return "aeiou".includes(c);
  };
  // 1. Vowel groups = syllable nuclei
  const groups: [number, number][] = [];
  for (let i = 0; i < n; ) {
    if (isV(i)) {
      let j = i;
      while (j < n && isV(j)) j++;
      groups.push([i, j]);
      i = j;
    } else i++;
  }
  // 2. Silent endings don't make a syllable of their own (make, walked) — but "-le" does (ta·ble)
  if (groups.length > 1) {
    const [s, e] = groups[groups.length - 1];
    if (e === n && e - s === 1 && w[s] === "e" && s > 0 && !isV(s - 1)) {
      if (!(w[s - 1] === "l" && s > 1 && !isV(s - 2))) groups.pop();
    } else if (e === n - 1 && e - s === 1 && w[s] === "e" && w[n - 1] === "d" && s > 0 && !"td".includes(w[s - 1]) && !isV(s - 1)) {
      groups.pop();
    }
  }
  if (groups.length < 2) return [run];
  // 3. Decide where the consonants between two vowel groups get cut
  const cuts: number[] = [];
  for (let k = 0; k < groups.length - 1; k++) {
    const from = groups[k][1];
    const to = groups[k + 1][0];
    const cl = w.slice(from, to);
    if (cl.length === 0) continue;
    let cut = to - 1;                               // V-CV  (fa·mi·ly)
    if (cl.length >= 2) {
      let onsetLen = 1;                             // VC-CV (rab·bit, gar·den)
      const isFinalLe = groups[k + 1][1] === n && w[n - 1] === "e" && w[n - 2] === "l";
      if (isFinalLe) {
        onsetLen = 2;                               // lit·tle, ta·ble
      } else if (cl.startsWith("ck")) {
        onsetLen = cl.length - 2;                   // pock·et
      } else {
        for (const len of [3, 2]) {
          if (len <= cl.length - 1 && SYL_ONSETS.includes(cl.slice(-len))) { onsetLen = len; break; }
        }
      }
      if (/^io/.test(w.slice(to)) && /[tsc]$/.test(cl)) onsetLen = 1; // ques·tion, men·tion
      cut = to - onsetLen;
    }
    cuts.push(cut);
  }
  // 4. "-ing" is always its own syllable (read·ing, sing·ing)
  if (w.endsWith("ing") && n >= 6 && groups.some((g) => g[1] <= n - 3)) {
    const baseEnd = Math.max(...groups.filter((g) => g[1] <= n - 3).map((g) => g[1]));
    for (let i = cuts.length - 1; i >= 0; i--) if (cuts[i] >= baseEnd) cuts.splice(i, 1);
    cuts.push(n - 3);
  }
  const out: string[] = [];
  let last = 0;
  for (const c of Array.from(new Set(cuts)).sort((a, b) => a - b)) {
    if (c <= last || c >= n) continue;
    out.push(run.slice(last, c));
    last = c;
  }
  out.push(run.slice(last));
  return out;
}

export default function ReaderView({
  book,
  preferences,
  onUpdatePreferences,
  onBackToDashboard,
  bookmarks,
  onAddBookmark,
  currentPosition,
  onUpdatePosition,
  onReadingMinute,
}: ReaderViewProps) {
  // Safe defaults for new prefs — backward compatible with old saved preferences
  const safePrefs = {
    ...preferences,
    letterSpacing: preferences.letterSpacing ?? 0.05,
    wordSpacing: preferences.wordSpacing ?? 0.1,
    bionicReading: preferences.bionicReading ?? false,
    syllableBreaking: preferences.syllableBreaking ?? false,
  };
  // Navigation State
  // localChapterId must be declared BEFORE effectiveChapterId which depends on it
  const [localChapterId, setLocalChapterId] = useState<string | null>(null);
  // Reset local override whenever the book changes — prevents a stale chapter id
  // from a previously-opened book leaking into a new book's chapter resolution
  useEffect(() => {
    setLocalChapterId(null);
  }, [book.id]);
  const effectiveChapterId = localChapterId || currentPosition.chapterId;
  const activeChapterIndex = book.chapters.findIndex((c) => c.id === effectiveChapterId);
  const safeChapterIndex = activeChapterIndex >= 0 ? activeChapterIndex : 0;
  const activeChapter = book.chapters[safeChapterIndex];
  const activeParagraphIndex = currentPosition.paragraphIndex;
  const isCurrentlyBookmarked = bookmarks.some(
    b => b.bookId === book.id &&
         b.chapterId === effectiveChapterId &&
         b.paragraphIndex === activeParagraphIndex
  );

  // ── Lazy chapter loading ─────────────────────────────────────────────────
  // Chapters arrive as empty stubs (content: []) from the library.
  // Content is generated one chapter at a time, on demand, as the user reads.
  const [chapterContents, setChapterContents] = useState<Record<string, string[]>>({});
  const [chapterLoadingId, setChapterLoadingId] = useState<string | null>(null);
  const [chapterErrorId, setChapterErrorId] = useState<string | null>(null);

  // Resolve the active chapter's text: prefer freshly-generated content,
  // fall back to whatever the book already contains (SAMPLE_BOOKS or cached).
  const activeChapterContent: string[] =
    (chapterContents[activeChapter?.id] ?? []).length > 0
      ? chapterContents[activeChapter.id]
      : (activeChapter?.content ?? []);

  // Reading Mode Aids
  const [focusMode, setFocusMode] = useState<FocusModeType>("normal");
  const [showRuler, setShowRuler] = useState<boolean>(false);
  const [rulerTop, setRulerTop] = useState<number>(300);
  const [rulerBox, setRulerBox] = useState<{ left: number; width: number } | null>(null);
  // Read Window: a see-through band fixed to the screen that the reader moves; everything else in the card is dimmed
  const [windowTop, setWindowTop] = useState<number>(260);
  const [windowCanvas, setWindowCanvas] = useState<{ left: number; width: number; top: number; bottom: number } | null>(null);
  const [showToolbarSettings, setShowToolbarSettings] = useState<boolean>(false);
  
  // Word Info Dialog state
  const [selectedWord, setSelectedWord] = useState<string | null>(null);
  const [wordDetails, setWordDetails] = useState<{ definition: string; pronunciation: string; example: string; simple: string } | null>(null);

  // Read Along / Audio Engine Simulation state
  const [isPlayingAudio, setIsPlayingAudio] = useState<boolean>(false);
  const [audioSpeed, setAudioSpeed] = useState<number>(1.0);
  const [highlightedSentenceIndex, setHighlightedSentenceIndex] = useState<number>(0);
  const audioIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const hasSpokenRef = useRef<boolean>(false); // true once speech has started, so later sentences get a natural pause first

  // Real dynamic Speech Synthesis voice list
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);

  useEffect(() => {
    if (typeof window !== "undefined" && window.speechSynthesis) {
      const getSpeechVoices = () => {
        const vList = window.speechSynthesis.getVoices();
        setAvailableVoices(vList);
      };
      getSpeechVoices();
      if (window.speechSynthesis.onvoiceschanged !== undefined) {
        window.speechSynthesis.onvoiceschanged = getSpeechVoices;
      }
    }
  }, []);

  // AI premium assistance overlays
  const [aiSimplifyOverlay, setAiSimplifyOverlay] = useState<{ paragraphIndex: number; simplifiedText: string } | null>(null);
  const [aiSimplifyLoading, setAiSimplifyLoading] = useState<boolean>(false);
  const [simplifyLevel, setSimplifyLevel] = useState<"little" | "lot" | "child">("little");

  const [aiExplainText, setAiExplainText] = useState<string>("");
  const [aiExplainOutput, setAiExplainOutput] = useState<string | null>(null);
  const [aiExplainLoading, setAiExplainLoading] = useState<boolean>(false);

  const [aiSummaryOutput, setAiSummaryOutput] = useState<{ keyIdeas: string[]; mainEvents: string[]; characterUpdates: string[] } | null>(null);
  const [aiSummaryLoading, setAiSummaryLoading] = useState<boolean>(false);
  const [showSummaryModal, setShowSummaryModal] = useState<boolean>(false);

  // Quick settings tabs toggle
  const [activeSideDrawer, setActiveSideDrawer] = useState<"none" | "dictionary" | "aichat" | "memory">("none");

  // Keep track of reading duration
  useEffect(() => {
    const timer = setInterval(() => {
      onReadingMinute();
    }, 60000); // Trigger physical reading minute every 60s
    return () => clearInterval(timer);
  }, [onReadingMinute]);

  // Handle CSS class variables for typography
  const textFontStyles: Record<string, string> = {
    Lexend: "font-lexend",
    OpenDyslexic: "font-dyslexic",
    Atkinson: "font-atkinson",
    Inter: "font-inter",
  };

  const themeClasses: Record<string, string> = {
    cream: "bg-[#FFFFFF] text-[#111111] border-[#C5C2B8]",
    yellow: "bg-[#FFFDE5] text-[#000000] border-[#D2CCA9]",
    blue: "bg-[#EEF5FA] text-[#0A192F] border-[#AFC3D4]",
    sepia: "bg-[#F4EAD4] text-[#2D1910] border-[#CCD2B8]",
    dark: "bg-[#1E1F22] text-[#FFFFFF] border-[#383A40]",
  };

  const themeConfigNames = {
    cream: "White",
    yellow: "Soft Yellow",
    blue: "Soft Ice Blue",
    sepia: "Classic Sepia",
    dark: "Midnight Grey / Dark",
  };

  const isDark = preferences.theme === "dark";
  const isYellow = preferences.theme === "yellow";
  const isBlue = preferences.theme === "blue";
  const isSepia = preferences.theme === "sepia";

  // Dynamic system style lookups for entire workspace Shell
  const shellBgClass = isDark 
    ? "bg-[#121214] text-[#E1E4EA]" 
    : isYellow 
    ? "bg-[#FFFDE5] text-[#1D1B11]" 
    : isBlue 
    ? "bg-[#EEF5FA] text-[#1B2A4A]" 
    : isSepia 
    ? "bg-[#F4EAD4] text-[#3E2723]" 
    : "bg-[#FFFFFF] text-[#111111]"; // White

  const headerBgClass = isDark 
    ? "bg-[#1C1E22]/90 border-[#2D3139] text-[#FFFFFF]" 
    : isYellow 
    ? "bg-[#FFFDE5]/90 border-[#D2CCA9] text-[#000000]" 
    : isBlue 
    ? "bg-[#EEF5FA]/90 border-[#AFC3D4] text-[#0A192F]" 
    : isSepia 
    ? "bg-[#F4EAD4]/90 border-[#CCD2B8] text-[#2D1910]" 
    : "bg-white/90 border-[#DCD9D0] text-[#111111]";

  const cardBgClass = isDark 
    ? "bg-[#1A1D21] border-[#2D3139] text-[#E1E4EA]" 
    : isYellow 
    ? "bg-white border-[#E8E3CD]" 
    : isBlue 
    ? "bg-white border-[#D0DFEB]" 
    : isSepia 
    ? "bg-[#FDFBF4] border-[#DFCEB3]" 
    : "bg-white border-[#DCD9D0]";

  const buttonClass = isDark
    ? "bg-[#252830] text-[#E1E4EA] hover:bg-[#323642] border-[#2D3139]"
    : isSepia
    ? "bg-[#FDFBF4] text-[#3E2723] hover:bg-[#ECE0C6] border-[#DFCEB3]"
    : "bg-white text-stone-700 hover:bg-stone-50 border-[#DCD9D0]";

  const labelClass = isDark ? "text-[#BAC1CC]" : "text-[#555555]";
  const mutedTextClass = isDark ? "text-[#A5AAB5]" : "text-[#666666]";
  const textPrimary = isDark ? "text-white" : isYellow ? "text-black" : isBlue ? "text-[#0A192F]" : isSepia ? "text-[#2D1910]" : "text-[#111111]";
  const textSecondary = isDark ? "text-[#BAC1CC]" : isYellow ? "text-[#2F2A15]" : isBlue ? "text-[#1E2D4A]" : isSepia ? "text-[#4A3525]" : "text-[#444444]";
  const textTertiary = isDark ? "text-[#7B818F]" : isYellow ? "text-[#5D5030]" : isBlue ? "text-[#4A5B7E]" : isSepia ? "text-[#6D5A4E]" : "text-[#666666]";

  // ── Per-chapter content generation ──────────────────────────────────────
  // Called when a user taps a chapter tab that has no content yet.
  // Only one generation runs at a time; subsequent taps queue naturally.
  const generateChapterContent = async (
    chapter: { id: string; title: string; content?: string[] },
    chapterIndex: number
  ) => {
    if (chapterLoadingId) return; // one at a time
    const alreadyLoaded =
      (chapterContents[chapter.id] ?? []).length > 0 ||
      (chapter.content?.length ?? 0) > 0;
    if (alreadyLoaded) return;

    setChapterLoadingId(chapter.id);
    setChapterErrorId(null);
    try {
      const res = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "claude-sonnet-4-6",
          max_tokens: 1200,
          messages: [{
            role: "user",
            content: `Write Chapter ${chapterIndex + 1} of an original dyslexia-friendly reading guide for "${book.title}" by ${book.author}. This chapter is titled "${chapter.title}". Write a natural number of short paragraphs (2-3 sentences each, plain vocabulary) — let the chapter's own pacing decide the length, typically 3 to 10 paragraphs. An eventful chapter can run longer; a short transitional one can be brief. Don't pad it artificially and don't cut it short to hit a target. Do NOT copy text from the original — write fresh original prose inspired by the book's themes and characters. Return ONLY valid JSON in this shape: {"content":["paragraph text","paragraph text"]} — include as many array entries as the chapter naturally needs.`
          }]
        })
      });
      if (!res.ok) throw new Error("API error");
      const data = await res.json();
      const rawText = data.content?.[0]?.text || "{}";
      const parsed = JSON.parse(rawText.replace(/```json|```/g, "").trim());
      const paragraphs: string[] = parsed.content ?? [];
      if (!paragraphs.length) throw new Error("Empty response");

      setChapterContents(prev => ({ ...prev, [chapter.id]: paragraphs }));

      // Persist generated content to localStorage so it survives navigation away and back
      try {
        const cached = JSON.parse(localStorage.getItem("lumina_cached_books") || "[]");
        const bIdx = cached.findIndex((b: Book) => b.id === book.id);
        if (bIdx >= 0) {
          cached[bIdx] = {
            ...cached[bIdx],
            chapters: (cached[bIdx].chapters as Array<{ id: string; title: string; content: string[] }>).map(ch =>
              ch.id === chapter.id ? { ...ch, content: paragraphs } : ch
            )
          };
          localStorage.setItem("lumina_cached_books", JSON.stringify(cached));
        }
      } catch {}
    } catch {
      setChapterErrorId(chapter.id);
    } finally {
      setChapterLoadingId(null);
    }
  };

  // Auto-load whichever chapter the user is currently on.
  // Fires on mount and whenever the active chapter changes (tap, swipe, arrow).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!activeChapter) return;
    const hasContent =
      (chapterContents[activeChapter.id] ?? []).length > 0 ||
      (activeChapter.content?.length ?? 0) > 0;
    if (!hasContent && chapterLoadingId !== activeChapter.id) {
      generateChapterContent(activeChapter, safeChapterIndex);
    }
  // We intentionally exclude generateChapterContent from deps (redefined each render)
  // and use activeChapter.id + safeChapterIndex as the meaningful signals.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeChapter?.id, safeChapterIndex]);

  // Chapter Navigation Handler
  const goToNextChapter = () => {
    if (safeChapterIndex < book.chapters.length - 1) {
      const nextCh = book.chapters[safeChapterIndex + 1];
      setLocalChapterId(nextCh.id);
      onUpdatePosition({ bookId: book.id, chapterId: nextCh.id, paragraphIndex: 0 });
      setHighlightedSentenceIndex(0);
      setIsPlayingAudio(false);
      setAiSimplifyOverlay(null);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const goToPrevChapter = () => {
    if (safeChapterIndex > 0) {
      const prevCh = book.chapters[safeChapterIndex - 1];
      setLocalChapterId(prevCh.id);
      onUpdatePosition({ bookId: book.id, chapterId: prevCh.id, paragraphIndex: 0 });
      setHighlightedSentenceIndex(0);
      setIsPlayingAudio(false);
      setAiSimplifyOverlay(null);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const jumpToChapter = (chapterId: string) => {
    setLocalChapterId(chapterId);
    onUpdatePosition({ bookId: book.id, chapterId, paragraphIndex: 0 });
    setHighlightedSentenceIndex(0);
    setIsPlayingAudio(false);
    setAiSimplifyOverlay(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // Shared logic: advance/retreat one page within the chapter, or roll over to the next/prev chapter
  const goToNextPage = () => {
    if (activeParagraphIndex < activeChapterContent.length - 1) {
      onUpdatePosition({ ...currentPosition, paragraphIndex: activeParagraphIndex + 1 });
    } else {
      goToNextChapter();
    }
  };
  const goToPrevPage = () => {
    if (activeParagraphIndex > 0) {
      onUpdatePosition({ ...currentPosition, paragraphIndex: activeParagraphIndex - 1 });
    } else {
      goToPrevChapter();
    }
  };

  // Swipe gesture support — touch (mobile) and mouse drag (desktop)
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);
  const [swipeOffset, setSwipeOffset] = useState(0);
  const SWIPE_THRESHOLD = 70;

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
  };
  const handleTouchMove = (e: React.TouchEvent) => {
    if (touchStartX.current === null) return;
    const dx = e.touches[0].clientX - touchStartX.current;
    const dy = touchStartY.current !== null ? e.touches[0].clientY - touchStartY.current : 0;
    // Ignore mostly-vertical scrolling gestures
    if (Math.abs(dy) > Math.abs(dx)) return;
    setSwipeOffset(dx);
  };
  const handleTouchEnd = () => {
    if (touchStartX.current === null) return;
    if (swipeOffset > SWIPE_THRESHOLD) goToPrevPage();
    else if (swipeOffset < -SWIPE_THRESHOLD) goToNextPage();
    touchStartX.current = null;
    touchStartY.current = null;
    setSwipeOffset(0);
  };

  // Mouse drag support for desktop trackpads/click-drag
  const mouseStartX = useRef<number | null>(null);
  const isDragging = useRef(false);
  const handleMouseDown = (e: React.MouseEvent) => {
    mouseStartX.current = e.clientX;
    isDragging.current = true;
  };
  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging.current || mouseStartX.current === null) return;
    setSwipeOffset(e.clientX - mouseStartX.current);
  };
  const handleMouseUp = () => {
    if (!isDragging.current) return;
    if (swipeOffset > SWIPE_THRESHOLD) goToPrevPage();
    else if (swipeOffset < -SWIPE_THRESHOLD) goToNextPage();
    isDragging.current = false;
    mouseStartX.current = null;
    setSwipeOffset(0);
  };

  // Draggable reading ruler helper via mouse clicks or keys
  // The ruler is fixed to the screen (so it stays put while the page scrolls) and is as wide as the
  // reading card. Up/Down move it in small steps, within the visible window.
  const moveRulerUp = () => setRulerTop((t) => Math.max(100, t - 20));
  const moveRulerDown = () => setRulerTop((t) => Math.min(Math.max(100, window.innerHeight - 90), t + 20));
  useEffect(() => {
    if (!showRuler) return;
    // Follow the reading card's exact position every frame (cheap: state only changes when it moves),
    // so the ruler stays aligned even while the page layout is still settling or panels open/close.
    let raf = 0;
    const tick = () => {
      const el = document.getElementById("reading-canvas");
      if (el) {
        const r = el.getBoundingClientRect();
        setRulerBox((prev) =>
          prev && Math.abs(prev.left - r.left) < 0.5 && Math.abs(prev.width - r.width) < 0.5 ? prev : { left: r.left, width: r.width }
        );
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
    const clamp = () => setRulerTop((t) => Math.min(t, Math.max(100, window.innerHeight - 90)));
    window.addEventListener("resize", clamp);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", clamp);
    };
  }, [showRuler]);

  // Read Window helpers — the band is ~3 lines tall and stays inside the visible screen
  // Line Focus uses the same movable band, but exactly one line tall
  const windowBandH = focusMode === "line"
    ? Math.round(preferences.textSize * preferences.lineSpacing) + 8
    : Math.max(72, Math.round(preferences.textSize * preferences.lineSpacing * 3));
  const clampWindowTop = (t: number) => Math.min(Math.max(70, t), Math.max(70, window.innerHeight - windowBandH - 10));
  const moveWindowUp = () => setWindowTop((t) => clampWindowTop(t - 30));
  const moveWindowDown = () => setWindowTop((t) => clampWindowTop(t + 30));
  useEffect(() => {
    if (focusMode !== "window" && focusMode !== "line") return;
    // Track the reading card's on-screen rectangle so the dimmed areas always line up with it while scrolling
    let raf = 0;
    const tick = () => {
      const el = document.getElementById("reading-canvas");
      if (el) {
        const r = el.getBoundingClientRect();
        setWindowCanvas((prev) =>
          prev && Math.abs(prev.left - r.left) < 0.5 && Math.abs(prev.width - r.width) < 0.5 &&
          Math.abs(prev.top - r.top) < 0.5 && Math.abs(prev.bottom - r.bottom) < 0.5
            ? prev
            : { left: r.left, width: r.width, top: r.top, bottom: r.bottom }
        );
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
    const clamp = () => setWindowTop((t) => clampWindowTop(t));
    window.addEventListener("resize", clamp);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", clamp);
    };
  }, [focusMode, windowBandH]);

  // Word Assistant Click Helper (Splits sentences safely and triggers popup)
  const handleWordClick = (word: string) => {
    // Sanitize word formatting
    const cleanWord = word.replace(/[.,\/#!$%\^&\*;:{}=\-_`~()?"']/g, "").toLowerCase().trim();
    setSelectedWord(word);
    
    // Look up in dictionary, or generate basic phonetic support
    if (WORD_DICTIONARY[cleanWord]) {
      setWordDetails(WORD_DICTIONARY[cleanWord]);
    } else {
      setWordDetails({
        definition: `The word or concept describing this point in the sentence.`,
        pronunciation: `${cleanWord}-in-place`,
        simple: `Refers to: ${cleanWord}. Tap "Ask AI Detail" below to explore its deep literary meaning instantly.`,
        example: `We read ${cleanWord} with custom assistive configurations.`,
      });
    }
    setActiveSideDrawer("dictionary");
  };

  // Real interactive browser-native Speech Synthesis (Read Aloud) with live sentence tracking
useEffect(() => {
  if (typeof window === "undefined" || !window.speechSynthesis) return;

  let pauseTimer: ReturnType<typeof setTimeout> | undefined;

  if (isPlayingAudio) {
    const pText = activeChapterContent[activeParagraphIndex] || "";
    const sentences = splitSentences(pText);

    if (highlightedSentenceIndex >= sentences.length) {
      setHighlightedSentenceIndex(0);
      return;
    }

    // Speak remaining sentences as one queued block — no cancel() between them
    const remaining = sentences.slice(highlightedSentenceIndex);
    window.speechSynthesis.cancel();

    // Short breath between sentences, a longer one at the start of a new paragraph (none on the very first press)
    const pauseMs = hasSpokenRef.current ? (highlightedSentenceIndex === 0 ? 700 : 280) : 0;
    hasSpokenRef.current = true;

    const startSpeaking = () => {
    const voices = window.speechSynthesis.getVoices();
    const scored = [...voices]
      .filter(v => v.lang.toLowerCase().startsWith("en"))
      .sort((a, b) => {
        const score = (n: string) => {
          let s = 0;
          if (n.includes("natural") || n.includes("online")) s += 20;
          if (n.includes("google")) s += 12;
          if (n.includes("premium") || n.includes("alex")) s += 10;
          if (n.includes("samantha") || n.includes("daniel") || n.includes("jenny")) s += 5;
          return s;
        };
        return score(b.name.toLowerCase()) - score(a.name.toLowerCase());
      });

    const preferredVoice =
      (preferences.narratorVoice ? voices.find(v => v.name === preferences.narratorVoice) : null) ||
      scored[0] ||
      voices.find(v => v.lang.startsWith("en")) ||
      voices[0];

    // Join very short sentences into one utterance so the voice keeps its intonation across them
    const groups: { text: string; count: number }[] = [];
    for (const sentence of remaining) {
      const t = sentence.trim();
      const last = groups[groups.length - 1];
      if (last && last.text.length < 80 && last.text.length + t.length < 200) {
        last.text += " " + t;
        last.count++;
      } else {
        groups.push({ text: t, count: 1 });
      }
    }

    let consumed = 0;
    groups.forEach((group) => {
      const lastIdx = highlightedSentenceIndex + consumed + group.count - 1; // index of the group's last sentence
      consumed += group.count;
      const utterance = new SpeechSynthesisUtterance(group.text);
      utterance.rate = audioSpeed; // pitch left at the voice's natural default
      if (preferredVoice) utterance.voice = preferredVoice;
      // Android Chrome chooses the speech engine from utterance.lang and often ignores utterance.voice.
      // With no lang it falls back to the phone's UI language (e.g. Polish) and reads English text
      // with a Polish voice. Android also reports langs as "en_US", so normalise to "en-US".
      const voiceLang = (preferredVoice?.lang || "").replace("_", "-");
      utterance.lang = voiceLang.toLowerCase().startsWith("en") ? voiceLang : "en-US";

      utterance.onend = () => {
        const absoluteIndex = lastIdx;
        if (absoluteIndex < sentences.length - 1) {
          setHighlightedSentenceIndex(absoluteIndex + 1);
        } else {
          if (activeParagraphIndex < activeChapterContent.length - 1) {
            onUpdatePosition({ ...currentPosition, paragraphIndex: activeParagraphIndex + 1 });
            setHighlightedSentenceIndex(0);
          } else {
            setIsPlayingAudio(false);
            setHighlightedSentenceIndex(0);
          }
        }
      };

      utterance.onerror = (e) => {
        if (e.error !== "interrupted" && e.error !== "canceled") {
          const absoluteIndex = lastIdx;
          setTimeout(() => {
            if (absoluteIndex < sentences.length - 1) {
              setHighlightedSentenceIndex(absoluteIndex + 1);
            } else if (activeParagraphIndex < activeChapterContent.length - 1) {
              onUpdatePosition({ ...currentPosition, paragraphIndex: activeParagraphIndex + 1 });
              setHighlightedSentenceIndex(0);
            } else {
              setIsPlayingAudio(false);
              setHighlightedSentenceIndex(0);
            }
          }, 1200);
        }
      };

      window.speechSynthesis.speak(utterance);
    });
    };
    pauseTimer = setTimeout(startSpeaking, pauseMs);

  } else {
    hasSpokenRef.current = false;
    window.speechSynthesis.cancel();
  }

  return () => { if (pauseTimer) clearTimeout(pauseTimer); window.speechSynthesis.cancel(); };
}, [isPlayingAudio, highlightedSentenceIndex, activeParagraphIndex, activeChapter, audioSpeed]);

  // Premium AI Feature: Simplify language of paragraph
  const handleSimplifyParagraph = async (pIndex: number, text: string) => {
    // Already simplified? Dismiss it.
    if (aiSimplifyOverlay && aiSimplifyOverlay.paragraphIndex === pIndex) {
      setAiSimplifyOverlay(null);
      return;
    }

    setAiSimplifyLoading(true);
    try {
      const levelPrompt: Record<string, string> = {
        little: "Rewrite this passage with slightly simpler vocabulary and shorter sentences. Keep the same tone. Return only the rewritten text, nothing else.",
        lot: "Rewrite this passage using very simple words and short sentences. Remove complex ideas. Return only the rewritten text, nothing else.",
        child: "Rewrite this passage as if explaining it to a 10-year-old. Use simple everyday words, short sentences, and a friendly tone. Return only the rewritten text, nothing else.",
      };
      const res = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "claude-sonnet-4-6",
          max_tokens: 1000,
          messages: [{ role: "user", content: `${levelPrompt[simplifyLevel]}\n\nPassage: "${text}"` }]
        }),
      });
      const data = await res.json();
      const simplifiedText = data.content?.[0]?.text || text;
      setAiSimplifyOverlay({ paragraphIndex: pIndex, simplifiedText });
    } catch (err) {
      console.error(err);
    } finally {
      setAiSimplifyLoading(false);
    }
  };

  // Premium AI Feature: Explain text range or term
  const handleExplainText = async (customText?: string) => {
    const textToExplain = customText || aiExplainText || selectedWord || "";
    if (!textToExplain.trim()) return;

    setAiExplainLoading(true);
    setActiveSideDrawer("aichat");
    try {
      const res = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "claude-sonnet-4-6",
          max_tokens: 1000,
          messages: [{
            role: "user",
            content: `You are a warm, encouraging reading coach helping a dyslexic reader. Explain this text in simple, friendly language using short sentences.\n\nText: "${textToExplain}"\n\nContext: "${activeChapterContent.slice(0, 2).join(" ")}"`
          }]
        }),
      });
      const data = await res.json();
      setAiExplainOutput(data.content?.[0]?.text || "No explanation returned from reading assistant.");
    } catch (err) {
      console.error(err);
      setAiExplainOutput("Unable to connect to reading assistant. Please check your connection.");
    } finally {
      setAiExplainLoading(false);
    }
  };

  // Premium AI Feature: Summarize chapter
  const handleSummarizeChapter = async () => {
    setAiSummaryLoading(true);
    setShowSummaryModal(true);
    try {
      const res = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "claude-sonnet-4-6",
          max_tokens: 1000,
          messages: [{
            role: "user",
            content: `You are a reading coach for dyslexic readers. Summarize this book chapter in a structured JSON format. Return ONLY valid JSON, no markdown, no explanation.\n\nChapter: "${activeChapter.title}"\nContent: "${activeChapterContent.join(" ")}"\n\nReturn this exact JSON shape:\n{"chapterSummary":{"keyIdeas":["idea1","idea2","idea3"],"mainEvents":["event1","event2","event3"],"characterUpdates":["update1","update2"]}}`
          }]
        }),
      });
      const data = await res.json();
      const text = data.content?.[0]?.text || "{}";
      const clean = text.replace(/```json|```/g, "").trim();
      const parsed = JSON.parse(clean);
      setAiSummaryOutput(parsed.chapterSummary);
    } catch (err) {
      console.error(err);
      setAiSummaryOutput({
        keyIdeas: ["Getting started can feel difficult.", "Use focus mode to anchor your eyes."],
        mainEvents: ["The readers customizes their setup first.", "Each segment holds basic learning terms."],
        characterUpdates: ["All characters continue forward smoothly."]
      });
    } finally {
      setAiSummaryLoading(false);
    }
  };

  const [bookmarkToast, setBookmarkToast] = useState<boolean>(false);
  const [narratorOpen, setNarratorOpen] = useState<boolean>(false);
  const [sensoryOpen, setSensoryOpen] = useState<boolean>(false);

  // Fast Bookmark handler
  const triggerAddBookmark = () => {
    const activeText = activeChapterContent[activeParagraphIndex] || "";
    const newBookmark: Bookmark = {
      id: `bm-${Date.now()}`,
      bookId: book.id,
      chapterId: activeChapter.id,
      paragraphIndex: activeParagraphIndex,
      textSnippet: activeText.slice(0, 70) + "...",
      timestamp: Date.now(),
    };
    onAddBookmark(newBookmark);
    setBookmarkToast(true);
    setTimeout(() => setBookmarkToast(false), 2000);
  };

  // Syllable breaking — marks syllable boundaries with "·".
  // Only runs of 4+ letters are split; punctuation, apostrophes and hyphens stay exactly where they were.
  const syllabify = (word: string): string =>
    word.replace(/[A-Za-z]{4,}/g, (run) => splitSyllables(run).join("·"));

  // Bionic Reading — bold first half of each word
  const renderBionicSpans = (text: string, isCurrentParagraph: boolean) => {
    const sentences = splitSentences(text);
    return sentences.map((sentence, idx) => {
      const words = sentence.split(" ");
      const isHighlightedSentence = isCurrentParagraph && isPlayingAudio && idx === highlightedSentenceIndex;
      return (
        <span key={idx} className={`transition-all rounded-sm px-1 inline ${isHighlightedSentence ? "bg-[#FFE082]/90 text-[#3E2723] shadow-sm" : ""}`}>
          {words.map((word, wIdx) => {
            const cleanWord = word.replace(/[^\w]/g, "");
            const boldLen = Math.ceil(cleanWord.length / 2);
            const display = safePrefs.syllableBreaking ? syllabify(word) : word;
            // count real characters only, so the "·" syllable marks never use up part of the bold length
            let cut = 0;
            let seen = 0;
            while (cut < display.length && seen < boldLen) { if (display[cut] !== "·") seen++; cut++; }
            const boldPart = display.slice(0, cut);
            const restPart = display.slice(cut);
            return (
              <span key={wIdx} style={{ marginRight: `${safePrefs.wordSpacing}em` }} onClick={() => handleWordClick(word)} className="cursor-pointer inline-block mx-0.5 hover:underline" role="button" tabIndex={0} aria-label={`Word: ${cleanWord}`} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") handleWordClick(word); }}>
                <strong>{boldPart}</strong>{restPart}{" "}
              </span>
            );
          })}
        </span>
      );
    });
  };

  // Utility to highlight active sentence inside active paragraph block
  const renderSentenceSpans = (text: string, isCurrentParagraph: boolean) => {
    // Splitting text into sentences
    const sentences = splitSentences(text);
    
    return sentences.map((sentence, idx) => {
      const words = sentence.split(" ");
      const isHighlightedSentence = isCurrentParagraph && isPlayingAudio && idx === highlightedSentenceIndex;

      return (
        <span 
          key={idx}
          className={`transition-all rounded-sm px-1 inline ${
            isHighlightedSentence 
              ? "bg-[#FFE082]/90 text-[#3E2723] font-bold shadow-sm" 
              : ""
          }`}
        >
          {words.map((word, wIdx) => {
            // Check if is the first word highlighting inside sentence (simulates dynamic read progression)
            const cleanWord = word.replace(/[^\w]/g, "");
            return (
              <span
                key={wIdx}
                style={{ marginRight: `${safePrefs.wordSpacing}em` }}
                onClick={() => handleWordClick(word)}
                className="hover:underline focus:bg-indigo-100 cursor-pointer inline-block mx-0.5"
                role="button"
                tabIndex={0}
                aria-label={`Word assistance for ${cleanWord}`}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    handleWordClick(word);
                  }
                }}
              >
                {safePrefs.syllableBreaking ? syllabify(word) : word}{" "}
              </span>
            );
          })}
        </span>
      );
    });
  };

  return (
    <div id="reader-shell" style={{ "--accent-text": isDark ? "#FE987A" : "#19334A", "--focus-ring": isDark ? "#4E929C" : "#016271" } as React.CSSProperties} className={`min-h-screen ${shellBgClass} font-sans flex flex-col relative transition-all duration-300`}>
      
      {/* 1. Header with minimalist Incluread Logo style */}
      <header className={`h-16 border-b px-6 flex items-center justify-between backdrop-blur-sm sticky top-0 z-40 ${headerBgClass} transition-all duration-300`}>
        <div className="flex items-center gap-4">
          <button
            onClick={onBackToDashboard}
            style={{ borderColor: "#FE987A" }}
            className={`flex items-center gap-1 text-xs font-black uppercase transition-all border px-3 py-2 rounded-xl touch-target ${buttonClass}`}
            aria-label="Return to library shelf"
          >
            <ArrowLeft className="w-4 h-4 text-[#FE987A]" />
            <span className="hidden sm:inline">Library Shelf</span>
          </button>
          
          <div className="flex items-center gap-2">
            <NaraLogo showText={true} size="lg" className="hidden lg:flex" onClick={onBackToDashboard} />
            <NaraLogo showText={true} size="md" className="flex lg:hidden" onClick={onBackToDashboard} />
          </div>
        </div>

        <div className="hidden sm:block text-center font-bold text-xs truncate max-w-sm">
          <span className="text-[#666666]">{book.title}</span> &bull; <span className="text-[color:var(--accent-text)]">{activeChapter.title}</span>
        </div>

        <div className="flex items-center gap-2">
          {/* Draggable physical ruler toggle */}
          <button
            onClick={() => {
              if (!showRuler) setRulerTop(Math.round(window.innerHeight * 0.5));
              setShowRuler(!showRuler);
            }}
            className={`w-10 h-10 flex items-center justify-center rounded-xl border transition-colors ${
              showRuler ? "bg-[#FE987A] text-[#19334A] border-[#FE987A]" : "bg-white text-[#666666] border-[#DCD9D0]"
            } hover:bg-gray-50`}
            title="Toggle Reading Ruler Guide"
            aria-label="Toggle Reading Ruler Guide"
          >
            <Ruler className="w-5 h-5" />
          </button>

          {/* Summarize chapter trigger */}
          <button
            onClick={handleSummarizeChapter}
            className="bg-[#FE987A]/10 text-[color:var(--accent-text)] border border-[#FE987A]/30 hover:bg-[#FE987A]/20 px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5"
            title="AI Memory Summarizer"
          >
            <Sparkles className="w-4 h-4" />
            <span className="hidden sm:inline">Chapter Summary</span>
          </button>
        </div>
      </header>

      {/* 2. Interactive Reader Layout Block */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 max-w-7xl mx-auto w-full px-4 py-8 gap-8 items-start">
        
        {/* Left main interactive reading column (Max 700px nested) */}
        <main
          className="col-span-1 lg:col-span-8 flex flex-col items-center max-w-[720px] w-full mx-auto select-none"
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          style={{ transform: `translateX(${swipeOffset * 0.3}px)`, transition: swipeOffset === 0 ? "transform 0.25s ease-out" : "none" }}
        >
          {/* Swipe direction hint, shown only while dragging */}
          {Math.abs(swipeOffset) > 20 && (
            <div className={`fixed top-1/2 ${swipeOffset > 0 ? "left-6" : "right-6"} -translate-y-1/2 z-30 bg-[#FE987A] text-[#19334A] rounded-full p-3 shadow-lg opacity-80 pointer-events-none`}>
              {swipeOffset > 0 ? <ChevronLeft className="w-6 h-6" /> : <ChevronRight className="w-6 h-6" />}
            </div>
          )}

          {/* Chapter Quick Selector card — arrows move page-by-page within this chapter */}
          <div className={`w-full max-w-[700px] border rounded-2xl p-4 mb-3 flex justify-between items-center shadow-sm ${cardBgClass} transition-all duration-300`}>
            <button
              onClick={(e) => {
                e.stopPropagation();
                if (activeParagraphIndex > 0) {
                  onUpdatePosition({ ...currentPosition, paragraphIndex: activeParagraphIndex - 1 });
                } else {
                  goToPrevChapter();
                }
              }}
              disabled={chapterLoadingId === activeChapter.id || (safeChapterIndex === 0 && activeParagraphIndex === 0)}
              className={`p-2 border rounded-xl disabled:opacity-40 transition-all ${buttonClass}`}
              aria-label="Previous page"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            
            <div className="text-center">
              <p className={`text-[10px] font-black uppercase tracking-widest ${textTertiary}`}>Active Chapter</p>
              <p className="text-sm font-bold mt-0.5">{activeChapter.title}</p>
              <p className={`text-[9px] mt-0.5 ${textTertiary}`}>
                {chapterLoadingId === activeChapter.id
                  ? "Preparing this chapter…"
                  : `Page ${activeParagraphIndex + 1} of ${activeChapterContent.length || "…"} · swipe or tap arrows`}
              </p>
            </div>
            
            <button
              onClick={(e) => {
                e.stopPropagation();
                if (activeParagraphIndex < activeChapterContent.length - 1) {
                  onUpdatePosition({ ...currentPosition, paragraphIndex: activeParagraphIndex + 1 });
                } else {
                  goToNextChapter();
                }
              }}
              disabled={chapterLoadingId === activeChapter.id || (safeChapterIndex === book.chapters.length - 1 && activeParagraphIndex === activeChapterContent.length - 1)}
              className={`p-2 border rounded-xl disabled:opacity-40 transition-all ${buttonClass}`}
              aria-label="Next page"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>

          {/* Chapter tabs — ALL chapters visible, horizontally scrollable so a 12+ chapter
              book never gets cut off. Touch/mouse events are stopped here so scrolling this
              strip doesn't get mistaken for a page-turn swipe by the parent reading column. */}
          {book.chapters.length > 1 && (
            <div
              className="w-full max-w-[700px] flex items-center gap-1.5 overflow-x-auto pb-2 mb-3"
              style={{ scrollbarWidth: "none" }}
              onTouchStart={(e) => e.stopPropagation()}
              onTouchMove={(e) => e.stopPropagation()}
              onTouchEnd={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
            >
              {book.chapters.map((ch, idx) => {
                const isLoaded = (chapterContents[ch.id]?.length ?? 0) > 0 || (ch.content?.length ?? 0) > 0;
                const isLoading = chapterLoadingId === ch.id;
                const isErrored = chapterErrorId === ch.id;
                const isActive = idx === safeChapterIndex;
                return (
                  <button
                    key={ch.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      jumpToChapter(ch.id);
                      if (isErrored) generateChapterContent(ch, idx);
                    }}
                    className={`flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-all ${
                      isActive
                        ? "bg-[#016271]/70 text-white border-[#016271]/70"
                        : isErrored
                        ? "border-rose-300 text-rose-500 hover:border-rose-400"
                        : isLoaded
                        ? `${buttonClass} hover:border-[#FE987A]/50`
                        : `${buttonClass} opacity-60 hover:opacity-100 hover:border-[#FE987A]/50`
                    }`}
                    title={isErrored ? "Couldn't load — tap to retry" : ch.title}
                  >
                    {isLoading && <Loader2 className="w-3 h-3 animate-spin" />}
                    Chapter {idx + 1}
                  </button>
                );
              })}
            </div>
          )}
          {book.chapters.length > 4 && (
            <p className={`text-[10px] -mt-2 mb-2 ${textTertiary}`}>← Scroll for all {book.chapters.length} chapters →</p>
          )}


          {/* Bookmarking notification or interactive button */}
          <div className="w-full max-w-[700px] flex justify-end gap-2 mb-3">
            <button
              onClick={triggerAddBookmark}
              className={`text-xs border flex items-center gap-1 px-3 py-1.5 rounded-lg font-semibold transition-all ${buttonClass}`}
            >
              <BookmarkIcon className="w-4 h-4 text-[#FE987A]" />
              <span>{bookmarkToast || isCurrentlyBookmarked ? "✓ Saved" : "Bookmark"}</span>
            </button>
          </div>

          {/* Draggable Reading Guide Ruler segment when active */}
          {/* Rendered in a portal: "fixed" is otherwise measured from an animated ancestor, not the screen */}
          {showRuler && createPortal(
            <div
              className={`fixed h-6 border-y-2 z-30 flex items-center justify-end pl-3 pr-2 pointer-events-none reading-ruler-line ${
                isDark ? "bg-[#CBDDF3]/25 border-[#CBDDF3]/60" : "bg-[#CBDDF3] border-[#CBDDF3] mix-blend-multiply"
              }`}
              style={{ top: `${rulerTop}px`, ...(rulerBox ? { left: `${rulerBox.left}px`, width: `${rulerBox.width}px` } : { left: 0, right: 0 }) }}
            >
              <span className="sr-only">Assistive focus line</span>
              <div className="flex gap-2 pointer-events-auto">
                <button
                  type="button"
                  onClick={moveRulerUp}
                  className="bg-white/90 w-6 h-5 flex items-center justify-center text-xs font-black rounded hover:bg-white text-black shadow-sm"
                  aria-label="Move reading guide up"
                >
                  &uarr;
                </button>
                <button
                  type="button"
                  onClick={moveRulerDown}
                  className="bg-white/90 w-6 h-5 flex items-center justify-center text-xs font-black rounded hover:bg-white text-black shadow-sm"
                  aria-label="Move reading guide down"
                >
                  &darr;
                </button>
              </div>
            </div>
          , document.body)}

          {/* Read Window: dims the card above and below a see-through band. Rendered in a portal like the ruler. */}
          {(focusMode === "window" || focusMode === "line") && windowCanvas && createPortal(
            <>
              <div
                aria-hidden="true"
                className="fixed z-30 pointer-events-none bg-black/60"
                style={{ left: windowCanvas.left, width: windowCanvas.width, top: windowCanvas.top, height: Math.max(0, Math.min(windowTop, windowCanvas.bottom) - windowCanvas.top) }}
              />
              <div
                aria-hidden="true"
                className="fixed z-30 pointer-events-none bg-black/60"
                style={{ left: windowCanvas.left, width: windowCanvas.width, top: Math.max(windowTop + windowBandH, windowCanvas.top), height: Math.max(0, windowCanvas.bottom - Math.max(windowTop + windowBandH, windowCanvas.top)) }}
              />
              <div
                className="fixed z-30 pointer-events-none border-y-2 border-yellow-500/70"
                style={{ left: windowCanvas.left, width: windowCanvas.width, top: windowTop, height: windowBandH }}
              >
                <span className="sr-only">{focusMode === "line" ? "Line focus" : "Reading window"}</span>
                <div className="absolute right-1 top-1/2 -translate-y-1/2 flex flex-col gap-1 pointer-events-auto">
                  <button
                    type="button"
                    onClick={moveWindowUp}
                    className="bg-white/90 w-6 h-5 flex items-center justify-center text-xs font-black rounded hover:bg-white text-black shadow-sm"
                    aria-label="Move reading window up"
                  >
                    &uarr;
                  </button>
                  <button
                    type="button"
                    style={{ touchAction: "none", cursor: "grab" }}
                    onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); }}
                    onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) setWindowTop(clampWindowTop(e.clientY - windowBandH / 2)); }}
                    onPointerUp={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId); }}
                    onKeyDown={(e) => {
                      if (e.key === "ArrowUp") { e.preventDefault(); moveWindowUp(); }
                      if (e.key === "ArrowDown") { e.preventDefault(); moveWindowDown(); }
                    }}
                    className="bg-white/90 w-6 h-5 flex items-center justify-center text-xs font-black rounded hover:bg-white text-black shadow-sm"
                    aria-label="Drag to move reading window (or use the arrow keys)"
                  >
                    &equiv;
                  </button>
                  <button
                    type="button"
                    onClick={moveWindowDown}
                    className="bg-white/90 w-6 h-5 flex items-center justify-center text-xs font-black rounded hover:bg-white text-black shadow-sm"
                    aria-label="Move reading window down"
                  >
                    &darr;
                  </button>
                </div>
              </div>
            </>
          , document.body)}

          {/* TEXT CANVAS CONTAINER: 700px width limit, centering text formatting, custom overlays */}
          <div
            id="reading-canvas"
            className={`w-full max-w-[700px] p-8 md:p-12 rounded-3xl border transition-all shadow-sm ${
              themeClasses[preferences.theme]
            } relative overflow-hidden`}
          >
            {/* Visual Focus Modes Masks */}
            {/* "Read Window" is drawn by the portal below (fixed to the screen, movable) */}

            <div className="space-y-8 relative z-20">
              {activeChapterContent.length === 0 && chapterLoadingId === activeChapter.id && (
                <div className="flex flex-col items-center justify-center py-16 gap-3">
                  <Loader2 className="w-7 h-7 animate-spin text-[#FE987A]" />
                  <p className="text-sm font-bold text-slate-500">Preparing "{activeChapter.title}"…</p>
                </div>
              )}
              {activeChapterContent.length === 0 && chapterErrorId === activeChapter.id && (
                <div className="flex flex-col items-center justify-center py-16 gap-3 text-center">
                  <p className="text-sm font-bold text-rose-500">This chapter couldn't be prepared.</p>
                  <button
                    onClick={(e) => { e.stopPropagation(); generateChapterContent(activeChapter, safeChapterIndex); }}
                    className="text-xs font-bold px-4 py-2 rounded-lg border border-rose-300 text-rose-500 hover:bg-rose-50"
                  >
                    Try again
                  </button>
                </div>
              )}
              {activeChapterContent.map((paragraphText, pIndex) => {
                const isActiveP = pIndex === activeParagraphIndex;
                const isSimplifyApplied = aiSimplifyOverlay && aiSimplifyOverlay.paragraphIndex === pIndex;

                // Opacity changes depending on focus tools:
                let pOpacity = "opacity-100";
                if (focusMode === "paragraph") {
                  pOpacity = isActiveP ? "opacity-100" : "opacity-25 blur-[0.5px]";
                }

                return (
                  <div
                    key={pIndex}
                    onClick={() => {
                      onUpdatePosition({
                        ...currentPosition,
                        paragraphIndex: pIndex,
                      });
                      setHighlightedSentenceIndex(0);
                    }}
                    className={`p-4 rounded-xl transition-all border ${
                      isActiveP
                        ? "border-[#FE987A]/50 bg-[#FE987A]/5 ring-1 ring-[#FE987A]/10"
                        : "border-transparent"
                    } ${pOpacity}`}
                  >
                    {/* Paragraph visual control pill panel for premium AI tasks */}
                    {isActiveP && (
                      <div className="flex flex-wrap items-center gap-1.5 mb-3">
                        {!isSimplifyApplied && (
                          <div className="flex items-center gap-1 bg-white/70 border border-black/5 p-1 rounded-lg">
                            {(["little", "lot", "child"] as const).map((level) => (
                              <button key={level} onClick={(e) => { e.stopPropagation(); setSimplifyLevel(level); }}
                                className={`text-[9px] font-black px-2 py-1 rounded transition-all uppercase ${simplifyLevel === level ? "bg-[#FE987A] text-[#19334A]" : "text-slate-400 hover:text-[color:var(--accent-text)]"}`}>
                                {level === "little" ? "Simpler" : level === "lot" ? "Much simpler" : "Child-friendly"}
                              </button>
                            ))}
                          </div>
                        )}
                        <div className="flex items-center gap-1 bg-white/70 border border-black/5 p-1 rounded-lg">
                          <button onClick={(e) => { e.stopPropagation(); handleSimplifyParagraph(pIndex, paragraphText); }}
                            className="text-[10px] uppercase font-black tracking-wider text-[color:var(--accent-text)] hover:bg-slate-100 px-2 py-1 rounded"
                            disabled={aiSimplifyLoading}>
                            {aiSimplifyLoading ? "Simplifying..." : isSimplifyApplied ? "↩ Original" : "Simplify ✨"}
                          </button>
                          <span className="text-gray-200">|</span>
                          <button onClick={(e) => { e.stopPropagation(); handleExplainText(paragraphText); }}
                            className="text-[10px] uppercase font-black tracking-wider text-green-700 hover:bg-green-50 px-2 py-1 rounded">
                            Explain
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Paragraph Text with integrated custom sizing & line spacing */}
                    {isSimplifyApplied ? (
                      <div className="space-y-2 p-2.5 bg-yellow-100/10 border-l-4 border-amber-600 pl-4 rounded-r-lg">
                        <span className="text-[9px] uppercase font-black text-amber-800 tracking-widest block">Simplified by IncluRead AI</span>
                        <p
                          style={{
                            fontSize: `${preferences.textSize}px`,
                            lineHeight: preferences.lineSpacing,
                            letterSpacing: `${safePrefs.letterSpacing}em`,
                            wordSpacing: `${safePrefs.wordSpacing}em`,
                          }}
                          className={`${textFontStyles[preferences.font]}`}
                        >
                          {aiSimplifyOverlay.simplifiedText}
                        </p>
                      </div>
                    ) : (
                      <p
                        style={{
                          fontSize: `${preferences.textSize}px`,
                          lineHeight: preferences.lineSpacing,
                          letterSpacing: `${safePrefs.letterSpacing}em`,
                          wordSpacing: `${safePrefs.wordSpacing}em`,
                        }}
                        className={`${textFontStyles[preferences.font]}`}
                      >
                        {safePrefs.bionicReading
                          ? renderBionicSpans(paragraphText, isActiveP)
                          : renderSentenceSpans(paragraphText, isActiveP)}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* 3. Chapter progress bar + metrics */}
          <div className="flex flex-col max-w-[700px] w-full mt-4 px-4 gap-3">
            <div>
              <div className="flex justify-between items-center mb-1.5">
                <span className={`text-[10px] font-black uppercase tracking-widest ${isDark ? "text-[#7B818F]" : "text-[#888888]"}`}>Chapter progress</span>
                <span className={`text-[10px] font-bold ${isDark ? "text-[#BAC1CC]" : "text-[#555555]"}`}>
                  {activeParagraphIndex + 1} / {activeChapterContent.length || "…"} · {activeChapterContent.length ? Math.round(((activeParagraphIndex + 1) / activeChapterContent.length) * 100) : 0}%
                </span>
              </div>
              <div className={`w-full h-2 rounded-full overflow-hidden ${isDark ? "bg-[#2D3139]" : "bg-[#E8E4DC]"}`}>
                <div className="h-full rounded-full bg-[#FE987A] transition-all duration-500"
                  style={{ width: `${activeChapterContent.length ? Math.round(((activeParagraphIndex + 1) / activeChapterContent.length) * 100) : 0}%` }} />
              </div>
            </div>
            <div className="flex items-center gap-2 text-xs font-bold text-[#666666]">
              <span className={`px-2 py-1 border rounded-lg ${isDark ? "bg-[#1A1D21] border-[#2D3139] text-[#BAC1CC]" : "bg-white border-[#DCD9D0]"}`}>{book.difficulty}</span>
              <span className={`px-2 py-1 border rounded-lg ${isDark ? "bg-[#1A1D21] border-[#2D3139] text-[#BAC1CC]" : "bg-white border-[#DCD9D0]"}`}>~{book.reading_time}m read</span>
              <span className={`px-2 py-1 border rounded-lg ${isDark ? "bg-[#1A1D21] border-[#2D3139] text-[#BAC1CC]" : "bg-white border-[#DCD9D0]"}`}>{activeChapter.title}</span>
            </div>
          </div>
        </main>

        {/* Right side companion columns: Stats panels, preferences, and lists */}
        <aside id="cognitive-dock animate-fadeIn" className="col-span-1 lg:col-span-4 space-y-6">
          
          {/* Audio read-along assist trigger panel */}
          <div className={`border rounded-3xl p-6 shadow-sm ${cardBgClass} transition-all duration-300`}>
            <div className="flex items-center justify-between mb-4">
              <span className={`text-xs uppercase font-extrabold tracking-widest flex items-center gap-1 ${isDark ? 'text-[#BAC1CC]' : 'text-[#777777]'}`}>
                <Volume2 className="w-4 h-4 text-[#FE987A]" /> Narrator Companion
              </span>
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${isDark ? 'bg-amber-950/40 text-amber-400 border border-amber-900/50' : 'bg-amber-50 text-amber-700'}`}>Active Sync</span>
            </div>

            <div className="space-y-4">
              <p className={`text-xs ${textSecondary}`}>
                Highlights update dynamically as you read. Auto-scroll anchors your eyes safely.
              </p>

              <div className="flex items-center justify-center gap-3 py-1">
                {/* Narrator Playback Controls */}
                <button
                  onClick={() => setIsPlayingAudio(!isPlayingAudio)}
                  className={`w-12 h-12 rounded-full border-2 border-white flex items-center justify-center font-bold hover:scale-105 transition-all ${
                    isPlayingAudio ? "bg-amber-600 hover:bg-amber-700 text-white" : "bg-[#016271]/70 hover:bg-[#016271]/80 text-white"
                  }`}
                  aria-label={isPlayingAudio ? "Pause live speech synthesis" : "Play live speech synthesis"}
                >
                  {isPlayingAudio ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 fill-current ml-0.5" />}
                </button>

                {/* Narrator Speed Multiplier */}
                <div className="flex flex-col">
                  <span className="text-[9px] font-bold uppercase text-[#888888]">Voice Speed</span>
                  <select
                    value={audioSpeed}
                    onChange={(e) => setAudioSpeed(parseFloat(e.target.value))}
                    className="mt-1 text-xs font-black bg-[#FFFFFF] border border-[#DCD9D0] p-1.5 rounded-lg"
                  >
                    <option value="0.75">0.75x Slow</option>
                    <option value="1">1.0x Normal</option>
                    <option value="1.25">1.25x Comfort</option>
                    <option value="1.5">1.5x Fast</option>
                    <option value="1.75">1.75x Speed</option>
                    <option value="2">2.0x ADHD Tempo</option>
                  </select>
                </div>
              </div>

              {/* Dynamic Voice Select */}
              <div className={`mt-3 pt-3 border-t ${isDark ? 'border-[#383A40]' : 'border-[#DCD9D0]/50'}`}>
                <span className={`text-[9px] font-bold uppercase flex items-center gap-1 mb-1 ${isDark ? 'text-[#A5AAB5]' : 'text-[#888888]'}`}>
                  <User className="w-3.5 h-3.5 text-[#FE987A]" /> Choose Narrator Voice
                </span>
                <select
                  value={preferences.narratorVoice || ""}
                  onChange={(e) => onUpdatePreferences({ ...preferences, narratorVoice: e.target.value })}
                  className={`w-full text-xs p-1.5 rounded-lg font-bold truncate ${isDark ? 'bg-[#252830] border-[#383A40] text-stone-200' : 'bg-[#FFFFFF] border-[#DCD9D0] text-stone-700'}`}
                >
                  <option value="">Default Human Reader</option>
                  {(() => {
                    const sorted = [...availableVoices]
                      .filter(v => v.lang.toLowerCase().startsWith("en"))
                      .sort((a, b) => {
                        const nameA = a.name.toLowerCase();
                        const nameB = b.name.toLowerCase();
                        let sA = 0;
                        let sB = 0;
                        if (nameA.includes("natural") || nameA.includes("online")) sA += 20;
                        if (nameA.includes("google")) sA += 12;
                        if (nameA.includes("premium") || nameA.includes("alex")) sA += 10;
                        if (nameA.includes("samantha") || nameA.includes("daniel") || nameA.includes("jenny")) sA += 5;

                        if (nameB.includes("natural") || nameB.includes("online")) sB += 20;
                        if (nameB.includes("google")) sB += 12;
                        if (nameB.includes("premium") || nameB.includes("alex")) sB += 10;
                        if (nameB.includes("samantha") || nameB.includes("daniel") || nameB.includes("jenny")) sB += 5;

                        return sB - sA;
                      });
                    return sorted.map((voice, idx) => (
                      <option key={idx} value={voice.name} className={`${isDark ? 'bg-[#1E1F22] text-white' : 'bg-white text-stone-800'}`}>
                        {voice.name} ({voice.lang})
                      </option>
                    ));
                  })()}
                </select>
              </div>
            </div>
          </div>

          {/* Quick interactive Focus Modes block */}
          <div className={`rounded-3xl p-6 shadow-xs border transition-all duration-300 ${isDark ? 'bg-[#211E10] border-[#5C531E] text-amber-200' : 'bg-[#FFB26A]/10 border-[#EBE6C2] text-[#2D1910]'}`}>
            <h3 className={`text-xs font-extrabold uppercase tracking-widest mb-4 flex items-center gap-1 ${isDark ? 'text-amber-400' : 'text-[#777777]'}`}>
              <Highlighter className="w-4 h-4 text-amber-500" /> Sensory Focus Modes
            </h3>

            <p className={`text-[11px] leading-relaxed mb-4 ${isDark ? 'text-amber-300/80' : 'text-[#5A5636]'}`}>
              Switch physical visual overlays, isolates rows, and centers cognitive focus parameters.
            </p>

            <div className="grid grid-cols-2 gap-2">
              {[
                { id: "normal", label: "Normal Off", desc: "Show full chapter layout" },
                { id: "paragraph", label: "P. Focus", desc: "Highlights current block" },
                { id: "line", label: "Line Focus", desc: "Emphasis single horizontal" },
                { id: "window", label: "Read Window", desc: "Dims adjacent rows" },
              ].map((f) => (
                <button
                  key={f.id}
                  onClick={() => {
                    if (f.id === "window" || f.id === "line") setWindowTop(clampWindowTop(Math.round(window.innerHeight * 0.4)));
                    setFocusMode(f.id as FocusModeType);
                  }}
                  className={`text-left p-3 rounded-xl border text-xs transition-all ${
                    focusMode === f.id
                      ? isDark ? "bg-amber-500/20 border-amber-400 font-extrabold text-amber-300 shadow-sm" : "bg-amber-200/50 border-amber-500 font-extrabold text-amber-950"
                      : isDark ? "bg-[#2A2715] border-[#5C531E] text-amber-200 hover:bg-[#34301A]" : "bg-white border-[#DCD9D0] hover:bg-gray-50 text-stone-700 font-medium"
                  }`}
                >
                  <p>{f.label}</p>
                  <p className={`text-[9px] font-normal mt-0.5 ${isDark ? "text-amber-300/50" : "text-[#888888]"}`}>{f.desc}</p>
                </button>
              ))}
            </div>

            {/* Reading enhancement toggles */}
            <div className={`mt-4 pt-4 border-t space-y-2 ${isDark ? "border-amber-900/40" : "border-[#EBE6C2]"}`}>
              {[
                { key: "bionicReading", label: "Bionic Reading", desc: "Bolds first letters to guide the eye" },
                { key: "syllableBreaking", label: "Syllable Breaks", desc: "Shows syl·la·ble di·vi·sions" },
              ].map(({ key, label, desc }) => (
                <button key={key}
                  onClick={() => onUpdatePreferences({ ...preferences, [key]: !safePrefs[key as keyof typeof safePrefs] })}
                  className={`w-full flex items-center justify-between p-3 rounded-xl border text-xs font-bold transition-all ${
                    safePrefs[key as keyof typeof safePrefs]
                      ? isDark ? "bg-amber-500/20 border-amber-400 text-amber-300" : "bg-amber-200/50 border-amber-500 text-amber-950"
                      : isDark ? "bg-[#2A2715] border-[#5C531E] text-amber-200" : "bg-white border-[#DCD9D0] text-stone-700"
                  }`}>
                  <div className="text-left">
                    <p>{label}</p>
                    <p className={`text-[9px] font-normal mt-0.5 ${isDark ? "text-amber-300/50" : "text-[#888888]"}`}>{desc}</p>
                  </div>
                  <span className={`text-[10px] font-black px-2 py-0.5 rounded ${safePrefs[key as keyof typeof safePrefs] ? "bg-amber-500 text-white" : isDark ? "bg-[#1E1C10] text-amber-400" : "bg-[#FFFFFF] text-stone-400"}`}>
                    {safePrefs[key as keyof typeof safePrefs] ? "ON" : "OFF"}
                  </span>
                </button>
              ))}
            </div>

            {/* Letter & Word Spacing sliders */}
            <div className={`mt-4 pt-4 border-t space-y-4 ${isDark ? "border-amber-900/40" : "border-[#EBE6C2]"}`}>
              {[
                { key: "letterSpacing", label: "Letter Spacing", min: 0, max: 0.2, step: 0.01, unit: "em", hint: ["Default", "Wide"] },
                { key: "wordSpacing", label: "Word Spacing", min: 0, max: 0.5, step: 0.02, unit: "em", hint: ["Default", "Wide"] },
              ].map(({ key, label, min, max, step, unit, hint }) => (
                <div key={key}>
                  <div className="flex justify-between items-center mb-1.5">
                    <span className={`text-[10px] font-black uppercase tracking-wider ${isDark ? "text-amber-400" : "text-[#666666]"}`}>{label}</span>
                    <span className={`text-[10px] font-bold ${isDark ? "text-amber-300" : "text-slate-500"}`}>
                      {(safePrefs[key as keyof typeof safePrefs] as number).toFixed(2)}{unit}
                    </span>
                  </div>
                  <input type="range" min={min} max={max} step={step}
                    value={safePrefs[key as keyof typeof safePrefs] as number}
                    onChange={(e) => onUpdatePreferences({ ...preferences, [key]: parseFloat(e.target.value) })}
                    className="w-full accent-amber-500" />
                  <div className={`flex justify-between text-[9px] mt-0.5 ${isDark ? "text-amber-300/50" : "text-slate-400"}`}>
                    <span>{hint[0]}</span><span>{hint[1]}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Dynamic Side Drawer Switch Triggers: Memory Cards, AI, Dictionary */}
          <div className={`border rounded-3xl p-6 space-y-4 shadow-sm transition-all duration-300 ${cardBgClass}`}>
            <h3 className={`text-xs font-extrabold uppercase tracking-widest ${isDark ? 'text-[#BAC1CC]' : 'text-[#666666]'}`}>
              Reader Support Drawers
            </h3>

            <div className="space-y-2">
              <button
                onClick={() => setActiveSideDrawer(activeSideDrawer === "memory" ? "none" : "memory")}
                className={`w-full p-3 rounded-xl border text-left flex items-center justify-between text-xs font-bold transition-all ${
                  activeSideDrawer === "memory" 
                    ? "border-[#FE987A] bg-[#FE987A]/10 text-[color:var(--accent-text)] ring-2 ring-[#FE987A]/30" 
                    : buttonClass
                }`}
              >
                <span className="flex items-center gap-2">
                  <Smile className="w-4 h-4 text-[#FE987A]" /> Memory Support Cards
                </span>
                <span className={`text-[10px] px-2 py-0.5 rounded font-black ${isDark ? 'bg-indigo-950 text-indigo-300' : 'bg-indigo-50 text-[color:var(--accent-text)]'}`}>
                  {book.characters.length + book.concepts.length} active
                </span>
              </button>

              <button
                onClick={() => setActiveSideDrawer(activeSideDrawer === "aichat" ? "none" : "aichat")}
                className={`w-full p-3 rounded-xl border text-left flex items-center justify-between text-xs font-bold transition-all ${
                  activeSideDrawer === "aichat" 
                    ? "border-[#016271] bg-[#016271]/10 text-[#016271]" 
                    : buttonClass
                }`}
              >
                <span className="flex items-center gap-2">
                  <Sparkles className={`w-4 h-4 ${isDark ? "text-[#4E929C]" : "text-[#016271]"}`} /> Ask AI Language Assistant
                </span>
                <span className={`text-[10px] px-2 py-0.5 rounded font-black ${isDark ? 'bg-[#016271]/30 text-[#4E929C]' : 'bg-[#016271]/10 text-[#016271]'}`}>Open</span>
              </button>
            </div>

            {/* Render selected drawer content here inside the column for clean desktop layouts */}
            {activeSideDrawer === "memory" && (
              <div className="pt-2 border-t mt-2 space-y-4 transition-all">
                <div className="flex justify-between items-center">
                  <span className={`text-sm font-black ${textPrimary}`}>Story Anchor Cards</span>
                  <button onClick={() => setActiveSideDrawer("none")} className={`${isDark ? 'text-gray-400 hover:text-white' : 'text-gray-400 hover:text-black'}`}>
                    <X className="w-4 h-4" />
                  </button>
                </div>
                
                {book.characters.length > 0 && (
                  <div className="space-y-3">
                    <p className={`text-[10px] font-black uppercase tracking-widest ${textTertiary}`}>Character Profiles</p>
                    {book.characters.map((char, index) => (
                      <div key={index} className={`p-3 rounded-xl border text-xs ${isDark ? 'bg-sky-950/20 border-sky-900/50 text-[#BAC1CC]' : 'bg-[#FEEAE3] border-[#FE987A]/40 text-[#1B2A4A]'}`}>
                        <p className="font-bold">{char.name}</p>
                        <p className={`text-[10px] font-semibold mt-0.5 uppercase tracking-wider ${isDark ? 'text-[#FE987A]' : 'text-sky-700'}`}>{char.role}</p>
                        <p className={`text-[11px] mt-1.5 ${isDark ? 'text-gray-300' : 'text-[#444444]'}`}><span className="font-bold">Relationships:</span> {char.relationships}</p>
                        <p className={`text-[11px] mt-1 ${isDark ? 'text-gray-300' : 'text-[#444444]'}`}><span className="font-bold">Recent Storyline:</span> {char.events}</p>
                      </div>
                    ))}
                  </div>
                )}

                {book.concepts.length > 0 && (
                  <div className="space-y-3">
                    <p className={`text-[10px] font-black uppercase tracking-widest ${textTertiary}`}>Concept Anchors</p>
                    {book.concepts.map((conc, index) => (
                      <div key={index} className={`p-3 rounded-xl border text-xs ${isDark ? 'bg-amber-950/20 border-amber-900/50 text-amber-200' : 'bg-[#FDFBF2] border-[#DFCEB3] text-amber-900'}`}>
                        <p className="font-bold">{conc.term}</p>
                        <p className={`text-[11px] mt-1 italic ${isDark ? 'text-amber-100/70' : 'text-[#555555]'}`}>&ldquo;{conc.definition}&rdquo;</p>
                        <div className="flex flex-wrap gap-1 mt-2">
                          {conc.keyTerms.map((kw, i) => (
                            <span key={i} className={`text-[9px] px-1.5 py-0.5 rounded font-bold ${isDark ? 'bg-amber-900/40 text-amber-300' : 'bg-amber-100 text-amber-800'}`}>{kw}</span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {book.characters.length === 0 && book.concepts.length === 0 && (
                  <p className="text-xs text-gray-400 italic text-center py-4">No companion cards loaded for this category.</p>
                )}
              </div>
            )}

            {activeSideDrawer === "aichat" && (
              <div className="pt-2 border-t mt-2 space-y-4 transition-all">
                <div className="flex justify-between items-center">
                  <span className="text-sm font-black text-green-950 flex items-center gap-1"><Sparkles className="w-4 h-4 text-green-700" /> Explain Section</span>
                  <button onClick={() => setActiveSideDrawer("none")} className="text-gray-400 hover:text-black">
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-3 text-xs">
                  <p className="text-[#666666]">
                    Type any phrase or paste a paragraph below. Or select text directly to receive a simple language breakdown.
                  </p>
                  
                  <textarea
                    rows={3}
                    value={aiExplainText}
                    onChange={(e) => setAiExplainText(e.target.value)}
                    placeholder="Enter unfamiliar terms or idioms here..."
                    className="w-full text-xs p-2.5 border border-[#DCD9D0] rounded-xl focus:outline-none"
                  />

                  <button
                    onClick={() => handleExplainText()}
                    disabled={aiExplainLoading || !aiExplainText.trim()}
                    className="w-full py-2 bg-green-700 text-white font-bold rounded-xl hover:bg-green-800 disabled:opacity-40"
                  >
                    {aiExplainLoading ? "AI Coach compiling..." : "Ask AI Explanation"}
                  </button>

                  {aiExplainOutput && (
                    <div className="p-3 bg-green-50/50 rounded-xl border border-green-200 text-green-900 leading-relaxed max-h-[220px] overflow-y-auto">
                      <p className="font-bold text-[10px] uppercase text-green-800 mb-1">AI Coach</p>
                      <div className="text-[11px] space-y-2">
                        {aiExplainOutput
                          .replace(/#{1,6}\s*/g, '')
                          .replace(/\*\*([^*]+)\*\*/g, '$1')
                          .replace(/\*([^*]+)\*/g, '$1')
                          .replace(/^[-\u2022]\s*/gm, '')
                          .split('\n')
                          .filter((line: string) => line.trim())
                          .map((line: string, i: number) => (
                            <p key={i} className="leading-relaxed">{line.trim()}</p>
                          ))
                        }
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeSideDrawer === "dictionary" && (
              <div className="pt-2 border-t mt-2 space-y-3 transition-all">
                <div className="flex justify-between items-center">
                  <span className="text-sm font-bold text-amber-900">Word Assistance</span>
                  <button onClick={() => setActiveSideDrawer("none")} className="text-gray-400 hover:text-black">
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {wordDetails && (
                  <div className="text-xs space-y-2.5">
                    <div className="p-2.5 bg-amber-50 rounded-lg border border-amber-200">
                      <p className="font-bold text-amber-950 text-base italic">&#47; {selectedWord} &#47;</p>
                      <p className="text-[10px] text-[color:var(--accent-text)] tracking-wider font-mono mt-0.5">&ldquo;{wordDetails.pronunciation}&rdquo;</p>
                    </div>

                    <div>
                      <p className="font-black text-[10px] uppercase text-amber-800">Friendly Explanation:</p>
                      <p className="text-[#444444] mt-0.5 text-xs font-bold bg-[#FFFDEB] p-2 rounded-lg border border-[#EBE6C2]">{wordDetails.simple}</p>
                    </div>

                    <div>
                      <p className="font-black text-[10px] uppercase text-gray-500">Dictionary Definition:</p>
                      <p className="text-gray-600 mt-0.5 font-light leading-relaxed">{wordDetails.definition}</p>
                    </div>

                    <div>
                      <p className="font-black text-[10px] uppercase text-black">Example Sentence:</p>
                      <p className="text-[#222222] mt-0.5 italic">{wordDetails.example}</p>
                    </div>

                    <button
                      onClick={() => handleExplainText(selectedWord || "")}
                      className="w-full mt-2 py-2 bg-[#FE987A] text-[#19334A] rounded-xl text-[10px] font-black uppercase tracking-wider hover:bg-[#F5865F] transition-colors"
                      title="Generate deep AI help"
                    >
                      Ask AI Advanced Literature Detail
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Reader Layout Sticky Accessibility controls (Thumb reachable bottom toolbar) */}
      <footer className={`border-t p-4 sticky bottom-0 z-40 shadow-lg mt-auto ${headerBgClass} transition-all duration-300`}>
        <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-4">
          
          <div className="flex gap-2">
            <button
              onClick={() => setShowToolbarSettings(!showToolbarSettings)}
              className={`p-3 rounded-xl border flex items-center justify-center font-bold text-xs gap-1.5 transition-colors ${
                showToolbarSettings ? "bg-[#FE987A] text-[#19334A] border-[#FE987A]" : buttonClass
              }`}
              title="Scale sizes and fonts"
            >
              <Sliders className="w-4 h-4" />
              <span>Aesthetics Tool</span>
            </button>
          </div>

          <div className="flex items-center gap-1 bg-[#FEEAE3] p-1 rounded-full border border-[#FE987A]/40">
            <span>&nbsp;</span>
            <div className="text-xs uppercase font-extrabold text-[#1B2A4A] tracking-wider pr-2 flex items-center gap-1">
              <BookOpen className="w-4 h-4 text-[#FE987A]" /> Focus block:&nbsp;
              <span className="text-[color:var(--accent-text)] font-black">{focusMode}</span>
            </div>
          </div>

          {/* Mobile direct audio triggers */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => setIsPlayingAudio(!isPlayingAudio)}
              className="px-4 py-2 bg-gradient-to-r from-amber-500 to-amber-600 active:scale-95 text-white rounded-xl font-bold text-xs flex items-center gap-1 hover:brightness-105 animate-none"
            >
              {isPlayingAudio ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
              <span>{isPlayingAudio ? "Pause" : "Listen along"}</span>
            </button>
          </div>
        </div>

        {/* Floating Settings Panel underneath Toolbar when clicked */}
        {showToolbarSettings && (
          <div className={`max-w-4xl mx-auto mt-4 p-4 border rounded-2xl grid grid-cols-1 md:grid-cols-4 gap-4 transition-all ${cardBgClass} transition-all duration-300`}>
            <div>
              <p className={`text-[10px] font-black uppercase ${textTertiary}`}>Read Typography</p>
              <div className="grid grid-cols-2 gap-1 mt-1.5">
                {["Lexend", "OpenDyslexic", "Atkinson", "Inter"].map((f) => (
                  <button
                    key={f}
                    onClick={() => onUpdatePreferences({ ...preferences, font: f as any })}
                    className={`p-1.5 border rounded-lg text-xs font-bold text-left truncate transition-all ${
                      preferences.font === f ? "border-[#FE987A] bg-[#FE987A]/10 text-[color:var(--accent-text)]" : buttonClass
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="text-[10px] font-black uppercase text-[#666666]">Scale size ({preferences.textSize}px)</p>
              <input
                type="range"
                min="16"
                max="36"
                value={preferences.textSize}
                onChange={(e) => onUpdatePreferences({ ...preferences, textSize: parseInt(e.target.value) })}
                className="w-full mt-2 accent-[#FE987A]"
              />
            </div>

            <div>
              <p className="text-[10px] font-black uppercase text-[#666666]">Spacing ({preferences.lineSpacing}x)</p>
              <input
                type="range"
                min="1.2"
                max="2.5"
                step="0.1"
                value={preferences.lineSpacing}
                onChange={(e) => onUpdatePreferences({ ...preferences, lineSpacing: parseFloat(e.target.value) })}
                className="w-full mt-2 accent-[#FE987A]"
              />
            </div>

            <div>
              <p className="text-[10px] font-black uppercase text-[#666666]">Theme contrast</p>
              <div className="flex gap-1.5 mt-2">
                {(["cream", "yellow", "blue", "sepia", "dark"] as any[]).map((t) => (
                  <button
                    key={t}
                    onClick={() => onUpdatePreferences({ ...preferences, theme: t })}
                    className={`w-6 h-6 rounded-full border ${
                      preferences.theme === t ? "ring-2 ring-[#FE987A]" : ""
                    }`}
                    style={{
                      backgroundColor:
                        t === "cream"
                          ? "#FFFFFF"
                          : t === "yellow"
                          ? "#FFFDE5"
                          : t === "blue"
                          ? "#EEF5FA"
                          : t === "sepia"
                          ? "#F4EAD4"
                          : "#1E1F22",
                    }}
                    title={themeConfigNames[t as ThemeOption]}
                  />
                ))}
              </div>
            </div>
          </div>
        )}
      </footer>

      {/* 4. Interactive Full Screen Overlays: AI Chapter Summary Modal */}
      {showSummaryModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white border border-[#DCD9D0] rounded-3xl p-6 md:p-8 max-w-2xl w-full max-h-[90vh] overflow-y-auto space-y-6">
            <div className="flex justify-between items-start border-b pb-4">
              <div>
                <span className="text-[10px] uppercase font-black text-amber-800 bg-amber-50 px-2 py-0.5 rounded tracking-widest">Premium AI Support</span>
                <h3 className="text-xl font-extrabold text-[#222222] mt-1">
                  Memory Enhancing Summarizer: {activeChapter.title}
                </h3>
              </div>
              <button
                onClick={() => {
                  setShowSummaryModal(false);
                  setAiSummaryOutput(null);
                }}
                className="p-1 border text-[#666666] border-[#DCD9D0] hover:text-[#222222] rounded-xl bg-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {aiSummaryLoading ? (
              <div className="py-12 flex flex-col items-center justify-center gap-4 text-center">
                <div className="w-10 h-10 border-4 border-[#E5E1D8] border-t-[#FE987A] rounded-full animate-spin" />
                <p className="text-xs text-[#555555] font-semibold">IncluRead is compiling chapter elements, key updates, and character tracking...</p>
              </div>
            ) : aiSummaryOutput ? (
              <div className="space-y-6">
                <div>
                  <h4 className="text-xs uppercase font-extrabold text-[color:var(--accent-text)] tracking-widest mb-2 flex items-center gap-1">
                    <Smile className="w-4 h-4" /> Key Narrative Concepts
                  </h4>
                  <ul className="list-disc pl-5 text-sm leading-relaxed text-[#333333] space-y-1.5">
                    {aiSummaryOutput.keyIdeas.map((idea, idx) => (
                      <li key={idx}>{idea}</li>
                    ))}
                  </ul>
                </div>

                <div>
                  <h4 className="text-xs uppercase font-extrabold text-[color:var(--accent-text)] tracking-widest mb-2 flex items-center gap-1">
                    <FileText className="w-4 h-4" /> Main Storyline Events
                  </h4>
                  <ul className="list-decimal pl-5 text-sm leading-relaxed text-[#444444] space-y-1.5">
                    {aiSummaryOutput.mainEvents.map((evt, idx) => (
                      <li key={idx}><span className="font-bold">Fact {idx + 1}:</span> {evt}</li>
                    ))}
                  </ul>
                </div>

                <div>
                  <h4 className="text-xs uppercase font-extrabold text-amber-800 tracking-widest mb-2 flex items-center gap-1">
                    <User className="w-4 h-4 text-amber-800" /> Character State Changes
                  </h4>
                  <ul className="list-disc pl-5 text-sm leading-relaxed text-[#444444] space-y-1.5">
                    {aiSummaryOutput.characterUpdates.map((update, idx) => (
                      <li key={idx} className="italic">&ldquo;{update}&rdquo;</li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : (
              <div className="text-center text-xs text-gray-400 py-6">Failed to yield summary.</div>
            )}

            <div className="flex justify-end pt-4 border-t">
              <button
                onClick={() => {
                  setShowSummaryModal(false);
                  setAiSummaryOutput(null);
                }}
                className="px-6 py-2.5 bg-[#222222] text-white text-xs font-black uppercase rounded-xl hover:bg-slate-800"
              >
                Close Anchor Overview
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}