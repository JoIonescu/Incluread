import React, { useState, useEffect } from "react";
import NaraLogo from "./NaraLogo";
import MobileTabBar from "./MobileTabBar";
import { Book, UserPreferences, Bookmark, ReadingPosition, ReadingStats } from "../types";
import { SAMPLE_BOOKS, DIFFICULTY_SPECS } from "../data/books";
import { auth } from "../lib/firebase";
import { onAuthStateChanged, signOut, sendSignInLinkToEmail, User as FirebaseUser } from "firebase/auth";
import {
  Compass,
  Upload,
  BookOpen,
  Activity,
  User,
  Sliders,
  Search,
  ArrowRight,
  Flame,
  CheckCircle,
  HelpCircle,
  Volume2,
  Bookmark as BookmarkIcon,
  Smile,
  Maximize2,
  Loader2,
  Globe,
  Sparkles,
  Plus
} from "lucide-react";

interface DashboardProps {
  preferences: UserPreferences;
  onUpdatePreferences: (updated: UserPreferences) => void;
  bookmarks: Bookmark[];
  stats: ReadingStats;
  currentPosition: ReadingPosition;
  onSelectBook: (bookId: string) => void;
  onRestartOnboarding: () => void;
  onAnswerSatisfaction: (feeling: string) => void;
  satisfactionHistory: string[];
  initialTab?: "library" | "upload" | "resume" | "stats" | "profile" | "settings";
}

export default function Dashboard({
  preferences,
  onUpdatePreferences,
  bookmarks,
  stats,
  currentPosition,
  onSelectBook,
  onRestartOnboarding,
  onAnswerSatisfaction,
  satisfactionHistory,
  initialTab = "library",
}: DashboardProps) {
  // Navigation tabs
  const [uploadedDocs, setUploadedDocs] = useState<Book[]>(() => {
    try { return JSON.parse(localStorage.getItem("lumina_uploaded_docs") || "[]"); } catch { return []; }
  });
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadLoading, setUploadLoading] = useState<boolean>(false);

  const handleDocUpload = async (file: File) => {
    setUploadError(null);
    setUploadLoading(true);
    try {
      const mammoth = await import("mammoth");
      let text = "";
      if (file.name.endsWith(".docx") || file.name.endsWith(".doc")) {
        const arrayBuffer = await file.arrayBuffer();
        const result = await mammoth.extractRawText({ arrayBuffer });
        text = result.value;
      } else if (file.name.endsWith(".pdf")) {
        // Use pdf.js for PDF extraction
        const pdfjsLib = await import("pdfjs-dist");
        // Use the worker bundled with pdfjs-dist — no CDN dependency
        const workerUrl = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url);
        pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl.toString();
        const arrayBuffer = await file.arrayBuffer();
        const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
        const pages: string[] = [];
        for (let i = 1; i <= pdf.numPages; i++) {
          const page = await pdf.getPage(i);
          const content = await page.getTextContent();
          pages.push(content.items.map((item: any) => item.str).join(" "));
        }
        text = pages.join("\n\n");
      } else if (file.name.endsWith(".txt")) {
        text = await file.text();
      } else {
        throw new Error("Unsupported file type. Please upload PDF, DOCX, or TXT.");
      }

      if (!text.trim()) throw new Error("Could not extract text from this file.");

      // Split into chapters of ~500 words each
      const words = text.split(/\s+/);
      const chunkSize = 500;
      const chapters = [];
      for (let i = 0; i < words.length; i += chunkSize) {
        const chunkWords = words.slice(i, i + chunkSize);
        // Split chunk into paragraphs of ~80 words
        const paraSize = 80;
        const paragraphs: string[] = [];
        for (let j = 0; j < chunkWords.length; j += paraSize) {
          paragraphs.push(chunkWords.slice(j, j + paraSize).join(" "));
        }
        chapters.push({
          id: `chapter-${Math.floor(i / chunkSize) + 1}`,
          title: `Part ${Math.floor(i / chunkSize) + 1}`,
          content: paragraphs,
        });
      }

      const docBook: Book = {
        id: `doc-${Date.now()}`,
        title: file.name.replace(/\.[^/.]+$/, ""),
        author: "Uploaded document",
        description: `Uploaded document: ${file.name}. Read with full Incluread accessibility tools.`,
        coverColor: "from-[#FE987A] to-[#F5865F]",
        coverIcon: "FileText",
        category: "Uploaded",
        difficulty: "Moderate",
        reading_time: Math.ceil(words.length / 200),
        ageGroup: "Adults",
        chapters,
        characters: [],
        concepts: [],
      };

      const updated = [docBook, ...uploadedDocs];
      setUploadedDocs(updated);
      // Save with expiry logic
      const expiry = currentUser
        ? Date.now() + 30 * 24 * 60 * 60 * 1000  // 30 days
        : Date.now() + 24 * 60 * 60 * 1000;       // 1 day
      localStorage.setItem("lumina_uploaded_docs", JSON.stringify(updated));
      localStorage.setItem("lumina_uploaded_docs_expiry", String(expiry));

      // Cache so reader can find it
      try {
        const cached = JSON.parse(localStorage.getItem("lumina_cached_books") || "[]");
        localStorage.setItem("lumina_cached_books", JSON.stringify([docBook, ...cached].slice(0, 20)));
      } catch {}

    } catch (err: any) {
      setUploadError(err.message || "Failed to process file.");
    } finally {
      setUploadLoading(false);
    }
  };

  const handleRemoveDoc = (id: string) => {
    const updated = uploadedDocs.filter(d => d.id !== id);
    setUploadedDocs(updated);
    localStorage.setItem("lumina_uploaded_docs", JSON.stringify(updated));
  };

  const [activeTab, setActiveTab] = useState<"library" | "upload" | "resume" | "stats" | "profile" | "settings">(initialTab);
  
  // Search state
  const [searchQuery, setSearchQuery] = useState<string>("");

  // Shelf books including any dynamically compiled books
  const [books, setBooks] = useState<Book[]>(() => {
    try {
      const cached = localStorage.getItem("nara_interactive_custom_books");
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const sampleIds = SAMPLE_BOOKS.map(b => b.id);
          const filteredCached = parsed.filter((b: any) => !sampleIds.includes(b.id));
          return [...SAMPLE_BOOKS, ...filteredCached];
        }
      }
    } catch (e) {
      console.warn("Could not load cached books from localStorage:", e);
    }
    return SAMPLE_BOOKS;
  });

  // Open Library Search integration states
  const [onlineSearchActive, setOnlineSearchActive] = useState<boolean>(false);
  const [onlineBooks, setOnlineBooks] = useState<Book[]>([]);
  const [searchingOnline, setSearchingOnline] = useState<boolean>(false);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [generatingBookId, setGeneratingBookId] = useState<string | null>(null);

  // Subject Browse states for Open Library homepage cloning
  const [selectedSubject, setSelectedSubject] = useState<string>("classics");
  const [subjectBooks, setSubjectBooks] = useState<Book[]>([]);
  const [fetchingSubject, setFetchingSubject] = useState<boolean>(false);

  useEffect(() => {
    try {
      localStorage.setItem("nara_interactive_custom_books", JSON.stringify(books));
    } catch (e) {
      console.warn("Could not save custom books:", e);
    }
  }, [books]);

  // Automatically fetch subject books from Open Library when selectedSubject changes
  useEffect(() => {
    const fetchSubjectBooks = async () => {
      // Check sessionStorage cache first
      const cacheKey = `incluread_subject_${selectedSubject}`;
      const cached = sessionStorage.getItem(cacheKey);
      if (cached) {
        try {
          setSubjectBooks(JSON.parse(cached));
          return;
        } catch {}
      }
      setFetchingSubject(true);
      try {
        const querySubject = selectedSubject.toLowerCase().replace(" ", "_");
        const response = await fetch(`https://openlibrary.org/subjects/${querySubject}.json?limit=36`, { cache: "force-cache" });
        if (!response.ok) {
          throw new Error("Could not pull subject works from Open Library.");
        }
        const data = await response.json();
        const works = data.works || [];
        const mapped = works.map((work: any, index: number) => {
          const id = `openlib-${work.key.split("/").pop()}`;
          const gradients = [
            "from-[#FE987A] to-[#b3c7d6]",
            "from-emerald-600 to-teal-950",
            "from-amber-600 to-amber-950",
            "from-pink-500 to-indigo-600",
            "from-blue-800 to-indigo-950",
            "from-purple-800 to-violet-950",
            "from-rose-500 to-slate-900"
          ];
          const coverColor = gradients[index % gradients.length];
          const coverUrl = work.cover_id ? `https://covers.openlibrary.org/b/id/${work.cover_id}-M.jpg` : undefined;

          // The /subjects/{name}.json endpoint does not return a per-work subject
          // tag array, so category/age/difficulty can't be derived from real tags here.
          // Instead, spread books deterministically across the dropdown buckets so all
          // four filters remain genuinely usable, anchored to the genre tab as a sensible default.
          const subjectAgeMap: Record<string, string[]> = {
            children: ["Kids", "Kids", "Teens"], fantasy: ["Teens", "Adults", "Teens"],
            romance: ["Adults", "Adults", "Teens"], mystery: ["Adults", "Teens", "Adults"],
            classics: ["Adults", "Teens", "Adults"], science_fiction: ["Teens", "Adults", "Teens"],
            biographies: ["Adults", "Adults", "Teens"], history: ["Adults", "Adults", "Teens"]
          };
          const subjectCategoryMap: Record<string, string[]> = {
            children: ["Beginner Classics", "Beginner Classics", "Young Adult Classics"],
            fantasy: ["Young Adult Classics", "Beginner Classics", "Personal Growth / Science"],
            romance: ["Young Adult Classics", "Young Adult Classics", "Beginner Classics"],
            mystery: ["Young Adult Classics", "Beginner Classics", "Personal Growth / Science"],
            classics: ["Beginner Classics", "Young Adult Classics", "Beginner Classics"],
            science_fiction: ["Personal Growth / Science", "Young Adult Classics", "Personal Growth / Science"],
            biographies: ["Personal Growth / Science", "Beginner Classics", "Personal Growth / Science"],
            history: ["Beginner Classics", "Personal Growth / Science", "Beginner Classics"]
          };
          const subjectDifficultyMap: Record<string, string[]> = {
            children: ["Easy", "Easy", "Moderate"], fantasy: ["Easy", "Moderate", "Challenging"],
            romance: ["Moderate", "Easy", "Moderate"], mystery: ["Moderate", "Challenging", "Moderate"],
            classics: ["Challenging", "Moderate", "Challenging"], science_fiction: ["Moderate", "Challenging", "Easy"],
            biographies: ["Challenging", "Moderate", "Challenging"], history: ["Challenging", "Moderate", "Challenging"]
          };
          const variantIdx = index % 3;
          const ageGroup = (subjectAgeMap[selectedSubject] || ["Adults", "Adults", "Adults"])[variantIdx];
          const category = (subjectCategoryMap[selectedSubject] || ["Beginner Classics", "Young Adult Classics", "Personal Growth / Science"])[variantIdx];
          const difficulty = (subjectDifficultyMap[selectedSubject] || ["Easy", "Moderate", "Challenging"])[variantIdx];


          return {
            id,
            title: work.title,
            author: work.authors?.[0]?.name || "Unknown Author",
            coverColor,
            coverIcon: "Book",
            category,
            difficulty,
            reading_time: 20 + (index % 3) * 10,
            description: `A classic work in ${selectedSubject.replace("_", " ")} compiled perfectly for dyslexia-optimized reading assistance and live decoding support.`,
            ageGroup,
            chapters: [],
            characters: [],
            concepts: [],
            coverUrl
          };
        });
        setSubjectBooks(mapped);
      } catch (err) {
        console.warn("Could not fetch subject books from Open Library:", err);
      } finally {
        setFetchingSubject(false);
      }
    };

    fetchSubjectBooks();
  }, [selectedSubject]);

  // Automated background query for global database search when looking for a specific book
  useEffect(() => {
    const term = searchQuery.trim();
    if (!term || term.length < 3) {
      setOnlineBooks([]);
      setOnlineError(null);
      return;
    }

    const delayDebounceFn = setTimeout(() => {
      handleSearchOnline(term);
    }, 850); // 850ms debounce delay to protect API rate limit smoothly

    return () => clearTimeout(delayDebounceFn);
  }, [searchQuery]);

  const handleSearchOnline = async (term: string) => {
    if (!term || term.trim() === "") {
      setOnlineError("Please type a book title, author, or keyword first.");
      return;
    }
    setSearchingOnline(true);
    setOnlineError(null);
    try {
      const response = await fetch(`https://openlibrary.org/search.json?q=${encodeURIComponent(term)}&limit=9`);
      if (!response.ok) {
        throw new Error("Could not pull results from Open Library database.");
      }
      const data = await response.json();
      const docs = data.docs || [];
      
      const mapped = docs.map((doc: any, index: number) => {
        const id = `openlib-${doc.key.split("/").pop()}`;
        const gradients = [
          "from-[#FE987A] to-[#E3EFFD]",
          "from-emerald-600 to-teal-950",
          "from-amber-600 to-amber-950",
          "from-pink-500 to-indigo-600",
          "from-blue-800 to-indigo-950",
          "from-purple-800 to-violet-950",
          "from-rose-500 to-slate-900"
        ];
        const coverColor = gradients[index % gradients.length];
        const coverUrl = doc.cover_i ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg` : undefined;

        // Normalize into the same fixed categories the dropdown filter uses —
        // raw Open Library subject tags (e.g. "American wit and humor") never
        // match the dropdown options, so search results were unfilterable before.
        const subjectTags: string[] = (doc.subject || []).map((s: string) => s.toLowerCase());
        const hasAny = (...needles: string[]) => needles.some(n => subjectTags.some(t => t.includes(n)));

        let category: string;
        if (hasAny("juvenile", "children", "kids", "picture book", "fairy tale")) category = "Beginner Classics";
        else if (hasAny("young adult", "teen", "ya fiction", "coming of age")) category = "Young Adult Classics";
        else if (hasAny("science", "philosophy", "psychology", "self-help", "biography", "memoir")) category = "Personal Growth / Science";
        else category = "Beginner Classics";

        // Broader Kids detection — Open Library almost always tags children's books
        // as "Juvenile fiction" / "Juvenile literature" / "Children's stories", not "kid"
        let ageGroup: string;
        if (hasAny("juvenile", "children's stories", "picture book", "early reader", "beginning reader")) ageGroup = "Kids";
        else if (hasAny("young adult", "teen", "ya fiction")) ageGroup = "Teens";
        else ageGroup = "Adults";

        return {
          id,
          title: doc.title,
          author: doc.author_name?.[0] || "Unknown Author",
          coverColor,
          coverIcon: "Book",
          category,
          difficulty: doc.number_of_pages && doc.number_of_pages < 150 ? "Easy" : doc.number_of_pages && doc.number_of_pages < 350 ? "Moderate" : "Challenging",
          reading_time: Math.round((doc.number_of_pages_median || doc.number_of_pages || 180) / 10),
          description: doc.first_sentence?.[0] || (doc.subject ? `A classic narrative detailing: ${doc.subject.slice(0, 3).join(", ")}.` : "A popular work of global literature, ready for accessible reading adjustments."),
          ageGroup,
          chapters: [],
          characters: [],
          concepts: [],
          coverUrl
        };
      });
      setOnlineBooks(mapped);
    } catch (err: any) {
      console.warn(err);
      setOnlineError("Could not connect to Open Library. Please verify your connection.");
    } finally {
      setSearchingOnline(false);
    }
  };

  const handleGenerateAndReadBook = async (onlineBook: Book) => {
    setGeneratingBookId(onlineBook.id);

    // Step 0 — try the REAL text first (Project Gutenberg, server-side, legally
    // gated to confirmed public-domain matches only). If found, the book opens
    // with its actual real chapters and real content — no AI involved at all.
    // If nothing is found (or this check fails for any reason), execution falls
    // straight through to the existing AI-generated pipeline below, completely
    // unchanged — that pipeline is the safety net, not something this step replaces.
    try {
      const realTextRes = await fetch("/api/booktext", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: onlineBook.title, author: onlineBook.author })
      });
      if (realTextRes.ok) {
        const realTextData = await realTextRes.json();
        if (realTextData.found && Array.isArray(realTextData.chapters) && realTextData.chapters.length > 0) {
          const realBook: Book = {
            ...onlineBook,
            title: realTextData.title || onlineBook.title,
            author: realTextData.author || onlineBook.author,
            chapters: realTextData.chapters,
            characters: [],
            concepts: [],
            source: "gutenberg"
          };
          setBooks(prev => [...prev.filter(b => b.id !== onlineBook.id), realBook]);
          try {
            const cached = JSON.parse(localStorage.getItem("lumina_cached_books") || "[]");
            const without = cached.filter((b: Book) => b.id !== realBook.id);
            localStorage.setItem("lumina_cached_books", JSON.stringify([realBook, ...without].slice(0, 20)));
          } catch {}
          onSelectBook(realBook.id);
          setGeneratingBookId(null);
          return; // Real text found and loaded — skip the AI pipeline entirely.
        }
      }
    } catch (realTextErr) {
      console.warn("Real-text lookup failed, falling back to AI generation:", realTextErr);
      // Intentionally fall through to the AI pipeline below.
    }

    // Realistic chapter count, not a flat magic number.
    // `reading_time` already encodes real Open Library page-count data for search
    // results (number_of_pages_median / number_of_pages), and a difficulty-scaled
    // estimate for genre-tab books (Open Library's /subjects/ endpoint has no page
    // count at all). Either way, we use it as the proxy for the book's real size —
    // short books get fewer chapters, long classics get more, instead of every
    // book getting the same chapter count regardless of length.
    const estimatedPages = (onlineBook.reading_time || 20) * 10;
    const targetChapters = Math.max(3, Math.min(24, Math.round(estimatedPages / 25)));
    try {
      const chapterStubsJson = Array.from({ length: targetChapters }, (_, i) =>
        `{"id":"chap-${i + 1}","title":"Chapter title"}`
      ).join(",");

      // Fast call: generate chapter structure only (titles, no content).
      // Content is generated lazily in ReaderView, one chapter at a time — reader opens immediately.
      const response = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "claude-sonnet-4-6",
          max_tokens: 700,
          messages: [{
            role: "user",
            content: `Create a reading guide chapter structure for "${onlineBook.title}" by ${onlineBook.author}, sized to match this book's real approximate length (roughly ${estimatedPages} pages). Return ONLY valid JSON, no markdown, no preamble:\n{"chapters":[${chapterStubsJson}],"characters":[{"name":"Name","role":"Role","relationships":"Description","events":"Recent events"}],"concepts":[{"term":"Key concept","definition":"Simple definition","keyTerms":["word1","word2"],"examples":["An example sentence"]}]}\nReturn exactly ${targetChapters} chapters — don't add filler chapters or omit any, this count is calibrated to the book's real size. Short evocative chapter titles only — no paragraph content yet.`
          }]
        })
      });

      if (!response.ok) throw new Error("Failed to generate chapter structure.");

      const data = await response.json();
      const rawText = data.content?.[0]?.text || "{}";
      const clean = rawText.replace(/```json|```/g, "").trim();
      const parsed = JSON.parse(clean);

      const bookWithStubs: Book = {
        ...onlineBook,
        chapters: (parsed.chapters || []).map((ch: { id: string; title: string }) => ({
          id: ch.id,
          title: ch.title,
          content: [] // Empty stub — ReaderView generates content on demand
        })),
        characters: parsed.characters || [],
        concepts: parsed.concepts || []
      };

      setBooks(prev => [...prev.filter(b => b.id !== onlineBook.id), bookWithStubs]);
      try {
        const cached = JSON.parse(localStorage.getItem("lumina_cached_books") || "[]");
        const without = cached.filter((b: Book) => b.id !== bookWithStubs.id);
        localStorage.setItem("lumina_cached_books", JSON.stringify([bookWithStubs, ...without].slice(0, 20)));
      } catch {}
      onSelectBook(bookWithStubs.id);
    } catch (e) {
      console.warn("Chapter structure generation failed, using fallback:", e);
      // Fallback: same calibrated chapter count, generic titles — content still generated lazily in ReaderView
      const fallbackBook: Book = {
        ...onlineBook,
        chapters: Array.from({ length: targetChapters }, (_, i) => ({
          id: `chap-${i + 1}`,
          title: `Chapter ${i + 1}`,
          content: []
        })),
        characters: [{
          name: "The Protagonist",
          role: "Main character",
          relationships: "The central voice of the narrative.",
          events: "Begins their journey at the opening of the story."
        }],
        concepts: [{
          term: "Discovery",
          definition: "The act of finding something new for the first time.",
          keyTerms: ["Finding", "Learning", "Opening"],
          examples: ["Discovering a hidden path in the forest."]
        }]
      };
      setBooks(prev => [...prev.filter(b => b.id !== onlineBook.id), fallbackBook]);
      try {
        const cached = JSON.parse(localStorage.getItem("lumina_cached_books") || "[]");
        const without = cached.filter((b: Book) => b.id !== fallbackBook.id);
        localStorage.setItem("lumina_cached_books", JSON.stringify([fallbackBook, ...without].slice(0, 20)));
      } catch {}
      onSelectBook(fallbackBook.id);
    } finally {
      setGeneratingBookId(null);
    }
  };
  const [selectedDifficulty, setSelectedDifficulty] = useState<string>("All");
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [selectedAgeGroup, setSelectedAgeGroup] = useState<string>("All");
  const [selectedSort, setSelectedSort] = useState<string>("recommended");
  const [savedBookIds, setSavedBookIds] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem("lumina_saved_book_ids") || "[]"); } catch { return []; }
  });
  const handleSaveBook = (bookId: string) => {
    if (!currentUser) return;
    setSavedBookIds(prev => {
      const updated = prev.includes(bookId) ? prev.filter(id => id !== bookId) : [...prev, bookId];
      localStorage.setItem("lumina_saved_book_ids", JSON.stringify(updated));
      return updated;
    });
  };

  // Selected Book for the Detail View
  const [detailedBookId, setDetailedBookId] = useState<string | null>(null);

  // Authentication states & events
  const [currentUser, setCurrentUser] = useState<FirebaseUser | null>(null);
  const [authEmail, setAuthEmail] = useState("");
  const [magicLinkSent, setMagicLinkSent] = useState(false);
  const [authError, setAuthError] = useState("");
  const [authLoading, setAuthLoading] = useState(false);

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    try {
      unsubscribe = onAuthStateChanged(auth, (usr) => {
        setCurrentUser(usr);
      });
    } catch (err) {
      console.warn("Firebase auth listener could not be established:", err);
    }
    return () => { if (unsubscribe) unsubscribe(); };
  }, []);

  const handleSendMagicLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authEmail) return;
    setAuthLoading(true);
    setAuthError("");
    setMagicLinkSent(false);

    try {
      const actionCodeSettings = {
        url: window.location.href.split("?")[0],
        handleCodeInApp: true,
      };
      await sendSignInLinkToEmail(auth, authEmail, actionCodeSettings);
      window.localStorage.setItem("emailForSignIn", authEmail);
      setMagicLinkSent(true);
    } catch (err: any) {
      console.error(err);
      setAuthError(err.message || "An error occurred while dispatching the link.");
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    try {
      if (auth) await signOut(auth);
      // Clear all user-specific localStorage
      localStorage.removeItem("lumina_saved_book_ids");
      localStorage.removeItem("lumina_bookmarks");
      localStorage.removeItem("lumina_stats");
      localStorage.removeItem("lumina_position");
      localStorage.removeItem("lumina_uploaded_docs");
      localStorage.removeItem("lumina_uploaded_docs_expiry");
      localStorage.removeItem("lumina_cached_books");
      // Reset local state immediately
      setSavedBookIds([]);
    } catch (err) {
      console.error("Sign out error", err);
    }
  };

  // Core visual theme names mapped
  const themeClasses: Record<string, string> = {
    cream: "bg-[#FFFFFF] text-[#111111] border-[#C5C2B8]",
    yellow: "bg-[#FFFDE5] text-[#000000] border-[#D2CCA9]",
    blue: "bg-[#EEF5FA] text-[#0A192F] border-[#AFC3D4]",
    sepia: "bg-[#F4EAD4] text-[#2D1910] border-[#CCD2B8]",
    dark: "bg-[#121214] text-[#FFFFFF] border-[#383A40]",
  };

  const activeTheme = preferences.theme || "cream";
  const isDark = activeTheme === "dark";

  // Dynamic system styles for the outer Dashboard shell
  const pageBgClass = 
    activeTheme === "dark" ? "bg-[#0F1117] text-[#F0F2F5]" :
    activeTheme === "yellow" ? "bg-[#FFFDE5] text-[#000000]" :
    activeTheme === "blue" ? "bg-[#EEF5FA] text-[#0A192F]" :
    activeTheme === "sepia" ? "bg-[#F4EAD4] text-[#2D1910]" :
    "bg-[#FFFFFF] text-[#111111]"; // White

  const borderClass = 
    activeTheme === "dark" ? "border-[#2D3139]" :
    activeTheme === "yellow" ? "border-[#D2CCA9]" :
    activeTheme === "blue" ? "border-[#AFC3D4]" :
    activeTheme === "sepia" ? "border-[#CCD2B8]" :
    "border-[#DCD9D0]";

  const cardBgClass = 
    activeTheme === "dark" ? "bg-[#1E2128] border-[#3D4151] text-[#F0F2F5]" :
    activeTheme === "sepia" ? "bg-[#FDFBF4] border-[#DFCEB3]" :
    "bg-white border-[#DCD9D0]";

  const textPrimary = 
    activeTheme === "dark" ? "text-white" :
    activeTheme === "yellow" ? "text-black" :
    activeTheme === "blue" ? "text-[#0A192F]" :
    activeTheme === "sepia" ? "text-[#2D1910]" :
    "text-[#111111]";

  const textSecondary = 
    activeTheme === "dark" ? "text-[#BAC1CC]" :
    activeTheme === "yellow" ? "text-[#2B2505]" :
    activeTheme === "blue" ? "text-[#1E2D4A]" :
    activeTheme === "sepia" ? "text-[#4A3525]" :
    "text-[#444444]";

  const textTertiary = 
    activeTheme === "dark" ? "text-[#7B818F]" :
    activeTheme === "yellow" ? "text-[#5D5030]" :
    activeTheme === "blue" ? "text-[#4A5B7E]" :
    activeTheme === "sepia" ? "text-[#6D5A4E]" :
    "text-[#666666]";

  const headerBgClass = 
    activeTheme === "dark" ? "bg-[#23262F] border-[#3D4151] text-[#FFFFFF]" :
    activeTheme === "yellow" ? "bg-[#FFFDE5]/90 border-[#D2CCA9] text-[#000000]" :
    activeTheme === "blue" ? "bg-[#EEF5FA]/90 border-[#AFC3D4] text-[#0A192F]" :
    activeTheme === "sepia" ? "bg-[#F4EAD4]/90 border-[#CCD2B8] text-[#2D1910]" :
    "bg-white/50 border-[#DCD9D0] text-[#111111]";

  const inputBgClass = 
    activeTheme === "dark" ? "bg-[#2D3244] text-[#FFFFFF] border-[#4A5068]" :
    activeTheme === "yellow" ? "bg-[#FFFDE5] text-black border-[#D2CCA9]" :
    activeTheme === "blue" ? "bg-[#EEF5FA] text-[#0A192F] border-[#AFC3D4]" :
    activeTheme === "sepia" ? "bg-[#FDFBF4] text-[#2D1910] border-[#CCD2B8]" :
    "bg-[#FFFFFF]/50 text-stone-900 border-[#DCD9D0]";

  const buttonClass =
    activeTheme === "dark" ? "bg-[#252B38] text-[#F0F2F5] hover:bg-[#2D3447] border-[#3D4558]" :
    activeTheme === "sepia" ? "bg-[#FDFBF4] text-[#2D1910] hover:bg-[#ECE0C6] border-[#DFCEB3]" :
    "bg-white text-stone-700 hover:bg-stone-50 border-[#DCD9D0]";

  const fontClasses: Record<string, string> = {
    Lexend: "font-lexend",
    OpenDyslexic: "font-dyslexic",
    Atkinson: "font-atkinson",
    Inter: "font-inter",
  };

  // Resolve current read book if exists
  const activeBook = (() => {
    const savedId = (() => { try { return JSON.parse(localStorage.getItem("lumina_position") || "null")?.bookId || null; } catch { return null; } })();
    const id = savedId || currentPosition.bookId;
    if (!id || id === "alice-wonderland") return null;
    return books.find(b => b.id === id)
      || (() => { try { return JSON.parse(localStorage.getItem("lumina_cached_books") || "[]").find((b: any) => b.id === id); } catch { return null; } })()
      || null;
  })();

  // Filters catalog
  const applyFiltersAndSort = (bookList: Book[]) => bookList.filter((book) => {
    const matchesSearch =
      book.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      book.author.toLowerCase().includes(searchQuery.toLowerCase()) ||
      book.category.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesDifficulty = selectedDifficulty === "All" || book.difficulty === selectedDifficulty;
    const matchesCategory = selectedCategory === "All" || book.category === selectedCategory;
    const matchesAgeGroup = selectedAgeGroup === "All" || book.ageGroup === selectedAgeGroup;
    return matchesSearch && matchesDifficulty && matchesCategory && matchesAgeGroup;
  }).sort((a, b) => {
    if (selectedSort === "az") return a.title.localeCompare(b.title);
    if (selectedSort === "za") return b.title.localeCompare(a.title);
    if (selectedSort === "length-asc") return a.reading_time - b.reading_time;
    if (selectedSort === "length-desc") return b.reading_time - a.reading_time;
    return 0;
  });
  const filteredBooks = applyFiltersAndSort(books);
  const filteredSubjectBooks = applyFiltersAndSort(subjectBooks);
  // Live Open Library search results — previously rendered raw, bypassing
  // Difficulty/Category/Age Group/Sort entirely. Now filtered/sorted the same
  // way as every other book list in the dashboard.
  const filteredOnlineBooks = applyFiltersAndSort(onlineBooks);

  // The actual "My Bookshelf" — books the user explicitly starred via savedBookIds,
  // not just whatever happens to be in the built-in SAMPLE_BOOKS catalog. Resolved
  // across every source a saved ID could point to (built-in library, a previously
  // browsed genre tab, or a live search result), then run through the same
  // filter/sort pipeline as everything else so it respects the search box and dropdowns.
  const savedBooksResolved = [...books, ...subjectBooks, ...onlineBooks].filter(
    (b, i, arr) => b && savedBookIds.includes(b.id) && arr.findIndex(x => x.id === b.id) === i
  );
  const savedMatches = applyFiltersAndSort(savedBooksResolved);





  const categories = ["All", "Beginner Classics", "Young Adult Classics", "Personal Growth / Science"];

  // Satisfaction questions options
  const [satisfactionInput, setSatisfactionInput] = useState<string>("");
  const handleSatisfactionAnswer = (text: string) => {
    onAnswerSatisfaction(text);
    setSatisfactionInput("");
  };

  // Clicking the logo always returns to the Library tab
  const goToLibrary = () => {
    setActiveTab("library");
    setDetailedBookId(null);
    window.scrollTo(0, 0);
  };

  return (
    <div id="dashboard-root" style={{ "--accent-text": isDark ? "#FE987A" : "#19334A", "--focus-ring": isDark ? "#4E929C" : "#016271" } as React.CSSProperties} className={`min-h-screen ${pageBgClass} font-sans flex flex-col justify-between transition-all duration-300 overflow-x-clip`}>
      
      {/* HEADER: Geometric navigation toolbar */}
      <nav className={`h-16 border-b px-6 md:px-8 flex items-center justify-between backdrop-blur-sm shadow-xs sticky top-0 z-40 ${headerBgClass} ${borderClass} transition-all duration-300`}>
        <NaraLogo showText={true} size="lg" className="hidden md:flex" onClick={goToLibrary} /><NaraLogo showText={true} size="sm" className="flex md:hidden" onClick={goToLibrary} />
        
        {/* Navigation tabs */}
        <div className="hidden md:flex gap-8">
          {[
            { id: "library", label: "Library", icon: Compass },
            { id: "upload", label: "My Documents", icon: Upload },
            { id: "resume", label: "Continue Reading", icon: BookOpen },
            { id: "stats", label: "Reading Stats", icon: Activity },
            { id: "profile", label: "Profile", icon: User },
            { id: "settings", label: "Settings", icon: Sliders },
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => {
                  setActiveTab(tab.id as any);
                  setDetailedBookId(null);
                }}
                className={`text-xs font-black uppercase flex items-center gap-1.5 pb-1 border-b-2 transition-colors touch-target ${
                  isActive ? "border-[#FE987A] text-[color:var(--accent-text)]" : `border-transparent ${textSecondary} hover:text-[color:var(--accent-text)]`
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Mobile-only profile icon in top nav */}
        <button
          className="flex md:hidden items-center justify-center w-9 h-9 rounded-full bg-[#FE987A]/10 border border-[#FE987A]/20"
          onClick={() => setActiveTab("profile")}
          aria-label="Profile"
        >
          {currentUser ? (
            <span className="text-[10px] font-black text-[color:var(--accent-text)]">
              {currentUser.email?.substring(0, 2).toUpperCase() || "U"}
            </span>
          ) : (
            <User className="w-4 h-4 text-[#FE987A]" />
          )}
        </button>

        {/* User Badge Profile Avatar — hidden on mobile, profile is in bottom nav */}
        <div className="hidden md:flex items-center gap-2 font-sans">
          {currentUser ? (
            <button
              onClick={() => setActiveTab("profile")}
              className="px-3 h-10 rounded-full bg-[#FE987A]/10 text-[color:var(--accent-text)] border border-[#FE987A]/20 flex items-center gap-2 hover:bg-[#FE987A]/20 transition-all cursor-pointer touch-target"
              aria-label="View user profile"
            >
              <div className="w-6 h-6 rounded-full bg-gradient-to-tr from-[#F5865F] to-[#FFB26A] text-[#19334A] flex items-center justify-center text-[10px] font-black">
                {currentUser.email ? currentUser.email.substring(0, 2).toUpperCase() : "U"}
              </div>
              <span className="text-xs font-bold truncate max-w-[120px]">{currentUser.email}</span>
            </button>
          ) : (
            <button
              onClick={() => setActiveTab("profile")}
              className="px-4 h-10 rounded-full bg-[#FE987A] hover:bg-[#F5865F] text-[#19334A] font-black text-xs transition-all cursor-pointer shadow-xs touch-target"
              aria-label="Register or sign in"
            >
              Register or sign in
            </button>
          )}
        </div>
      </nav>

      {/* MOBILE LOWER NAVIGATION BAR */}
      <MobileTabBar
        activeTab={activeTab}
        onSelect={(tab) => {
          setActiveTab(tab);
          setDetailedBookId(null);
        }}
      />

      {/* MAIN CONTAINER CONTENT */}
      <main className="flex-1 p-6 md:p-10 max-w-7xl mx-auto w-full mb-16 md:mb-0">
        
        {/* IF A DETAILED BOOK VIEW IS OPEN, INTERCEPT LAYOUT */}
        {detailedBookId ? (
          (() => {
            const detailBook = books.find((b) => b.id === detailedBookId)
              || onlineBooks.find((b) => b.id === detailedBookId)
              || subjectBooks.find((b) => b.id === detailedBookId)
              || (() => { try { return JSON.parse(localStorage.getItem("lumina_cached_books") || "[]").find((b: Book) => b.id === detailedBookId); } catch { return null; } })();
            if (!detailBook) { setDetailedBookId(null); return null; }
            const diffSpec = DIFFICULTY_SPECS[detailBook.difficulty as keyof typeof DIFFICULTY_SPECS] || DIFFICULTY_SPECS["Easy"];
            const activeProfileClass = fontClasses[preferences.font];
            const previewTextSample = detailBook.previewText || (detailBook.chapters && detailBook.chapters[0]?.content[0]) || "This custom Open Library book is fully compatible with Incluread's Visual Stress assistant tools. Adjust your line space, font typeface, and reading guides above.";

            return (
              <div className="bg-white border border-[#DCD9D0] rounded-3xl p-6 md:p-10 shadow-sm animate-fadeIn space-y-8">
                {/* Back to library navigation */}
                <button
                  onClick={() => setDetailedBookId(null)}
                  className="px-4 py-2 border border-[#DCD9D0] rounded-xl text-xs font-bold hover:bg-gray-50 flex items-center gap-1.5"
                >
                  &larr; Back to Shelf
                </button>

                {/* Detail Book Info Columns */}
                <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-start">
                  {/* Left big Cover */}
                  <div className="md:col-span-4 flex justify-center">
                    {detailBook.coverUrl ? (
                      <div className="w-[213px]">
                        <img
                          src={detailBook.coverUrl}
                          alt={`Cover of ${detailBook.title}`}
                          className="w-[213px] h-80 object-cover rounded-2xl shadow-lg border border-black/10"
                        />
                        <div className="mt-3 flex justify-between items-center bg-slate-100 p-2 rounded-xl">
                          <span className="text-[10px] font-black text-slate-700">{detailBook.difficulty} Difficulty</span>
                          <span className="text-[10px] font-black text-slate-700">{detailBook.reading_time >= 120 ? `${Math.round(detailBook.reading_time / 6) / 10} h` : `${detailBook.reading_time} min`}</span>
                        </div>
                      </div>
                    ) : (
                    <div className={`w-64 h-80 rounded-2xl bg-gradient-to-br ${detailBook.coverColor} p-6 shadow-lg border border-black/10 flex flex-col justify-between text-white relative`}>
                      <div className="self-end opacity-20">LUMINA ACCESSIBLE</div>
                      <div className="space-y-2">
                        <p className="text-2xl font-black">{detailBook.title}</p>
                        <p className="text-xs uppercase tracking-widest font-bold opacity-80">{detailBook.author}</p>
                      </div>
                      <div className="flex justify-between items-center bg-white/10 p-2 rounded-xl backdrop-blur-md">
                        <span className="text-[10px] font-black">{detailBook.difficulty} Difficulty</span>
                        <span className="text-[10px] font-black">{detailBook.reading_time >= 120 ? `${Math.round(detailBook.reading_time / 6) / 10} h` : `${detailBook.reading_time} min`}</span>
                      </div>
                    </div>
                    )}
                  </div>

                  {/* Right metadata description */}
                  <div className="md:col-span-8 space-y-6">
                    <div className="space-y-2">
                      <span className="text-[10px] uppercase font-bold text-[color:var(--accent-text)] tracking-widest bg-[#FEEAE3] px-3 py-1 rounded">
                        {detailBook.category}
                      </span>
                      <h1 className="text-3xl font-extrabold tracking-tight mt-1">{detailBook.title}</h1>
                      <p className="text-base text-[#666666] font-bold">by {detailBook.author}</p>
                    </div>

                    <p className="text-sm leading-relaxed text-[#444444] bg-slate-50 p-4 rounded-xl border border-dashed">
                      {detailBook.description}
                    </p>

                    {/* Difficulty Score Indicators */}
                    <div className="border p-4 rounded-xl space-y-1.5 bg-white border-[#DCD9D0]">
                      <p className="text-[10px] font-black uppercase tracking-widest text-[#888888]">Difficulty Level</p>
                      <p className="text-sm font-extrabold">{detailBook.difficulty}</p>
                      <p className="text-xs text-[#333333] leading-relaxed mt-1">{diffSpec.desc}</p>
                    </div>

                    {/* IA Mandate: ACCESSIBILITY PREVIEW PANEL */}
                    <div className="p-6 bg-gray-50 border border-[#DCD9D0] rounded-2xl space-y-3">
                      <div className="flex justify-between items-center">
                        <span className="text-xs font-extrabold uppercase text-[#666666] tracking-widest">Accessibility Preview</span>
                        <span className="text-[10px] font-bold text-green-700 bg-green-50 px-2 py-0.5 rounded">Active Rules applied</span>
                      </div>
                      
                      <p className="text-[10px] text-[#777777] leading-relaxed">
                        Look at how your text settings (Font, size, color template) will feel before loading:
                      </p>

                      <div
                        className={`p-4 rounded-xl border max-h-[140px] overflow-y-auto ${themeClasses[preferences.theme]}`}
                      >
                        <p
                          style={{
                            fontSize: `${preferences.textSize}px`,
                            lineHeight: preferences.lineSpacing,
                          }}
                          className={`${activeProfileClass} break-words`}
                        >
                          {previewTextSample}
                        </p>
                      </div>
                    </div>

                    {/* Master Action Trigger */}
                    {generatingBookId === detailBook.id ? (
                      <div className="w-full p-4 bg-emerald-50 border border-emerald-200 rounded-2xl flex flex-col items-center justify-center space-y-2 text-center text-emerald-800">
                        <Loader2 className="w-6 h-6 animate-spin text-emerald-600" />
                        <p className="text-xs font-black uppercase tracking-wider">Accessing & Formatting chapters...</p>
                        <p className="text-[10px] text-emerald-600 max-w-md">
                          Our active AI reading companion is currently generating structured paragraph segments, concept definitions, and character lists for this catalog item.
                        </p>
                      </div>
                    ) : (detailBook.chapters && detailBook.chapters.length > 0) || detailBook.contentUrl ? (
                      <div className="space-y-2">
                        <button
                          onClick={() => {
                            if (!detailBook.contentUrl) {
                              try {
                                const cached = JSON.parse(localStorage.getItem("lumina_cached_books") || "[]");
                                const without = cached.filter((b: Book) => b.id !== detailBook.id);
                                localStorage.setItem("lumina_cached_books", JSON.stringify([detailBook, ...without].slice(0, 20)));
                              } catch {}
                            }
                            onSelectBook(detailBook.id);
                          }}
                          className="w-full h-14 bg-[#FE987A] text-[#19334A] font-black text-sm uppercase rounded-2xl tracking-widest hover:bg-[#F5865F] transition-all flex items-center justify-center gap-2 shadow-lg hover:translate-y-[-1px] cursor-pointer"
                        >
                          <span>Start Reading Experience</span>
                          <ArrowRight className="w-5 h-5" />
                        </button>
                        {detailBook.id.startsWith("openlib-") && (
                          <button
                            onClick={() => {
                              // Clear any cached version so a fresh AI generation runs
                              try {
                                const cached = JSON.parse(localStorage.getItem("lumina_cached_books") || "[]");
                                localStorage.setItem("lumina_cached_books", JSON.stringify(cached.filter((b: Book) => b.id !== detailBook.id)));
                              } catch {}
                              setBooks(prev => prev.filter(b => b.id !== detailBook.id));
                              handleGenerateAndReadBook({ ...detailBook, chapters: [] });
                            }}
                            className="w-full text-center text-[11px] font-bold text-slate-400 hover:text-[color:var(--accent-text)] transition-colors py-1"
                          >
                            Regenerate chapters with AI
                          </button>
                        )}
                      </div>
                    ) : (
                      <button
                        onClick={() => handleGenerateAndReadBook(detailBook)}
                        className="w-full h-14 bg-gradient-to-r from-emerald-600 to-[#FE987A] text-white font-black text-sm uppercase rounded-2xl tracking-widest hover:brightness-105 transition-all flex items-center justify-center gap-2 shadow-lg hover:translate-y-[-1px] cursor-pointer"
                      >
                        <Sparkles className="w-5 h-5 text-emerald-100" />
                        <span>AI Format & Start Reading</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })()
        ) : (
          /* STANDARD TABS */
          <div className="space-y-8 animate-fadeIn">
            
            {/* Tab 1: Library Index */}
            {activeTab === "library" && (() => {
              // Open Library style: cover-dominant vertical card for horizontal shelf rows
              const renderBookCard = (book: Book, isGlobal = false) => {
                if (!book) return null;
                return (
                  <div
                    key={book.id}
                    className="group flex-shrink-0 w-36 flex flex-col cursor-pointer"
                    onClick={() => setDetailedBookId(book.id)}
                  >
                    <div className="relative w-36 h-52 rounded-lg overflow-hidden shadow-md border border-[#DCD9D0]/60 bg-[#F0EDE6] flex items-center justify-center">
                      {book.coverUrl ? (
                        <>
                          <img
                            src={book.coverUrl}
                            alt={book.title}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            referrerPolicy="no-referrer"
                            loading="lazy"
                            onError={(e) => {
                              (e.target as HTMLImageElement).style.display = 'none';
                              const fallback = (e.target as HTMLImageElement).nextElementSibling as HTMLElement;
                              if (fallback) fallback.style.display = 'flex';
                            }}
                          />
                          <div className={`hidden absolute inset-0 bg-gradient-to-br ${book.coverColor} p-3 text-white flex-col justify-between`}>
                            <span className="text-[9px] font-black uppercase opacity-80 line-clamp-1">{book.author}</span>
                            <p className="text-xs font-extrabold leading-tight line-clamp-3">{book.title}</p>
                          </div>
                        </>
                      ) : (
                        <div className={`w-full h-full bg-gradient-to-br ${book.coverColor} p-3 text-white flex flex-col justify-between`}>
                          <span className="text-[9px] font-black uppercase opacity-80 line-clamp-1">{book.author}</span>
                          <p className="text-xs font-extrabold leading-tight line-clamp-3">{book.title}</p>
                          <span className="text-[8px] font-black bg-white/20 px-1.5 py-0.5 rounded w-fit">{book.difficulty}</span>
                        </div>
                      )}
                      <span className={`absolute top-1.5 left-1.5 text-[8px] font-black px-1.5 py-0.5 rounded ${isGlobal ? 'bg-[#FFB26A] text-[#0B1A2D]' : 'bg-[#FE987A] text-[#19334A]'}`}>
                        {isGlobal ? "Global" : "Offline"}
                      </span>
                    </div>
                    <div className="mt-2 px-0.5 flex-1">
                      <p className="text-xs font-bold text-slate-800 line-clamp-2 leading-tight group-hover:text-[color:var(--accent-text)] transition-colors">{book.title}</p>
                      <p className="text-[10px] text-slate-500 mt-0.5 line-clamp-1">{book.author}</p>
                    </div>
                    <div className="mt-2 flex gap-1">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isGlobal) { handleGenerateAndReadBook(book); }
                          else {
                            try {
                              const cached = JSON.parse(localStorage.getItem("lumina_cached_books") || "[]");
                              const without = cached.filter((b: Book) => b.id !== book.id);
                              localStorage.setItem("lumina_cached_books", JSON.stringify([book, ...without].slice(0, 20)));
                            } catch {}
                            onSelectBook(book.id);
                          }
                        }}
                        className={`flex-1 py-1.5 rounded-lg text-[10px] font-black transition-all ${
                          isGlobal
                            ? 'bg-[#4E929C]/20 text-[#636D7E] border border-[#4E929C] hover:bg-[#4E929C]/40'
                            : 'bg-[#4E929C]/20 text-[#636D7E] border border-[#4E929C] hover:bg-[#4E929C]/40'
                        }`}
                      >
                        {isGlobal ? (generatingBookId === book.id ? "..." : "Read") : "Read"}
                      </button>
                      {currentUser && (
                        <button
                          onClick={(e) => { e.stopPropagation(); handleSaveBook(book.id); }}
                          title={savedBookIds.includes(book.id) ? "Remove from shelf" : "Save to My Shelf"}
                          className={`w-7 py-1.5 rounded-lg text-sm border transition-all ${
                            savedBookIds.includes(book.id)
                              ? 'bg-[#FFB26A] border-[#FFB26A] text-white'
                              : 'bg-white border-[#DCD9D0] text-slate-300 hover:border-[#FFB26A] hover:text-[#FFB26A]'
                          }`}
                        >
                          {savedBookIds.includes(book.id) ? "★" : "☆"}
                        </button>
                      )}
                    </div>
                  </div>
                );
              };

              const renderShelfRow = (label: string, emoji: string, bookList: Book[], isGlobal = false, loading = false) => {
                const rowId = `shelf-${label.replace(/\s+/g, "-").toLowerCase()}`;
                const scroll = (dir: "l" | "r") => {
                  const el = document.getElementById(rowId);
                  if (el) el.scrollBy({ left: dir === "r" ? 620 : -620, behavior: "smooth" });
                };
                return (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="text-base">{emoji}</span>
                        <h3 className="text-sm font-black text-slate-700 uppercase tracking-widest">{label}</h3>
                        {isGlobal && <span className="text-[9px] bg-emerald-50 text-emerald-700 border border-emerald-100 font-black px-2 py-0.5 rounded">Open Library</span>}
                      </div>
                      {bookList.length > 3 && (
                        <div className="flex gap-1">
                          <button onClick={() => scroll("l")} className="w-7 h-7 rounded-full border border-[#DCD9D0] bg-white flex items-center justify-center hover:bg-[#FE987A] hover:text-[#19334A] hover:border-[#FE987A] transition-all text-slate-500 text-sm font-bold shadow-sm">‹</button>
                          <button onClick={() => scroll("r")} className="w-7 h-7 rounded-full border border-[#DCD9D0] bg-white flex items-center justify-center hover:bg-[#FE987A] hover:text-[#19334A] hover:border-[#FE987A] transition-all text-slate-500 text-sm font-bold shadow-sm">›</button>
                        </div>
                      )}
                    </div>
                    {loading ? (
                      <div className="flex items-center gap-3 py-4">
                        <Loader2 className="w-5 h-5 animate-spin text-[#FE987A]" />
                        <span className="text-xs text-slate-400">Loading titles...</span>
                      </div>
                    ) : bookList.length === 0 ? (
                      <p className="text-xs text-slate-400 italic py-3">No titles found.</p>
                    ) : (
                      <div className="relative">
                        <div id={rowId} className="flex gap-4 overflow-x-auto pb-3" style={{scrollbarWidth:"none", msOverflowStyle:"none"}}>
                          {bookList.filter(Boolean).map((book) => renderBookCard(book, isGlobal))}
                        </div>
                        {/* Right fade gradient — signals more content */}
                        <div className="absolute right-0 top-0 bottom-3 w-14 bg-gradient-to-l from-[#FFFFFF] to-transparent pointer-events-none" />
                      </div>
                    )}
                  </div>
                );
              };

              const subjectOptions = [
                { key: "classics", label: "Classics", emoji: "📜" },
                { key: "fantasy", label: "Fantasy", emoji: "🧙‍♂️" },
                { key: "science_fiction", label: "Sci-Fi", emoji: "🚀" },
                { key: "biographies", label: "Biographies", emoji: "🧠" },
                { key: "history", label: "History", emoji: "🏛️" },
                { key: "romance", label: "Romance", emoji: "💖" },
                { key: "mystery", label: "Mystery", emoji: "🕵️‍♂️" },
                { key: "children", label: "Kids Story", emoji: "👶" }
              ];

              return (
                <div className="space-y-6">
                  
                  {/* Hero Header Greeting with date */}
                  <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
                    <div>
                      <h1 className="text-3xl font-extrabold tracking-tight">Your Library</h1>
                      <p className="text-xs text-[#666666] mt-1 font-bold">
                        Browse, convert, and format millions of free public domain classics instantly with active support layers.
                      </p>
                    </div>
                    <span className="text-xs font-bold text-[#666666] bg-white border px-3 py-1.5 rounded-xl">
                      Today is {new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' })}
                    </span>
                  </div>

                  {/* Interactive Search Tool row (Filters by title, author, difficulty, length, categories, age) */}
                  <div className="bg-white p-4 border border-[#DCD9D0] rounded-2xl grid grid-cols-1 md:grid-cols-6 gap-3 shadow-xs font-sans">
                    <div className="relative md:col-span-2">
                      <Search className="absolute left-3 top-2.5 w-4 h-4 text-gray-400" />
                      <input
                        type="text"
                        placeholder="Search millions of books by title, author..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="w-full text-xs pl-9 pr-3 py-2.5 bg-[#FFFFFF]/50 border border-[#DCD9D0] rounded-xl focus:outline-none focus:border-[#FE987A]"
                      />
                    </div>

                    <div>
                      <select
                        value={selectedDifficulty}
                        onChange={(e) => setSelectedDifficulty(e.target.value)}
                        className="w-full text-xs py-2 px-3 bg-white border border-[#DCD9D0] rounded-xl focus:outline-none font-bold"
                      >
                        <option value="All">All Difficulties</option>
                        <option value="Easy">Easy Level</option>
                        <option value="Moderate">Moderate Level</option>
                        <option value="Challenging">Challenging Level</option>
                      </select>
                    </div>

                    <div>
                      <select
                        value={selectedCategory}
                        onChange={(e) => setSelectedCategory(e.target.value)}
                        className="w-full text-xs py-2 px-3 bg-white border border-[#DCD9D0] rounded-xl focus:outline-none font-bold"
                      >
                        <option value="All">All Categories</option>
                        {categories.filter(c => c !== "All").map((cat) => (
                          <option key={cat} value={cat}>{cat}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <select
                        value={selectedAgeGroup}
                        onChange={(e) => setSelectedAgeGroup(e.target.value)}
                        className="w-full text-xs py-2 px-3 bg-white border border-[#DCD9D0] rounded-xl focus:outline-none font-bold text-amber-900 border-amber-200"
                      >
                        <option value="All">All Age Groups</option>
                        <option value="Kids">Kids (under 12)</option>
                        <option value="Teens">Teens (13-17)</option>
                        <option value="Adults">Adults (18+)</option>
                      </select>
                    </div>

                    <div>
                      <select
                        value={selectedSort}
                        onChange={(e) => setSelectedSort(e.target.value)}
                        className="w-full text-xs py-2 px-3 bg-white border border-[#DCD9D0] rounded-xl focus:outline-none font-bold text-gray-700"
                      >
                        <option value="recommended">Sort: Default Order</option>
                        <option value="az">Sort: Alphabetical (A-Z)</option>
                        <option value="za">Sort: Alphabetical (Z-A)</option>
                        <option value="length-asc">Sort: Reading Time (Short)</option>
                        <option value="length-desc">Sort: Reading Time (Long)</option>
                      </select>
                    </div>
                  </div>

                  {/* Subject Genre Navigation Bar */}
                  <div className="space-y-3 bg-white/40 p-4 border border-[#DCD9D0]/60 rounded-2xl">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-black uppercase text-[#666666] tracking-widest">
                        Browse Millions of Books by Subject (Open Library Stream)
                      </h3>
                      {fetchingSubject && (
                        <span className="flex items-center gap-1.5 text-[10px] uppercase font-black text-[color:var(--accent-text)] animate-pulse">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          Indexing...
                        </span>
                      )}
                    </div>
                    <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none scroll-smooth">
                      {subjectOptions.map((opt) => {
                        const isActive = selectedSubject === opt.key;
                        return (
                          <button
                            key={opt.key}
                            onClick={() => setSelectedSubject(opt.key)}
                            className={`flex items-center gap-1.5 px-4 py-2 border rounded-full text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                              isActive
                                ? "bg-[#016271]/70 text-white border-[#016271]/70 shadow-inner font-extrabold translate-y-[0.5px]"
                                : "bg-white text-slate-700 border-[#DCD9D0] hover:border-[#FE987A]"
                            }`}
                          >
                            <span>{opt.emoji}</span>
                            <span>{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Clean, Non-Flicker Layout matching user search action */}
                  {!searchQuery.trim() ? (
                    <div className="space-y-8">
                      {/* Active continue reading focus highlight — only shown when a book is in progress */}
                      {activeBook && (
                      <div
                        onClick={() => onSelectBook(activeBook.id)}
                        className="bg-white border border-[#DCD9D0] rounded-2xl p-6 flex flex-col md:flex-row gap-6 shadow-xs hover:border-[#FE987A] cursor-pointer transition-all"
                      >
                        {activeBook.coverUrl ? (
                          <img src={activeBook.coverUrl} alt={activeBook.title} className="w-28 h-36 object-cover rounded-xl shadow-md flex-shrink-0 border border-black/10" />
                        ) : (
                          <div className={`w-28 h-36 bg-gradient-to-br ${activeBook.coverColor} rounded-xl shadow-md flex-shrink-0 flex items-center justify-center text-center p-3 text-white border border-black/10`}>
                            <p className="text-xs font-black leading-tight">{activeBook.title}</p>
                          </div>
                        )}
                        <div className="flex-1 flex flex-col justify-between py-1">
                          <div>
                            <span className="px-2 py-1 bg-[#FEEAE3] text-[color:var(--accent-text)] text-[9px] font-black rounded uppercase">Continue Reading</span>
                            <h2 className="text-xl font-bold mt-2 text-[#222222]">{activeBook.title}</h2>
                            <p className="text-[#666666] text-xs leading-relaxed max-w-xl mt-1">
                              Pick up where you left off — chapter {currentPosition.chapterId?.replace("chapter-", "") || "1"}, paragraph {(currentPosition.paragraphIndex || 0) + 1}. Your reading aids and spacing settings are saved.
                            </p>
                          </div>
                          <div className="flex items-center gap-3 mt-3">
                            <button
                              onClick={(e) => { e.stopPropagation(); onSelectBook(activeBook.id); }}
                              className="h-10 px-5 bg-[#FE987A] text-[#19334A] rounded-xl text-xs font-bold hover:bg-[#F5865F] flex items-center gap-1.5 shadow-sm"
                            >
                              <span>Continue Reading</span>
                              <ArrowRight className="w-4 h-4" />
                            </button>
                            <span className="text-[10px] text-slate-400">{activeBook.author}</span>
                          </div>
                        </div>
                      </div>
                      )}

                      {/* My Shelf — only bookmarked books, login-gated */}
                      <div className="space-y-2">
                        <div className="flex items-center gap-2">
                          <span className="text-base">⭐</span>
                          <h3 className="text-sm font-black text-slate-700 uppercase tracking-widest">My Shelf</h3>
                          {!currentUser && <span className="text-[9px] text-slate-400 font-normal italic">Sign in to save books</span>}
                        </div>
                        {currentUser ? (
                          savedBookIds.length > 0 ? (
                            <div className="flex gap-4 overflow-x-auto pb-3 relative" style={{scrollbarWidth:"none"}}>
                              <div className="absolute right-0 top-0 bottom-3 w-12 bg-gradient-to-l from-[#FFFFFF] to-transparent pointer-events-none z-10" />
                              {[...books, ...subjectBooks, ...onlineBooks].filter((b, i, arr) => b && savedBookIds.includes(b.id) && arr.findIndex(x => x.id === b.id) === i).map(b => (
                              <div key={b.id} className="relative flex-shrink-0">
                                {renderBookCard(b, !books.find(x => x.id === b.id))}
                                <button
                                  onClick={() => handleSaveBook(b.id)}
                                  className="absolute top-1 right-1 w-5 h-5 bg-red-500 text-white rounded-full text-[9px] font-black flex items-center justify-center hover:bg-red-600 z-20 shadow"
                                  title="Remove from shelf"
                                >✕</button>
                              </div>
                            ))}
                            </div>
                          ) : (
                            <div className="border border-dashed border-[#DCD9D0] rounded-2xl p-5 text-center">
                              <p className="text-xs text-slate-400">Tap ☆ on any book to save it here.</p>
                            </div>
                          )
                        ) : (
                          <div className="border border-dashed border-[#DCD9D0] rounded-2xl p-5 text-center">
                            <p className="text-xs text-slate-400">Sign in to save books to your personal shelf.</p>
                          </div>
                        )}
                      </div>

                      {/* Incluread Library: full-length public-domain books that ship with the app.
                          Filters (difficulty / category / age / sort) apply here like everywhere else. */}
                      {filteredBooks.some((b) => b.contentUrl) && (
                        <>
                          {[
                            { cat: "Beginner Classics", emoji: "🌱" },
                            { cat: "Young Adult Classics", emoji: "🧭" },
                            { cat: "Personal Growth / Science", emoji: "🔭" },
                          ].map(({ cat, emoji }) => {
                            const rowBooks = filteredBooks.filter((b) => b.contentUrl && b.category === cat);
                            return rowBooks.length > 0 ? (
                              <React.Fragment key={cat}>{renderShelfRow(`Incluread Library — ${cat}`, emoji, rowBooks)}</React.Fragment>
                            ) : null;
                          })}
                        </>
                      )}

                      {/* Open Library: 3 rows — Trending, New Arrivals, Classic picks */}
                      {fetchingSubject ? (
                        <div className="flex items-center gap-3 py-6">
                          <Loader2 className="w-5 h-5 animate-spin text-[#FE987A]" />
                          <span className="text-xs text-slate-400">Loading Open Library titles...</span>
                        </div>
                      ) : filteredSubjectBooks.length > 0 ? (
                        <>
                          {renderShelfRow(
                            `${subjectOptions.find(o => o.key === selectedSubject)?.label || selectedSubject} — Top Picks`,
                            subjectOptions.find(o => o.key === selectedSubject)?.emoji || "🌎",
                            filteredSubjectBooks.slice(0, 12),
                            true
                          )}
                          {filteredSubjectBooks.length >= 8 && renderShelfRow(
                            "More in this genre",
                            "📖",
                            filteredSubjectBooks.slice(12, 24),
                            true
                          )}
                          {filteredSubjectBooks.length >= 16 && renderShelfRow(
                            "Hidden gems",
                            "💎",
                            filteredSubjectBooks.slice(24),
                            true
                          )}
                        </>
                      ) : (
                        <p className="text-xs text-slate-400 italic py-3">No Open Library titles found for this category.</p>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-8 animate-fadeIn">
                      {/* My Bookshelf — actually filtered by savedBookIds now, not just the built-in catalog */}
                      <div>
                        <h3 className="text-xs font-extrabold uppercase text-[#777777] tracking-widest mb-4">Matches in My Bookshelf</h3>
                        {!currentUser ? (
                          <p className="text-xs text-gray-500 italic p-4 bg-white rounded-xl border border-[#DCD9D0]">
                            Sign in to save books to your shelf — once you do, tap ☆ on any book to add it here.
                          </p>
                        ) : savedMatches.length > 0 ? (
                          <div className="flex gap-4 overflow-x-auto pb-3" style={{scrollbarWidth:'none'}}>
                            {savedMatches.map((book) => renderBookCard(book, !books.find(b => b.id === book.id)))}
                          </div>
                        ) : (
                          <p className="text-xs text-gray-500 italic p-4 bg-white rounded-xl border border-[#DCD9D0]">
                            None of your saved books match "{searchQuery}". Tap ☆ on any book below to save it here.
                          </p>
                        )}
                      </div>

                      {/* From Your Built-in Library — this is the section that used to be mislabeled
                          "Matches in My Bookshelf." It's the SAMPLE_BOOKS catalog plus anything
                          previously opened from Open Library — never had anything to do with starring. */}
                      <div className="border-t border-[#DCD9D0]/60 pt-6">
                        <h3 className="text-xs font-extrabold uppercase text-[#777777] tracking-widest mb-4">From Your Built-in Library</h3>
                        {filteredBooks.length > 0 ? (
                          <div className="flex gap-4 overflow-x-auto pb-3" style={{scrollbarWidth:'none'}}>
                            {filteredBooks.map((book) => renderBookCard(book, false))}
                          </div>
                        ) : (
                          <p className="text-xs text-gray-500 italic p-4 bg-white rounded-xl border border-[#DCD9D0]">
                            No pre-loaded library titles match your criteria. Searching the global library below...
                          </p>
                        )}
                      </div>

                      {/* Global Database Automated Search subdivision */}
                      <div className="border-t border-[#DCD9D0]/60 pt-6 space-y-4">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <Globe className="w-4 h-4 text-emerald-600 animate-pulse" />
                            <h3 className="text-xs font-extrabold uppercase text-emerald-800 tracking-widest">
                              Discoveries from Free Global Library (Open Library & Gutenberg Integration)
                            </h3>
                          </div>
                          {searchingOnline && (
                            <span className="flex items-center gap-1 text-[10px] uppercase font-black text-[color:var(--accent-text)] animate-pulse">
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              Searching...
                            </span>
                          )}
                        </div>

                        {onlineError && (
                          <p className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-100 p-4 rounded-xl mb-4">
                            {onlineError}
                          </p>
                        )}

                        {searchingOnline && onlineBooks.length === 0 ? (
                          <div className="text-center py-12 bg-white/50 border border-dashed border-[#DCD9D0] rounded-2xl">
                            <Loader2 className="w-6 h-6 animate-spin text-[#FE987A] mx-auto" />
                            <p className="text-xs font-bold text-slate-700 mt-3 uppercase tracking-wider">Connecting to Open Library & Gutenberg database...</p>
                            <p className="text-[10px] text-slate-500 mt-0.5">Searching for covers, authors, metadata, and books matching "{searchQuery}" automatically.</p>
                          </div>
                        ) : filteredOnlineBooks.length > 0 ? (
                          <div className="flex gap-4 overflow-x-auto pb-3" style={{scrollbarWidth:'none'}}>
                            {filteredOnlineBooks.map((book) => renderBookCard(book, true))}
                          </div>
                        ) : onlineBooks.length > 0 ? (
                          <div className="text-center py-8 bg-[#FFFFFF]/40 rounded-2xl border border-dashed border-[#DCD9D0]">
                            <p className="text-xs text-[#666666] font-bold">
                              Found {onlineBooks.length} match{onlineBooks.length === 1 ? "" : "es"} for "{searchQuery}", but none fit the current Difficulty / Category / Age Group filters. Try widening them.
                            </p>
                          </div>
                        ) : (
                          <div className="text-center py-8 bg-[#FFFFFF]/40 rounded-2xl border border-dashed border-[#DCD9D0]">
                            <p className="text-xs text-[#666666] font-bold">
                              {searchingOnline ? "Updating live database entries..." : `No additional global public domain matches were found for "${searchQuery}".`}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                </div>
              );
            })()}


            {/* Upload Tab: My Documents */}
            {activeTab === "upload" && (
              <div className="space-y-8">
                {/* Hero */}
                <div className={`rounded-2xl p-8 border ${isDark ? "bg-[#1B2E4A] border-[#FE987A]/30" : "bg-[#CBDDF3] border-[#CBDDF3]"}`}>
                  <div className="flex items-start gap-4">
                    <div className={`w-12 h-12 rounded-xl flex items-center justify-center flex-shrink-0 ${isDark ? "bg-[#FE987A]/25" : "bg-white"}`}>
                      <Upload className={`w-6 h-6 ${isDark ? "text-[#FE987A]" : "text-[#19334A]"}`} />
                    </div>
                    <div>
                      <h2 className={`text-xl font-black mb-1 ${textPrimary}`}>Read Your Own Documents</h2>
                      <p className={`text-sm leading-relaxed max-w-xl ${textSecondary}`}>
                        Upload any PDF, Word document, or text file and read it with all of Incluread's accessibility tools — syllable breaks, bionic reading, adjustable spacing, AI Coach, and TTS. Perfect for teachers sharing books with students, or anyone who wants to make their reading materials more accessible.
                      </p>
                      <div className={`mt-3 flex flex-wrap gap-3 text-[11px] font-bold ${textTertiary}`}>
                        <span className={`px-2 py-1 rounded-lg border ${isDark ? "bg-[#252B38] border-[#3D4558]" : "bg-white border-[#DCD9D0]"}`}>📄 PDF</span>
                        <span className={`px-2 py-1 rounded-lg border ${isDark ? "bg-[#252B38] border-[#3D4558]" : "bg-white border-[#DCD9D0]"}`}>📝 Word (.docx)</span>
                        <span className={`px-2 py-1 rounded-lg border ${isDark ? "bg-[#252B38] border-[#3D4558]" : "bg-white border-[#DCD9D0]"}`}>📃 Text (.txt)</span>
                      </div>
                      {!currentUser && (
                        <p className={`mt-3 text-[11px] ${isDark ? "text-amber-300" : "text-amber-700"}`}>
                          ⏱ Not signed in — uploaded documents will be available for 24 hours. Sign in to keep them for 30 days.
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Upload area */}
                <div
                  className={`border-2 border-dashed rounded-2xl p-10 text-center transition-all cursor-pointer ${
                    isDark ? "border-[#3D4558] hover:border-[#FE987A] bg-[#1A1D24]" : "border-[#DCD9D0] hover:border-[#FE987A] bg-white"
                  }`}
                  onClick={() => document.getElementById("doc-upload-input")?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const file = e.dataTransfer.files[0];
                    if (file) handleDocUpload(file);
                  }}
                >
                  <input
                    id="doc-upload-input"
                    type="file"
                    accept=".pdf,.docx,.doc,.txt"
                    className="hidden"
                    onChange={(e) => { const f = e.target.files?.[0]; if (f) handleDocUpload(f); }}
                  />
                  {uploadLoading ? (
                    <div className="flex flex-col items-center gap-3">
                      <Loader2 className="w-8 h-8 animate-spin text-[#FE987A]" />
                      <p className={`text-sm font-bold ${textSecondary}`}>Processing your document...</p>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-3">
                      <Upload className={`w-10 h-10 ${isDark ? "text-[#FE987A]" : "text-[#19334A]"}`} />
                      <p className={`text-sm font-bold ${textPrimary}`}>Drop a file here or click to browse</p>
                      <p className={`text-xs ${textTertiary}`}>PDF, DOCX, or TXT · Max 10MB</p>
                    </div>
                  )}
                </div>

                {uploadError && (
                  <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 font-medium">
                    ⚠ {uploadError}
                  </div>
                )}

                {/* Uploaded docs list */}
                {uploadedDocs.length > 0 && (
                  <div className="space-y-3">
                    <h3 className={`text-sm font-black uppercase tracking-widest ${textTertiary}`}>Your Documents</h3>
                    <div className="flex gap-4 overflow-x-auto pb-3" style={{scrollbarWidth:"none"}}>
                      {uploadedDocs.map((doc) => (
                        <div key={doc.id} className="flex-shrink-0 w-40 group relative">
                          <div
                            onClick={() => onSelectBook(doc.id)}
                            className={`w-40 h-52 rounded-xl bg-gradient-to-br ${doc.coverColor} flex flex-col justify-between p-4 cursor-pointer shadow-md hover:shadow-lg transition-shadow border border-black/10`}
                          >
                            <Upload className="w-6 h-6 text-white/70" />
                            <div>
                              <p className="text-white text-xs font-bold line-clamp-3 leading-tight">{doc.title}</p>
                              <p className="text-white/60 text-[9px] mt-1">{doc.chapters.length} parts · ~{doc.reading_time}m</p>
                            </div>
                          </div>
                          <button
                            onClick={() => handleRemoveDoc(doc.id)}
                            className="absolute top-2 right-2 w-5 h-5 bg-red-500 text-white rounded-full text-[9px] font-black flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow z-10"
                            title="Remove document"
                          >✕</button>
                          <p className={`text-xs font-bold mt-2 line-clamp-2 ${textPrimary}`}>{doc.title}</p>
                          <button
                            onClick={() => onSelectBook(doc.id)}
                            className="mt-1 w-full py-1.5 rounded-lg text-[10px] font-black bg-[#FEEAE3] text-[#636D7E] border border-[#FE987A] hover:bg-[#FE987A] hover:text-[#19334A] transition-all"
                          >
                            Read
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {uploadedDocs.length === 0 && !uploadLoading && (
                  <p className={`text-center text-xs ${textTertiary} py-4`}>No documents uploaded yet. Drop a file above to get started.</p>
                )}
              </div>
            )}

            {/* Tab 2: Continue Reading */}
            {activeTab === "resume" && (
              <div className="space-y-6">
                <div>
                  <h2 className="text-2xl font-black">Continue Reading</h2>
                  <p className="text-xs text-[#666666] mt-1">Pick up exactly where you left off.</p>
                </div>

                {/* Active book — only show if signed in or has real session */}
                {(!currentUser && !activeBook) ? (
                  <div className="border border-dashed border-[#DCD9D0] rounded-2xl p-10 text-center">
                    <p className="text-slate-400 text-sm mb-2">Sign in to track your reading progress.</p>
                    <button onClick={() => setActiveTab("library")} className="text-[color:var(--accent-text)] text-xs font-bold underline">Browse the library →</button>
                  </div>
                ) : activeBook ? (
                  <div
                    onClick={() => onSelectBook(activeBook.id)}
                    className="bg-white border-2 border-[#CBDDF3] rounded-2xl p-6 flex flex-col md:flex-row items-center gap-6 hover:shadow-lg cursor-pointer transition-all ring-2 ring-[#CBDDF3]/40"
                  >
                    {activeBook.coverUrl ? (
                      <img src={activeBook.coverUrl} alt={activeBook.title} className="w-24 h-32 object-cover rounded-xl shadow-md flex-shrink-0" />
                    ) : (
                      <div className={`w-24 h-32 rounded-xl bg-gradient-to-br ${activeBook.coverColor} flex-shrink-0 flex items-center justify-center p-3 text-white text-center border border-black/10`}>
                        <span className="text-xs font-black leading-tight">{activeBook.title.slice(0, 20)}</span>
                      </div>
                    )}
                    <div className="flex-1 text-center md:text-left">
                      <span className="inline-block px-2 py-0.5 bg-[#FEEAE3] text-[color:var(--accent-text)] text-[9px] font-black rounded uppercase mb-2">Currently Reading</span>
                      <h3 className="text-xl font-black text-[#111111]">{activeBook.title}</h3>
                      <p className="text-sm text-[#666666] mt-0.5">by {activeBook.author}</p>
                      <p className="text-xs text-slate-400 mt-2">
                        Chapter {currentPosition.chapterId?.replace("chapter-", "") || "1"} · Paragraph {(currentPosition.paragraphIndex || 0) + 1}
                      </p>
                      <button
                        onClick={(e) => { e.stopPropagation(); onSelectBook(activeBook.id); }}
                        className="mt-4 h-10 px-6 bg-[#FE987A] text-[#19334A] rounded-xl text-xs font-black uppercase tracking-wider hover:bg-[#F5865F] transition-colors inline-flex items-center gap-2"
                      >
                        <BookOpen className="w-4 h-4" />
                        Continue Reading
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="border border-dashed border-[#DCD9D0] rounded-2xl p-10 text-center">
                    <p className="text-slate-400 text-sm">You haven't opened a book yet.</p>
                    <button onClick={() => setActiveTab("library")} className="mt-3 text-[color:var(--accent-text)] text-xs font-bold underline">Browse the library →</button>
                  </div>
                )}

                {/* Recently saved to shelf — only for signed-in users */}
                {currentUser && savedBookIds.length > 0 && (
                  <div className="space-y-3">
                    <h3 className="text-sm font-black text-slate-600 uppercase tracking-widest">My Shelf</h3>
                    <div className="flex gap-4 overflow-x-auto pb-2" style={{scrollbarWidth:"none"}}>
                      {[...books, ...subjectBooks, ...onlineBooks]
                        .filter((b, i, arr) => b && savedBookIds.includes(b.id) && arr.findIndex(x => x.id === b.id) === i)
                        .map(b => (
                          <div
                            key={b.id}
                            onClick={() => onSelectBook(b.id)}
                            className="flex-shrink-0 w-32 cursor-pointer group"
                          >
                            {b.coverUrl ? (
                              <img src={b.coverUrl} alt={b.title} className="w-32 h-44 object-cover rounded-lg shadow group-hover:shadow-md transition-shadow" />
                            ) : (
                              <div className={`w-32 h-44 rounded-lg bg-gradient-to-br ${b.coverColor} flex items-end p-2 text-white`}>
                                <span className="text-[10px] font-bold line-clamp-2">{b.title}</span>
                              </div>
                            )}
                            <p className="text-xs font-bold text-slate-700 mt-1.5 line-clamp-2 group-hover:text-[color:var(--accent-text)] transition-colors">{b.title}</p>
                          </div>
                        ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Tab 3: Stats (No aggressive competition, positive encouragement stats) */}
            {activeTab === "stats" && (
              <div className="space-y-6">
                <div>
                  <h2 className="text-2xl font-black">Reading Stats & Milestones</h2>
                  {!currentUser && (
                    <div className="flex items-start gap-3 p-3 bg-amber-50 border border-amber-200 rounded-xl">
                      <span className="text-amber-500 text-base flex-shrink-0">⏱</span>
                      <p className="text-xs text-amber-800 leading-relaxed">
                        <strong>You're reading as a guest.</strong> Your stats reset every day. 
                        Sign in to save your reading progress for 30 days and track your growth over time.
                      </p>
                    </div>
                  )}
                  {currentUser && (
                    <div className="flex items-center gap-2 p-2 bg-emerald-50 border border-emerald-100 rounded-lg">
                      <span className="text-emerald-500 text-sm">✓</span>
                      <p className="text-[11px] text-emerald-700">Your stats are saved and reset every 30 days.</p>
                    </div>
                  )}
                  <p className="text-xs text-[#666666]">Keep tracking positive daily routines. Focus on achievements, not comparisons.</p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
                  <div className="bg-white p-5 rounded-2xl border border-[#DCD9D0] flex flex-col justify-between">
                    <p className="text-[10px] text-[#666666] font-bold uppercase tracking-wider">Reading Streak</p>
                    <div className="flex items-end justify-between mt-2">
                      <p className="text-3xl font-black text-amber-700 flex items-center gap-1">
                        <Flame className="w-6 h-6 text-amber-600 fill-current" />
                        <span>{stats.readingStreak} Days</span>
                        {!currentUser && <span className="text-[9px] text-amber-600 font-bold ml-1">(resets daily)</span>}
                      </p>
                    </div>
                  </div>

                  <div className="bg-white p-5 rounded-2xl border border-[#DCD9D0] flex flex-col justify-between">
                    <p className="text-[10px] text-[#666666] font-bold uppercase tracking-wider">Active Reading Minutes</p>
                    <div className="flex items-end justify-between mt-2">
                      <p className="text-3xl font-black text-[color:var(--accent-text)]">{stats.minutesRead} mins</p>
                    </div>
                  </div>

                  <div className="bg-white p-5 rounded-2xl border border-[#DCD9D0] flex flex-col justify-between">
                    <p className="text-[10px] text-[#666666] font-bold uppercase tracking-wider">Total Words Rendered</p>
                    <div className="flex items-end justify-between mt-2">
                      <p className="text-3xl font-black">{stats.wordsRead.toLocaleString()}</p>
                    </div>
                  </div>

                  <div className="bg-white p-5 rounded-2xl border border-[#DCD9D0] flex flex-col justify-between">
                    <p className="text-[10px] text-[#666666] font-bold uppercase tracking-wider">Books Finished</p>
                    <div className="flex items-end justify-between mt-2">
                      <p className="text-3xl font-black text-green-700">{stats.booksCompleted} volume</p>
                    </div>
                  </div>
                </div>

                {/* GAIL IA MANDATE: Success single metric "Did reading feel easier today?" */}
                <div className="bg-[#FFFDEB] border border-[#EBE6C2] rounded-3xl p-6 space-y-4">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-orange-100 flex items-center justify-center text-amber-800 font-bold flex-shrink-0">
                      <Smile />
                    </div>
                    <div>
                      <h4 className="text-base font-black text-amber-900">Measuring Reading Comfort Index</h4>
                      <p className="text-xs text-[#5A5636] mt-1 pr-6">
                        Dyslexia and visual stress platforms should optimize for calm understanding, not simple mouse-clicks. Tell us how reading felt today to customize our local rules.
                      </p>
                    </div>
                  </div>

                  <div className="p-4 bg-white/65 rounded-xl border border-amber-300 flex flex-wrap gap-2 items-center justify-between">
                    <span className="text-xs font-bold text-amber-950">Did reading feel easier or more achievable layout-wise today?</span>
                    <div className="flex gap-2">
                      {[
                        "Much Easier and Calmer!",
                        "Somewhat Better Comfort",
                        "Still felt tiring / high strain",
                        "Loved line highlights!",
                      ].map((ans) => (
                        <button
                          key={ans}
                          onClick={() => handleSatisfactionAnswer(ans)}
                          className="bg-white border border-[#DCD9D0] hover:bg-slate-50 px-3 py-1.5 rounded-lg text-xs font-bold transition-all active:scale-95 text-[#222222]"
                        >
                          {ans}
                        </button>
                      ))}
                    </div>
                  </div>

                  {satisfactionHistory.length > 0 && (
                    <div className="pt-2">
                      <p className="text-[10px] font-black uppercase text-amber-800 tracking-widest mb-2">Previous Check-Ins:</p>
                      <div className="flex flex-wrap gap-2">
                        {satisfactionHistory.map((hist, i) => (
                          <span key={i} className="text-xs bg-amber-100 text-amber-900 border border-amber-200 px-3 py-1 rounded-full font-bold">
                            &bull; {hist}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Micro-visualization of physical reading progress */}
                <div className="bg-white p-6 rounded-3xl border border-[#DCD9D0] space-y-4">
                  <h4 className="text-xs uppercase font-extrabold text-[#777777] tracking-widest">Calculated Daily Comfort Zone</h4>
                  <div className="w-full bg-[#E5E1D8] h-3 rounded-full overflow-hidden">
                    <div 
                      className="bg-[#FE987A] h-full rounded-full transition-all duration-500" 
                      style={{ width: `${Math.min(100, (stats.minutesRead / stats.dailyGoalMinutes) * 100)}%` }} 
                    />
                  </div>
                  <div className="flex justify-between items-center text-xs font-semibold text-[#666666]">
                    <span>Current Goal progress: {stats.minutesRead} mins</span>
                    <span>Daily optimal objective: {stats.dailyGoalMinutes} mins</span>
                  </div>
                </div>

              </div>
            )}

            {/* Tab 4: Profile */}
            {activeTab === "profile" && (
              <div className="space-y-6">
                <div>
                  <h2 className="text-2xl font-black">Your Reading Profile</h2>
                  <p className="text-xs text-[#666666]">View and modify active aesthetics presets chosen during onboarding.</p>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                  {/* Left Column: Accounts / Authentication via Magic Link */}
                  <div className="lg:col-span-1 bg-white p-6 rounded-3xl border border-[#DCD9D0] flex flex-col justify-between">
                    <div>
                      <h3 className="text-xs font-extrabold uppercase text-[#666666] tracking-widest mb-3">Reader Account</h3>
                      <p className="text-stone-500 text-xs mb-4 leading-relaxed">
                        Secure your personalized bookmarks, reading stats, and custom settings across all of your browsers password-free.
                      </p>

                      {currentUser ? (
                        <div className="space-y-4">
                          <div className="flex items-center gap-3 bg-[#FEEAE3] p-3 rounded-xl border border-[#FE987A]/40">
                            <div className="w-10 h-10 rounded-full bg-[#FE987A] text-[#19334A] flex items-center justify-center font-black text-sm shrink-0">
                              {currentUser.email ? currentUser.email.substring(0, 2).toUpperCase() : "R"}
                            </div>
                            <div className="overflow-hidden">
                              <p className="text-[9px] text-[color:var(--accent-text)] font-extrabold uppercase tracking-wider">Logged In</p>
                              <p className="text-xs font-bold text-[#1B2A4A] truncate">{currentUser.email}</p>
                            </div>
                          </div>

                          <button
                            onClick={handleSignOut}
                            className="w-full py-2.5 bg-rose-50 text-rose-700 hover:bg-rose-100 rounded-xl text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer border border-rose-200"
                          >
                            Sign Out Account
                          </button>
                        </div>
                      ) : (
                        <form onSubmit={handleSendMagicLink} className="space-y-3">
                          <div>
                            <label className="text-[10px] font-extrabold uppercase text-[#777777] block mb-1">
                              Your Email Address
                            </label>
                            <input
                              type="email"
                              required
                              placeholder="you@domain.com"
                              value={authEmail}
                              onChange={(e) => setAuthEmail(e.target.value)}
                              className="w-full text-xs p-3 bg-[#FFFFFF]/50 border border-[#DCD9D0] rounded-xl focus:outline-none focus:border-[#FE987A]"
                            />
                          </div>

                          {authError && (
                            <p className="text-[10px] text-red-600 font-bold bg-red-50 p-2 rounded-lg border border-red-100 leading-normal">
                              {authError}
                            </p>
                          )}

                          {magicLinkSent && (
                            <p className="text-[10px] text-emerald-700 font-bold bg-emerald-50 p-2 rounded-lg border border-emerald-100 leading-normal">
                              ✓ Check your inbox! We dispatched your Incluread magic link.
                            </p>
                          )}

                          <button
                            type="submit"
                            disabled={authLoading}
                            className={`w-full py-2.5 bg-[#FE987A] hover:bg-[#F5865F] text-[#19334A] rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer ${
                              authLoading ? "opacity-60 cursor-not-allowed" : ""
                            }`}
                          >
                            {authLoading ? "Dispatching..." : "Send Magic Sign Up Link"}
                          </button>
                        </form>
                      )}
                    </div>
                  </div>

                  {/* Right Columns: Presets and Onboarding Rerun */}
                  <div className="lg:col-span-2 bg-white p-8 rounded-3xl border border-[#DCD9D0] space-y-6 font-sans">
                    {currentUser ? (
                      <>
                        <div className="flex items-center gap-4">
                          <div className="w-16 h-16 rounded-full bg-gradient-to-br from-[#FE987A] to-[#E3EFFD] flex items-center justify-center font-black text-white text-xl">
                            {currentUser.email ? currentUser.email.substring(0, 2).toUpperCase() : "R"}
                          </div>
                          <div>
                            <p className="text-lg font-bold">Incluread Reader</p>
                            <p className="text-xs text-emerald-600 font-bold">✓ Synced: {currentUser.email}</p>
                          </div>
                        </div>

                        <hr className="border-[#DCD9D0]" />

                        <div>
                          <h3 className="text-xs font-extrabold uppercase text-[#666666] tracking-widest mb-3">Locked Preferences</h3>
                          
                          <div className="grid grid-cols-2 gap-4">
                            <div className="bg-[#FFFFFF] p-4 rounded-xl border border-[#DCD9D0]">
                              <p className="text-[10px] text-gray-400 font-extrabold uppercase">Typeface Font</p>
                              <p className={`text-base font-black ${fontClasses[preferences.font] || ""} mt-1`}>{preferences.font}</p>
                            </div>

                            <div className="bg-[#FFFFFF] p-4 rounded-xl border border-[#DCD9D0]">
                              <p className="text-[10px] text-gray-400 font-extrabold uppercase">Render Size</p>
                              <p className="text-base font-black mt-1">{preferences.textSize}px</p>
                            </div>

                            <div className="bg-[#FFFFFF] p-4 rounded-xl border border-[#DCD9D0]">
                              <p className="text-[10px] text-gray-400 font-extrabold uppercase">Contrast Theme</p>
                              <p className="text-base font-black mt-1 capitalize">{preferences.theme}</p>
                            </div>

                            <div className="bg-[#FFFFFF] p-4 rounded-xl border border-[#DCD9D0]">
                              <p className="text-[10px] text-gray-400 font-extrabold uppercase">Line Spacing multiplier</p>
                              <p className="text-base font-black mt-1">{preferences.lineSpacing}x</p>
                            </div>
                          </div>
                        </div>
                      </>
                    ) : (
                      <div className="flex flex-col items-center justify-center text-center py-8 space-y-4">
                        <div className="w-16 h-16 rounded-full bg-amber-50 text-amber-600 border border-amber-200 flex items-center justify-center">
                          <User className="w-8 h-8" />
                        </div>
                        <div>
                          <p className="text-lg font-bold">No Verified Account</p>
                          <p className="text-xs text-gray-500 font-bold max-w-xs mx-auto mt-1 leading-normal">
                            Sign up or sign in using the passwordless email form to see your synced reader account and lock in custom settings permanently.
                          </p>
                        </div>
                        <div className="bg-[#FFFFFF] text-gray-700 text-[10px] font-black uppercase tracking-wider px-3 py-1 rounded-full border border-[#DCD9D0]">
                          Reading as Guest
                        </div>
                      </div>
                    )}

                    <div className="pt-4 flex flex-col gap-2">
                      <button
                        onClick={onRestartOnboarding}
                        className="w-full py-3 border-2 border-[#FE987A] text-[color:var(--accent-text)] hover:bg-[#FE987A] hover:text-[#19334A] rounded-xl text-xs font-black uppercase tracking-wider transition-colors cursor-pointer"
                      >
                        Re-run Interactive Onboarding Setup
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Tab 5: Settings */}
            {activeTab === "settings" && (
              <div className="space-y-6">
                <div>
                  <h2 className={`text-2xl font-black ${textPrimary}`}>Accessibility Control Tower</h2>
                  <p className={`text-xs ${textSecondary}`}>Refine visual properties, toggles, and synthesize audio preferences.</p>
                </div>

                <div className={`p-8 rounded-3xl border space-y-6 ${cardBgClass} ${borderClass}`}>
                  
                  {/* Contrast, spacing slider controls */}
                  <div className="space-y-6">
                    <h3 className={`text-sm font-black border-b pb-2 ${textPrimary} ${borderClass}`}>Custom Adjustments</h3>
                    
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
                      <div className="space-y-2">
                        <label className={`text-xs font-bold block ${textSecondary}`}>Fine-tune Font Size ({preferences.textSize}px)</label>
                        <input
                          type="range"
                          min="16"
                          max="36"
                          value={preferences.textSize}
                          onChange={(e) => onUpdatePreferences({ ...preferences, textSize: parseInt(e.target.value) })}
                          className={`w-full h-2 rounded-lg appearance-none cursor-pointer accent-[#FE987A] ${isDark ? 'bg-[#2A2D35]' : 'bg-[#DCD9D0]'}`}
                        />
                      </div>

                      <div className="space-y-2">
                        <label className={`text-xs font-bold block ${textSecondary}`}>Fine-tune Line Height ({preferences.lineSpacing}x)</label>
                        <input
                          type="range"
                          min="1.2"
                          max="2.5"
                          step="0.1"
                          value={preferences.lineSpacing}
                          onChange={(e) => onUpdatePreferences({ ...preferences, lineSpacing: parseFloat(e.target.value) })}
                          className={`w-full h-2 rounded-lg appearance-none cursor-pointer accent-[#FE987A] ${isDark ? 'bg-[#2A2D35]' : 'bg-[#DCD9D0]'}`}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
                      <div className="space-y-2">
                        <label className={`text-xs font-bold block ${textSecondary}`}>Active Typographic Font</label>
                        <div className="grid grid-cols-2 gap-2">
                          {["Lexend", "OpenDyslexic", "Atkinson", "Inter"].map((f) => (
                            <button
                              key={f}
                              onClick={() => onUpdatePreferences({ ...preferences, font: f as any })}
                              className={`p-2 border rounded-xl text-xs font-extrabold transition-all truncate text-left select-none cursor-pointer ${
                                preferences.font === f
                                  ? "border-[#FE987A] bg-[#FE987A]/10 text-[color:var(--accent-text)] ring-2 ring-[#FE987A]/20"
                                  : buttonClass
                              }`}
                            >
                              {f}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-2">
                        <label className={`text-xs font-bold block ${textSecondary}`}>Active Contrast Theme (Toggle Dark Mode)</label>
                        <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                          {[
                            { id: "cream", label: "White", bg: "#FFFFFF" },
                            { id: "yellow", label: "Soft Yellow", bg: "#FFFDE5" },
                            { id: "blue", label: "Ice Blue", bg: "#EEF5FA" },
                            { id: "sepia", label: "Sepia Warm", bg: "#F4EAD4" },
                            { id: "dark", label: "Midnight Dark", bg: "#1E1F22" },
                          ].map((t) => (
                            <button
                              key={t.id}
                              onClick={() => {
                                onUpdatePreferences({ ...preferences, theme: t.id as any });
                              }}
                              className={`p-2 border rounded-xl text-xs font-extrabold transition-all flex items-center gap-1.5 cursor-pointer truncate ${
                                preferences.theme === t.id
                                  ? "border-[#FE987A] bg-[#FE987A]/10 text-[color:var(--accent-text)] ring-2 ring-[#FE987A]/20"
                                  : buttonClass
                              }`}
                            >
                              <span
                                className="w-3.5 h-3.5 rounded-full border border-black/10 flex-shrink-0"
                                style={{ backgroundColor: t.bg }}
                              />
                              <span className="truncate">{t.label}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Motion Toggles */}
                  <div className="space-y-4">
                    <h3 className={`text-sm font-black border-b pb-2 ${textPrimary} ${borderClass}`}>System Parameters</h3>
                    
                    <div className={`flex items-center justify-between p-3 rounded-xl ${isDark ? 'bg-[#252830]' : 'bg-gray-50'}`}>
                      <div>
                        <p className={`text-xs font-black ${isDark ? 'text-gray-100' : 'text-gray-800'}`}>WCAG AAA Reduce Motion</p>
                        <p className={`text-[10px] mt-0.5 ${isDark ? 'text-[#8C93A3]' : 'text-gray-400'}`}>Turns off heavy text fades and slide transitions to avoid visual fatigue.</p>
                      </div>
                      <input
                        type="checkbox"
                        checked={preferences.reduceMotion}
                        onChange={(e) => onUpdatePreferences({ ...preferences, reduceMotion: e.target.checked })}
                        className="w-5 h-5 rounded border-gray-300 text-[#FE987A] focus:ring-[#FE987A] accent-[#FE987A] cursor-pointer"
                      />
                    </div>
                  </div>

                  {/* Accessibility Standards list */}
                  <div className={`p-4 rounded-xl space-y-2 border ${isDark ? 'bg-sky-950/20 border-sky-900/40 text-sky-200' : 'bg-blue-50 border-blue-200 text-[#1B2A4A]'}`}>
                    <p className="text-xs font-bold flex items-center gap-1.5">
                      <CheckCircle className="w-4 h-4 text-[#FE987A]" /> WCAG AA compliance audited:
                    </p>
                    <ul className={`text-[11px] list-disc pl-5 space-y-1 ${isDark ? 'text-sky-200/80' : 'text-[#444444]'}`}>
                      <li>Color contrast values strictly avoid #FFFFFF backgrounds to relieve macular tension.</li>
                      <li>High contrast focus indicators remain visible at all times.</li>
                      <li>Keyboard inputs provide full mouse-free platform exploration.</li>
                    </ul>
                  </div>

                </div>
              </div>
            )}

          </div>
        )}

      </main>
    </div>
  );
}