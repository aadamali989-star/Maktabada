import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Download,
  Lock,
  Minus,
  Plus,
  FileText,
  BookOpen,
  ExternalLink,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  MessageSquare,
  HardDriveDownload,
  Check,
  WifiOff,
  Clock,
  Eye,
  Loader2,
  Share2,
  SlidersHorizontal,
  Bookmark,
  List,
  Maximize2,
  Minimize2,
  Trash2,
  Columns2,
} from 'lucide-react';
import type { Book, ReaderTheme, ReadingProgress } from '../types';
import {
  extractErrorMessage,
  formatBookViewCount,
  getCachedBookFileUrl,
  resolveBookFileUrl,
  triggerBookDownload,
} from '../services/libraryService';
import { getShareResultToast, shareBook } from '../services/shareBook';
import {
  addOrToggleBookBookmark,
  getOfflineBookBlobUrl,
  getSyncOfflineBookBlobUrl,
  readBookBookmarks,
  removeBookBookmark,
  type BookBookmark,
} from '../services/offlineStorage';
import {
  isChapterHeadingParagraph,
  parseBookChapters,
  splitBookParagraphs,
} from '../utils/bookChapters';
import { StarRating } from './StarRating';
import { BookComments } from './BookComments';
import { PdfCanvasViewer } from './PdfCanvasViewer';

interface ReaderModalProps {
  book: Book | null;
  initialTab?: 'read' | 'comments';
  darkMode?: boolean;
  onDarkModeChange?: (enabled: boolean) => void;
  isFirestoreBacked: boolean;
  isOfflineSaved?: boolean;
  offlineBusy?: boolean;
  isOnline?: boolean;
  currentUserId: string | null;
  currentUserName: string;
  isAdmin: boolean;
  userRating?: number;
  ratingBusy?: boolean;
  progress?: ReadingProgress;
  onRate?: (bookId: string, rating: number) => void;
  onToggleOffline?: (book: Book) => void;
  onSaveProgress?: (
    bookId: string,
    next: { percentage: number; currentPage: number; totalPages: number }
  ) => void;
  onReadingTick?: (bookId: string) => void;
  onRequireAuth: () => void;
  onNotify?: (msg: string) => void;
  onClose: () => void;
}

const THEME_STYLES: Record<
  ReaderTheme,
  {
    wrapper: string;
    bar: string;
    text: string;
    muted: string;
    border: string;
    button: string;
    panel: string;
  }
> = {
  light: {
    wrapper: 'bg-[#FFFFFF] text-[#1C1917]',
    bar: 'bg-[#F8F6F1] border-[#E5E0D5]',
    text: 'text-[#1C1917]',
    muted: 'text-[#57534E]',
    border: 'border-[#E5E0D5]',
    button: 'bg-[#EFECE5] text-[#1C1917] hover:bg-[#E5E0D5]',
    panel: 'bg-white border-[#E5E0D5] text-[#1C1917]',
  },
  sepia: {
    wrapper: 'bg-[#F5ECD9] text-[#3B2F23]',
    bar: 'bg-[#EDE1C8] border-[#D9C8A9]',
    text: 'text-[#3B2F23]',
    muted: 'text-[#6E5B45]',
    border: 'border-[#D9C8A9]',
    button: 'bg-[#E2D3B4] text-[#3B2F23] hover:bg-[#D5C39E]',
    panel: 'bg-[#F5ECD9] border-[#D9C8A9] text-[#3B2F23]',
  },
  dark: {
    wrapper: 'bg-[#161514] text-[#E7E5E4]',
    bar: 'bg-[#1F1E1C] border-[#2E2C29]',
    text: 'text-[#E7E5E4]',
    muted: 'text-[#A8A29E]',
    border: 'border-[#2E2C29]',
    button: 'bg-[#292724] text-[#E7E5E4] hover:bg-[#36332F]',
    panel: 'bg-[#1F1E1C] border-[#2E2C29] text-[#E7E5E4]',
  },
};

export function ReaderModal({
  book,
  initialTab = 'read',
  darkMode = false,
  onDarkModeChange,
  isFirestoreBacked,
  isOfflineSaved = false,
  offlineBusy = false,
  isOnline = true,
  currentUserId,
  currentUserName,
  isAdmin,
  userRating = 0,
  ratingBusy = false,
  progress,
  onRate,
  onToggleOffline,
  onSaveProgress,
  onReadingTick,
  onRequireAuth,
  onNotify,
  onClose,
}: ReaderModalProps) {
  const [theme, setTheme] = useState<ReaderTheme>(() => (darkMode ? 'dark' : 'light'));
  const [fontSize, setFontSize] = useState<number>(19);
  const [readingWidth, setReadingWidth] = useState<'normal' | 'wide'>('normal');
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [chaptersOpen, setChaptersOpen] = useState<boolean>(false);
  const [bookmarksOpen, setBookmarksOpen] = useState<boolean>(false);
  const [justShared, setJustShared] = useState<boolean>(false);
  const [activeChapterIdx, setActiveChapterIdx] = useState<number>(0);

  const modalRootRef = useRef<HTMLDivElement | null>(null);
  const chaptersPopoverRef = useRef<HTMLDivElement | null>(null);
  const bookmarksPopoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setTheme((prev) => (darkMode ? 'dark' : prev === 'dark' ? 'light' : prev));
  }, [darkMode]);

  const handleSelectTheme = (mode: ReaderTheme) => {
    setTheme(mode);
    onDarkModeChange?.(mode === 'dark');
  };

  const [viewMode, setViewMode] = useState<'text' | 'file' | 'comments'>(() => {
    if (initialTab === 'comments') return 'comments';
    if (
      !isOnline &&
      !isOfflineSaved &&
      book?.contentText?.trim() &&
      !book?.fileUrl?.startsWith('data:') &&
      !book?.fileUrl?.startsWith('blob:')
    ) {
      return 'text';
    }
    const isPdf = Boolean(
      book?.fileUrl &&
        (book.fileType === 'pdf' ||
          /\.pdf(\?|$)/i.test(book.fileUrl) ||
          /\.pdf$/i.test(book.fileName || '') ||
          book.fileUrl.startsWith('data:application/pdf'))
    );
    return book?.fileUrl && (isPdf || !book.contentText) ? 'file' : 'text';
  });

  const hasFile = Boolean(book?.fileUrl);
  const hasText = Boolean(book?.contentText && book.contentText.trim().length > 0);
  const effectiveView: 'text' | 'file' | 'comments' =
    viewMode === 'comments'
      ? 'comments'
      : viewMode === 'file' && hasFile
      ? 'file'
      : hasText
      ? 'text'
      : hasFile
      ? 'file'
      : 'text';

  const paragraphs = useMemo(() => splitBookParagraphs(book?.contentText), [book?.contentText]);
  const chapters = useMemo(
    () =>
      book
        ? parseBookChapters(book)
        : [
            {
              index: 0,
              title: 'Cutubka 1',
              startParagraphIndex: 0,
              endParagraphIndex: 0,
              percentage: 0,
            },
          ],
    [book]
  );

  const estimatedTextPages = Math.max(1, Math.ceil((book?.contentText?.length || 0) / 1200));
  const initialTotalPages =
    progress?.totalPages && progress.totalPages >= 1
      ? progress.totalPages
      : effectiveView === 'file'
      ? 10
      : estimatedTextPages;

  const [totalPages, setTotalPages] = useState<number>(initialTotalPages);
  const [currentPage, setCurrentPage] = useState<number>(
    progress?.currentPage ? Math.min(initialTotalPages, Math.max(1, progress.currentPage)) : 1
  );
  const [percentage, setPercentage] = useState<number>(progress?.percentage ?? 0);
  const [resumedBanner, setResumedBanner] = useState<boolean>(
    Boolean(progress && (progress.percentage > 0 || progress.currentPage > 1))
  );

  const [bookmarks, setBookmarks] = useState<BookBookmark[]>(() =>
    book ? readBookBookmarks(currentUserId ?? undefined, book.id) : []
  );

  useEffect(() => {
    if (book) {
      setBookmarks(readBookBookmarks(currentUserId ?? undefined, book.id));
    } else {
      setBookmarks([]);
    }
  }, [book, currentUserId]);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const debounceRef = useRef<number | null>(null);
  const restoredScrollRef = useRef<boolean>(false);
  const userInteractedRef = useRef<boolean>(false);
  const prevViewRef = useRef<'text' | 'file' | 'comments'>(effectiveView);
  const latestProgressRef = useRef({ percentage, currentPage, totalPages });
  latestProgressRef.current = { percentage, currentPage, totalPages };

  const [sessionSeconds, setSessionSeconds] = useState<number>(0);
  const [isPageVisible, setIsPageVisible] = useState<boolean>(() =>
    typeof document === 'undefined' ? true : document.visibilityState !== 'hidden'
  );
  const onReadingTickRef = useRef(onReadingTick);
  onReadingTickRef.current = onReadingTick;

  const [resolvedFileUrl, setResolvedFileUrl] = useState<string>(() =>
    book ? getSyncOfflineBookBlobUrl(book.id) || getCachedBookFileUrl(book) || '' : ''
  );
  const [resolvingFile, setResolvingFile] = useState<boolean>(false);
  const [fileResolveError, setFileResolveError] = useState<string>('');
  const [fileRetryTick, setFileRetryTick] = useState<number>(0);

  useEffect(() => {
    const onFsChange = () => {
      if (typeof document !== 'undefined') {
        setIsFullscreen(Boolean(document.fullscreenElement));
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (
        chaptersOpen &&
        chaptersPopoverRef.current &&
        !chaptersPopoverRef.current.contains(e.target as Node)
      ) {
        setChaptersOpen(false);
      }
      if (
        bookmarksOpen &&
        bookmarksPopoverRef.current &&
        !bookmarksPopoverRef.current.contains(e.target as Node)
      ) {
        setBookmarksOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [chaptersOpen, bookmarksOpen]);

  useEffect(() => {
    if (!book?.fileUrl) {
      setResolvedFileUrl('');
      setResolvingFile(false);
      setFileResolveError('');
      return;
    }

    let cancelled = false;
    const syncOffline = getSyncOfflineBookBlobUrl(book.id);
    if (syncOffline) {
      setResolvedFileUrl(syncOffline);
      setResolvingFile(false);
      setFileResolveError('');
      return;
    }

    const resolve = async () => {
      if (isOfflineSaved || !isOnline) {
        const idbUrl = await getOfflineBookBlobUrl(book.id);
        if (cancelled) return;
        if (idbUrl) {
          setResolvedFileUrl(idbUrl);
          setResolvingFile(false);
          setFileResolveError('');
          return;
        }
      }

      const syncCached = getCachedBookFileUrl(book);
      if (syncCached) {
        setResolvedFileUrl(syncCached);
        setResolvingFile(false);
        setFileResolveError('');
        return;
      }

      setResolvingFile(true);
      setFileResolveError('');
      setResolvedFileUrl('');

      try {
        const url = await resolveBookFileUrl(book, isAdmin);
        if (cancelled) return;
        setResolvedFileUrl(url);
        setResolvingFile(false);
      } catch (err) {
        if (cancelled) return;
        setFileResolveError(
          !isOnline
            ? 'Buuggan weli laguma kaydin kaydka Offline. Fadlan guji "Kaydi Offline" marka aad internet haysato.'
            : extractErrorMessage(err, 'Faylka buugga lama furi karin.')
        );
        setResolvingFile(false);
      }
    };

    void resolve();

    return () => {
      cancelled = true;
    };
  }, [book, isAdmin, isOfflineSaved, isOnline, fileRetryTick]);

  useEffect(() => {
    setSessionSeconds(0);
  }, [book?.id]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      setIsPageVisible(document.visibilityState !== 'hidden');
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, []);

  useEffect(() => {
    if (!book || effectiveView === 'comments' || !isPageVisible) return;
    const bookId = book.id;
    const intervalId = window.setInterval(() => {
      setSessionSeconds((prev) => prev + 1);
      onReadingTickRef.current?.(bookId);
    }, 1000);
    return () => window.clearInterval(intervalId);
  }, [book, effectiveView, isPageVisible]);

  const sessionMinutes = Math.floor(sessionSeconds / 60);

  const persistNow = useCallback(
    (next: { percentage: number; currentPage: number; totalPages: number }) => {
      if (!book || !onSaveProgress) return;
      onSaveProgress(book.id, next);
    },
    [book, onSaveProgress]
  );

  const schedulePersist = useCallback(
    (next: { percentage: number; currentPage: number; totalPages: number }) => {
      if (!book || !onSaveProgress) return;
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
      }
      debounceRef.current = window.setTimeout(() => {
        onSaveProgress(book.id, next);
      }, 1000);
    },
    [book, onSaveProgress]
  );

  useEffect(() => {
    if (!progress || userInteractedRef.current) return;
    const targetTotal =
      effectiveView === 'text'
        ? estimatedTextPages
        : progress.totalPages >= 1
        ? progress.totalPages
        : 10;
    const pct = Math.min(100, Math.max(0, progress.percentage ?? 0));
    const derivedPage =
      effectiveView === 'text'
        ? Math.max(1, Math.min(targetTotal, Math.round((pct / 100) * (targetTotal - 1)) + 1))
        : Math.max(1, Math.min(targetTotal, progress.currentPage || 1));

    setTotalPages(targetTotal);
    setCurrentPage(derivedPage);
    setPercentage(pct);
    setResumedBanner(pct > 0 || derivedPage > 1);
  }, [progress, effectiveView, estimatedTextPages]);

  useEffect(() => {
    if (prevViewRef.current === effectiveView) return;
    prevViewRef.current = effectiveView;

    if (effectiveView === 'text') {
      const nextTotal = estimatedTextPages;
      const nextPage = Math.max(
        1,
        Math.min(nextTotal, Math.round((percentage / 100) * (nextTotal - 1)) + 1)
      );
      setTotalPages(nextTotal);
      setCurrentPage(nextPage);
    } else if (effectiveView === 'file') {
      const nextTotal =
        progress?.totalPages && progress.totalPages >= 1 ? progress.totalPages : 10;
      const nextPage = Math.max(
        1,
        Math.min(nextTotal, Math.round((percentage / 100) * (nextTotal - 1)) + 1)
      );
      setTotalPages(nextTotal);
      setCurrentPage(nextPage);
    }
  }, [effectiveView, estimatedTextPages, percentage, progress?.totalPages]);

  useEffect(() => {
    if (!book || effectiveView !== 'text' || restoredScrollRef.current) return;
    const savedPct = progress?.percentage ?? 0;
    if (savedPct <= 0) return;
    restoredScrollRef.current = true;

    const raf = window.requestAnimationFrame(() => {
      const el = scrollContainerRef.current;
      if (!el) return;
      const maxScroll = el.scrollHeight - el.clientHeight;
      if (maxScroll > 0) {
        el.scrollTo({
          top: Math.round((savedPct / 100) * maxScroll),
          behavior: 'auto',
        });
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [book, effectiveView, progress?.percentage]);

  const handleClose = useCallback(() => {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
      persistNow(latestProgressRef.current);
    }
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }
    onClose();
  }, [onClose, persistNow]);

  useEffect(() => {
    if (!book) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (chaptersOpen) {
          setChaptersOpen(false);
          return;
        }
        if (bookmarksOpen) {
          setBookmarksOpen(false);
          return;
        }
        handleClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [book, chaptersOpen, bookmarksOpen, handleClose]);

  useEffect(() => {
    return () => {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
      }
    };
  }, []);

  const handleDetectedPdfTotalPages = useCallback((detectedTotal: number) => {
    const safeTotal = Math.max(1, Math.min(10000, Math.round(detectedTotal || 1)));
    setTotalPages(safeTotal);
    setCurrentPage((prevPage) => {
      const clampedPage = Math.max(1, Math.min(safeTotal, prevPage));
      const nextPct =
        safeTotal <= 1
          ? 100
          : Math.min(100, Math.max(0, Math.round(((clampedPage - 1) / (safeTotal - 1)) * 100)));
      setPercentage(nextPct);
      return clampedPage;
    });
  }, []);

  if (!book) return null;

  const styles = THEME_STYLES[theme];

  const updateChapterFromPercentage = (pct: number) => {
    if (chapters.length <= 1) {
      setActiveChapterIdx(0);
      return;
    }
    let matched = 0;
    for (let i = 0; i < chapters.length; i++) {
      if (pct >= chapters[i].percentage - 2) {
        matched = i;
      }
    }
    setActiveChapterIdx(matched);
  };

  const handleTextScroll = () => {
    if (effectiveView !== 'text') return;
    const el = scrollContainerRef.current;
    if (!el) return;
    userInteractedRef.current = true;
    const maxScroll = el.scrollHeight - el.clientHeight;
    const nextPct =
      maxScroll <= 0 ? 100 : Math.min(100, Math.max(0, Math.round((el.scrollTop / maxScroll) * 100)));
    const nextPage = Math.max(
      1,
      Math.min(totalPages, Math.round((nextPct / 100) * (totalPages - 1)) + 1)
    );

    updateChapterFromPercentage(nextPct);

    if (nextPct !== percentage || nextPage !== currentPage) {
      setPercentage(nextPct);
      setCurrentPage(nextPage);
      setResumedBanner(false);
      schedulePersist({ percentage: nextPct, currentPage: nextPage, totalPages });
    }
  };

  const jumpToChapter = (chapterIndex: number) => {
    const clampedIdx = Math.max(0, Math.min(chapters.length - 1, chapterIndex));
    const chapter = chapters[clampedIdx];
    setActiveChapterIdx(clampedIdx);
    setChaptersOpen(false);
    userInteractedRef.current = true;

    if (effectiveView === 'text') {
      const container = scrollContainerRef.current;
      const targetPara = container?.querySelector<HTMLElement>(
        `[data-reader-para="${chapter.startParagraphIndex}"]`
      );
      if (targetPara) {
        targetPara.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else if (container) {
        const maxScroll = container.scrollHeight - container.clientHeight;
        container.scrollTo({
          top: Math.round((chapter.percentage / 100) * Math.max(0, maxScroll)),
          behavior: 'smooth',
        });
      }
      const nextPage = Math.max(
        1,
        Math.min(totalPages, Math.round((chapter.percentage / 100) * (totalPages - 1)) + 1)
      );
      setPercentage(chapter.percentage);
      setCurrentPage(nextPage);
      persistNow({ percentage: chapter.percentage, currentPage: nextPage, totalPages });
    } else if (effectiveView === 'file') {
      const nextPage = Math.max(
        1,
        Math.min(totalPages, Math.round((chapter.percentage / 100) * (totalPages - 1)) + 1)
      );
      handleStepFilePage(nextPage);
    }
  };

  const handleStepFilePage = (nextPageRaw: number) => {
    userInteractedRef.current = true;
    const clampedPage = Math.max(1, Math.min(totalPages, nextPageRaw));
    const nextPct =
      totalPages <= 1
        ? 100
        : Math.min(100, Math.max(0, Math.round(((clampedPage - 1) / (totalPages - 1)) * 100)));
    setCurrentPage(clampedPage);
    setPercentage(nextPct);
    setResumedBanner(false);
    updateChapterFromPercentage(nextPct);
    persistNow({ percentage: nextPct, currentPage: clampedPage, totalPages });
  };

  const handleTotalPagesChange = (rawTotal: number) => {
    userInteractedRef.current = true;
    const safeTotal = Math.max(1, Math.min(10000, Math.round(rawTotal || 1)));
    const clampedPage = Math.min(safeTotal, currentPage);
    const nextPct =
      safeTotal <= 1
        ? 100
        : Math.min(100, Math.max(0, Math.round(((clampedPage - 1) / (safeTotal - 1)) * 100)));
    setTotalPages(safeTotal);
    setCurrentPage(clampedPage);
    setPercentage(nextPct);
    schedulePersist({ percentage: nextPct, currentPage: clampedPage, totalPages: safeTotal });
  };

  const handleResetProgress = () => {
    userInteractedRef.current = true;
    setCurrentPage(1);
    setPercentage(0);
    setActiveChapterIdx(0);
    setResumedBanner(false);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
    persistNow({ percentage: 0, currentPage: 1, totalPages });
  };

  const handleToggleFullscreen = async () => {
    if (typeof document === 'undefined') return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        setIsFullscreen(false);
        return;
      }
      const target = modalRootRef.current ?? document.documentElement;
      if (typeof target.requestFullscreen === 'function') {
        await target.requestFullscreen();
        setIsFullscreen(true);
        return;
      }
    } catch {
      // Fallback to CSS distraction-free fullscreen mode if iframe restricts native API
    }
    setIsFullscreen((prev) => !prev);
  };

  const isCurrentBookmarked = bookmarks.some(
    (b) => b.page === currentPage && b.chapterIndex === activeChapterIdx
  );

  const handleToggleBookmark = () => {
    const activeChapter = chapters[activeChapterIdx] || chapters[0];
    const result = addOrToggleBookBookmark(currentUserId ?? undefined, {
      bookId: book.id,
      title: book.title,
      chapterIndex: activeChapterIdx,
      chapterTitle: activeChapter?.title || `Bogga ${currentPage}`,
      page: currentPage,
      percentage,
    });
    setBookmarks(result.bookmarks);
    onNotify?.(
      result.added
        ? `Calaamadda bogga ${currentPage} waa la kaydiyay.`
        : `Calaamadda bogga ${currentPage} waa laga saaray.`
    );
  };

  const handleJumpToBookmark = (bm: BookBookmark) => {
    setBookmarksOpen(false);
    if (effectiveView === 'comments') {
      setViewMode(hasText ? 'text' : 'file');
    }
    userInteractedRef.current = true;
    setActiveChapterIdx(Math.max(0, Math.min(chapters.length - 1, bm.chapterIndex)));
    setCurrentPage(Math.max(1, Math.min(totalPages, bm.page)));
    setPercentage(bm.percentage);

    if (effectiveView === 'text' && scrollContainerRef.current) {
      const container = scrollContainerRef.current;
      const maxScroll = container.scrollHeight - container.clientHeight;
      container.scrollTo({
        top: Math.round((bm.percentage / 100) * Math.max(0, maxScroll)),
        behavior: 'smooth',
      });
    }
    persistNow({
      percentage: bm.percentage,
      currentPage: Math.max(1, Math.min(totalPages, bm.page)),
      totalPages,
    });
  };

  const handleDeleteBookmark = (bookmarkId: string) => {
    const updated = removeBookBookmark(currentUserId ?? undefined, book.id, bookmarkId);
    setBookmarks(updated);
  };

  const handleShareBook = async () => {
    const result = await shareBook(book);
    if (result === 'shared' || result === 'copied') {
      setJustShared(true);
      window.setTimeout(() => setJustShared(false), 2000);
    }
    const msg = getShareResultToast(result);
    if (msg) onNotify?.(msg);
  };

  const normalizedFileUrl = resolvedFileUrl;
  const iframeSrc = normalizedFileUrl
    ? book.allowDownload
      ? `${normalizedFileUrl}#page=${currentPage}`
      : `${normalizedFileUrl}#toolbar=0&navpanes=0&page=${currentPage}`
    : '';

  const isPdfFile = Boolean(
    normalizedFileUrl &&
      (book.fileType === 'pdf' ||
        /\.pdf(\?|$)/i.test(normalizedFileUrl) ||
        /\.pdf$/i.test(book.fileName || '') ||
        normalizedFileUrl.startsWith('data:application/pdf'))
  );

  const chapterStartParagraphSet = new Set(chapters.map((c) => c.startParagraphIndex));
  const currentChapter = chapters[activeChapterIdx] || chapters[0];
  const readingMaxWidthClass = readingWidth === 'wide' ? 'max-w-5xl' : 'max-w-3xl';

  return (
    <div
      ref={modalRootRef}
      className="fixed inset-0 z-50 bg-black/60 flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reader-book-title"
    >
      <div className={`flex-1 flex flex-col overflow-hidden ${styles.wrapper}`}>
        {/* Top Reader Bar */}
        <header
          className={`flex items-center justify-between gap-2 px-2.5 sm:px-5 py-1.5 sm:py-2 border-b shrink-0 ${styles.bar}`}
        >
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={handleClose}
              aria-label="Xir Akhriska"
              className={`inline-flex items-center gap-1 min-h-[40px] px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${styles.button}`}
            >
              <X className="w-4 h-4" />
              <span className="hidden sm:inline">Xir Akhriska</span>
              <span className="sm:hidden">Xir</span>
            </button>
            <div className="min-w-0 flex-1">
              <h2
                id="reader-book-title"
                className="font-serif text-sm sm:text-base font-semibold truncate"
              >
                {book.title}
              </h2>
              <p className={`text-[11px] sm:text-xs truncate font-mono tabular-nums ${styles.muted}`}>
                <span className="hidden sm:inline">{book.author} · </span>
                Bogga {currentPage}/{totalPages} · {percentage}%
                {effectiveView === 'text' && chapters.length > 1 && (
                  <span className="hidden md:inline">
                    {' '}
                    · {currentChapter?.title}
                  </span>
                )}
                <span className="hidden lg:inline"> · {sessionMinutes}m</span>
                {!isOnline && ' · Offline'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {/* Reading View & Comments Switcher */}
            <div className={`flex items-center p-0.5 rounded-lg border ${styles.border}`}>
              {hasText && (
                <button
                  type="button"
                  onClick={() => setViewMode('text')}
                  className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 text-[11px] sm:text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    effectiveView === 'text' ? 'bg-[#14532D] text-white' : styles.muted
                  }`}
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span className={hasFile ? 'hidden sm:inline' : ''}>Qoraal</span>
                </button>
              )}
              {hasFile && (
                <button
                  type="button"
                  onClick={() => setViewMode('file')}
                  className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 text-[11px] sm:text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    effectiveView === 'file' ? 'bg-[#14532D] text-white' : styles.muted
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>{book.fileType.toUpperCase()}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setViewMode('comments')}
                aria-label="Faallooyinka"
                className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 text-[11px] sm:text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  effectiveView === 'comments' ? 'bg-[#14532D] text-white' : styles.muted
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Faallooyin</span>
              </button>
            </div>

            {/* Chapter Selector Popover Button */}
            {effectiveView !== 'comments' && chapters.length > 0 && (
              <div ref={chaptersPopoverRef} className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setBookmarksOpen(false);
                    setChaptersOpen((prev) => !prev);
                  }}
                  aria-expanded={chaptersOpen}
                  aria-label="Cutubyada buugga"
                  title="Cutubyada (Chapters)"
                  className={`inline-flex items-center gap-1.5 min-h-[38px] px-2 sm:px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                    chaptersOpen ? 'bg-[#14532D] text-white border-[#14532D]' : `${styles.border} ${styles.button}`
                  }`}
                >
                  <List className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden md:inline">Cutubyada ({chapters.length})</span>
                </button>

                {chaptersOpen && (
                  <div
                    className={`absolute right-0 mt-2 w-72 max-h-80 overflow-y-auto rounded-xl border shadow-xl z-40 p-2 ${styles.panel}`}
                  >
                    <p className={`px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider ${styles.muted}`}>
                      Cutubyada ({chapters.length})
                    </p>
                    <div className="space-y-0.5">
                      {chapters.map((ch) => {
                        const isActive = ch.index === activeChapterIdx;
                        return (
                          <button
                            key={ch.index}
                            type="button"
                            onClick={() => jumpToChapter(ch.index)}
                            className={`w-full text-left px-2.5 py-2 rounded-lg text-xs flex items-center justify-between gap-2 transition-colors ${
                              isActive
                                ? 'bg-[#14532D] text-white font-semibold'
                                : 'hover:bg-black/5 dark:hover:bg-white/10'
                            }`}
                          >
                            <span className="truncate">{ch.title}</span>
                            <span className="font-mono tabular-nums text-[10px] opacity-75 shrink-0">
                              {ch.percentage}%
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Bookmark Toggle + Popover */}
            {effectiveView !== 'comments' && (
              <div ref={bookmarksPopoverRef} className="relative flex items-center">
                <button
                  type="button"
                  onClick={handleToggleBookmark}
                  aria-pressed={isCurrentBookmarked}
                  aria-label={isCurrentBookmarked ? 'Ka saar calaamadda' : 'Kaydi calaamadda boggan'}
                  title={isCurrentBookmarked ? 'Waa calaamadaysan' : 'Kaydi calaamadda (Bookmark)'}
                  className={`inline-flex items-center gap-1 min-h-[38px] px-2 sm:px-2.5 py-1.5 rounded-l-lg text-xs font-medium border transition-colors ${
                    isCurrentBookmarked
                      ? 'border-[#14532D] bg-[#14532D]/15 text-[#14532D] dark:text-[#4ADE80]'
                      : `${styles.border} ${styles.button}`
                  }`}
                >
                  <Bookmark className={`w-3.5 h-3.5 ${isCurrentBookmarked ? 'fill-current' : ''}`} />
                  <span className="hidden xl:inline">Calaamad</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setChaptersOpen(false);
                    setBookmarksOpen((prev) => !prev);
                  }}
                  aria-expanded={bookmarksOpen}
                  aria-label="Eeg calaamadaha kaydsan"
                  className={`inline-flex items-center justify-center min-h-[38px] px-1.5 py-1.5 rounded-r-lg text-[11px] font-mono tabular-nums border-y border-r transition-colors ${styles.border} ${styles.button}`}
                >
                  {bookmarks.length}
                </button>

                {bookmarksOpen && (
                  <div
                    className={`absolute right-0 top-full mt-2 w-72 max-h-80 overflow-y-auto rounded-xl border shadow-xl z-40 p-2 ${styles.panel}`}
                  >
                    <div className="flex items-center justify-between px-2 py-1.5">
                      <span className={`text-[11px] font-semibold uppercase tracking-wider ${styles.muted}`}>
                        Calaamadaha ({bookmarks.length})
                      </span>
                      <button
                        type="button"
                        onClick={handleToggleBookmark}
                        className="text-[11px] font-medium text-[#14532D] dark:text-[#4ADE80] hover:underline"
                      >
                        + Kaydi hadda
                      </button>
                    </div>
                    {bookmarks.length === 0 ? (
                      <p className={`px-2 py-4 text-center text-xs ${styles.muted}`}>
                        Weli wax calaamad ah lama kaydin buuggan.
                      </p>
                    ) : (
                      <div className="space-y-1">
                        {bookmarks.map((bm) => (
                          <div
                            key={bm.id}
                            className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
                          >
                            <button
                              type="button"
                              onClick={() => handleJumpToBookmark(bm)}
                              className="flex-1 min-w-0 text-left"
                            >
                              <p className="text-xs font-medium truncate">{bm.chapterTitle}</p>
                              <p className={`text-[10px] font-mono tabular-nums ${styles.muted}`}>
                                Bogga {bm.page} · {bm.percentage}%
                              </p>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteBookmark(bm.id)}
                              aria-label="Tirtir calaamadda"
                              className={`p-1 rounded hover:text-[#991B1B] ${styles.muted}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Desktop inline font size + theme + width */}
            <div className="hidden lg:flex items-center gap-1.5 shrink-0">
              {effectiveView === 'text' && (
                <>
                  <div className={`flex items-center gap-0.5 px-1 py-0.5 rounded-lg border ${styles.border}`}>
                    <button
                      type="button"
                      aria-label="Yaree farta"
                      onClick={() => setFontSize((s) => Math.max(15, s - 1))}
                      className="p-1.5 hover:opacity-75"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-xs font-mono tabular-nums px-1">{fontSize}px</span>
                    <button
                      type="button"
                      aria-label="Weynee farta"
                      onClick={() => setFontSize((s) => Math.min(28, s + 1))}
                      className="p-1.5 hover:opacity-75"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setReadingWidth((w) => (w === 'normal' ? 'wide' : 'normal'))}
                    aria-label="Beddel ballaca akhriska"
                    title={readingWidth === 'wide' ? 'Ballac Caadi ah' : 'Ballac Weyn'}
                    className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-medium border transition-colors ${styles.border} ${styles.button}`}
                  >
                    <Columns2 className="w-3.5 h-3.5" />
                    <span className="hidden xl:inline">{readingWidth === 'wide' ? 'Ballaran' : 'Caadi'}</span>
                  </button>
                </>
              )}

              {book.allowDownload ? (
                <>
                  {onToggleOffline && (
                    <button
                      type="button"
                      disabled={offlineBusy}
                      onClick={() => onToggleOffline(book)}
                      aria-pressed={isOfflineSaved}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
                        isOfflineSaved
                          ? 'border-[#14532D] bg-[#14532D]/15 text-[#14532D] dark:text-[#4ADE80]'
                          : `${styles.border} ${styles.button}`
                      }`}
                    >
                      {isOfflineSaved ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <HardDriveDownload className="w-3.5 h-3.5" />
                      )}
                      {offlineBusy ? 'Kaydinaya...' : isOfflineSaved ? 'Offline' : 'Kaydi Offline'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void triggerBookDownload(book, isAdmin)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#14532D] text-white hover:bg-[#0F3F22] transition-colors whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Soo Deji
                  </button>
                </>
              ) : (
                <span className={`inline-flex items-center gap-1 px-2 py-1 text-xs ${styles.muted}`}>
                  <Lock className="w-3.5 h-3.5" />
                  Akhris Kaliya
                </span>
              )}
            </div>

            {/* Full-screen mode toggle */}
            <button
              type="button"
              onClick={() => void handleToggleFullscreen()}
              aria-pressed={isFullscreen}
              aria-label={isFullscreen ? 'Ka bax shaashadda buuxda' : 'Shaashad buuxda (Fullscreen)'}
              title={isFullscreen ? 'Ka bax shaashadda buuxda' : 'Shaashad buuxda'}
              className={`inline-flex items-center justify-center min-h-[38px] px-2 rounded-lg text-xs font-medium border transition-colors shrink-0 ${
                isFullscreen ? 'bg-[#14532D] text-white border-[#14532D]' : `${styles.border} ${styles.button}`
              }`}
            >
              {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>

            {/* Share Book button */}
            <button
              type="button"
              onClick={() => void handleShareBook()}
              aria-label={`Share ${book.title}`}
              title="Share · La wadaag buugga"
              className={`hidden sm:inline-flex items-center gap-1.5 min-h-[38px] px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                justShared
                  ? 'border-[#14532D] bg-[#14532D]/15 text-[#14532D] dark:text-[#4ADE80]'
                  : `${styles.border} ${styles.button}`
              }`}
            >
              {justShared ? <Check className="w-3.5 h-3.5 shrink-0" /> : <Share2 className="w-3.5 h-3.5 shrink-0" />}
            </button>

            {/* Settings Drawer Toggle */}
            <button
              type="button"
              onClick={() => setSettingsOpen((prev) => !prev)}
              aria-expanded={settingsOpen}
              aria-label="Dejinta iyo Xogta Buugga"
              title="Dejinta & Qiimaynta"
              className={`inline-flex items-center gap-1 min-h-[38px] px-2 sm:px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                settingsOpen ? 'bg-[#14532D] text-white border-[#14532D]' : `${styles.border} ${styles.button}`
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>
          </div>
        </header>

        {/* Collapsible Settings & Display Panel (works on mobile & desktop) */}
        {settingsOpen && (
          <div className={`px-3 sm:px-6 py-2.5 border-b text-xs flex flex-wrap items-center justify-between gap-3 shrink-0 ${styles.bar}`}>
            <div className="flex flex-wrap items-center gap-2.5">
              {/* Theme Switcher */}
              <div className={`flex items-center p-0.5 rounded-lg border ${styles.border}`}>
                {(['light', 'sepia', 'dark'] as ReaderTheme[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => handleSelectTheme(mode)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      theme === mode ? 'bg-[#14532D] text-white' : styles.muted
                    }`}
                  >
                    {mode === 'light' ? 'Cad' : mode === 'sepia' ? 'Sepia' : 'Madow'}
                  </button>
                ))}
              </div>

              {effectiveView === 'text' && (
                <>
                  <div className={`flex items-center gap-1 px-1.5 py-0.5 rounded-lg border ${styles.border}`}>
                    <button
                      type="button"
                      aria-label="Yaree farta"
                      onClick={() => setFontSize((s) => Math.max(15, s - 1))}
                      className="p-1.5 hover:opacity-75"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-xs font-mono tabular-nums px-1.5">{fontSize}px</span>
                    <button
                      type="button"
                      aria-label="Weynee farta"
                      onClick={() => setFontSize((s) => Math.min(28, s + 1))}
                      className="p-1.5 hover:opacity-75"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setReadingWidth((w) => (w === 'normal' ? 'wide' : 'normal'))}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border ${styles.border} ${styles.button}`}
                  >
                    <Columns2 className="w-3.5 h-3.5" />
                    <span>Ballaca: {readingWidth === 'wide' ? 'Ballaran' : 'Caadi'}</span>
                  </button>
                </>
              )}

              <StarRating
                ratingSum={book.ratingSum}
                ratingCount={book.ratingCount}
                userRating={userRating}
                disabled={ratingBusy}
                darkSurface={theme === 'dark'}
                variant="detail"
                onRate={onRate ? (rating) => onRate(book.id, rating) : undefined}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className={`inline-flex items-center gap-1 font-mono tabular-nums ${styles.muted}`}>
                <Eye className="w-3.5 h-3.5" />
                {Math.max(0, book.viewCount ?? 0).toLocaleString()} fiirin
              </span>
              <span className={`inline-flex items-center gap-1 font-mono tabular-nums ${styles.muted}`}>
                <Clock className="w-3.5 h-3.5" />
                {sessionMinutes} daqiiqo
              </span>
              {percentage > 0 && (
                <button
                  type="button"
                  onClick={handleResetProgress}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border ${styles.border} ${styles.button}`}
                >
                  <RotateCcw className="w-3 h-3" />
                  Dib u bilow
                </button>
              )}
              {book.allowDownload && (
                <>
                  {onToggleOffline && (
                    <button
                      type="button"
                      disabled={offlineBusy}
                      onClick={() => onToggleOffline(book)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border ${styles.border} ${styles.button}`}
                    >
                      {isOfflineSaved ? <Check className="w-3.5 h-3.5" /> : <HardDriveDownload className="w-3.5 h-3.5" />}
                      {offlineBusy ? 'Kaydinaya...' : isOfflineSaved ? 'Waa Offline' : 'Kaydi Offline'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void triggerBookDownload(book, isAdmin)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#14532D] text-white"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Soo Deji
                  </button>
                  {normalizedFileUrl && (
                    <a
                      href={normalizedFileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 underline hover:opacity-80"
                    >
                      Ku fur daaqad cusub <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        {/* Continuous Reading Progress Bar */}
        <div className={`h-1 w-full shrink-0 ${theme === 'dark' ? 'bg-[#2E2C29]' : 'bg-[#E5E0D5]'}`}>
          <div
            className="h-full bg-[#14532D] dark:bg-[#22C55E] transition-all duration-150"
            style={{ width: `${Math.min(100, Math.max(0, percentage))}%` }}
          />
        </div>

        {/* Reader Body */}
        <main
          ref={scrollContainerRef}
          onScroll={effectiveView === 'text' ? handleTextScroll : undefined}
          className={`flex-1 min-h-0 flex flex-col ${effectiveView === 'file' ? 'overflow-hidden' : 'overflow-y-auto'}`}
          onContextMenu={!book.allowDownload ? (e) => e.preventDefault() : undefined}
        >
          {effectiveView === 'file' && hasFile ? (
            <div className="flex-1 min-h-0 flex flex-col">
              {!isPdfFile && (
                <div
                  className={`px-3 sm:px-5 py-1.5 border-b text-xs flex flex-wrap items-center justify-between gap-2 sm:gap-4 shrink-0 ${styles.border} ${styles.muted}`}
                >
                  <div className="flex items-center gap-3 flex-wrap">
                    <span className="hidden sm:inline">Faylka: {book.fileName || book.title}</span>
                    <div className={`flex items-center gap-1.5 px-2 py-1 rounded-lg border ${styles.border}`}>
                      <button
                        type="button"
                        onClick={() => handleStepFilePage(currentPage - 1)}
                        disabled={currentPage <= 1}
                        aria-label="Bogga hore"
                        className="p-1 disabled:opacity-40"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <span className="font-mono tabular-nums">
                        Bogga{' '}
                        <input
                          type="number"
                          min={1}
                          max={totalPages}
                          value={currentPage}
                          onChange={(e) => handleStepFilePage(Number(e.target.value))}
                          aria-label="Bogga hadda"
                          className="w-11 text-center bg-transparent border-b border-current focus:outline-none"
                        />{' '}
                        /{' '}
                        <input
                          type="number"
                          min={1}
                          max={10000}
                          value={totalPages}
                          onChange={(e) => handleTotalPagesChange(Number(e.target.value))}
                          aria-label="Wadarta boggaga"
                          className="w-11 text-center bg-transparent border-b border-current focus:outline-none"
                        />
                      </span>
                      <button
                        type="button"
                        onClick={() => handleStepFilePage(currentPage + 1)}
                        disabled={currentPage >= totalPages}
                        aria-label="Bogga xiga"
                        className="p-1 disabled:opacity-40"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              )}
              {!isOnline && !normalizedFileUrl.startsWith('data:') && !normalizedFileUrl.startsWith('blob:') ? (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center max-w-md mx-auto">
                  <WifiOff className={`w-8 h-8 mb-3 ${styles.muted}`} />
                  <h3 className="font-serif text-lg font-semibold mb-2">
                    Faylka dibadda ah lama furi karo Offline
                  </h3>
                  <p className={`text-sm mb-5 ${styles.muted}`}>
                    Internet-kaagu hadda wuu go&apos;an yahay. Si aad u sii akhrido buuggan adigoon internet lahayn, u beddel qaybta Qoraalka ee ku kaydsan kaydka Offline (IndexedDB).
                  </p>
                  {hasText && (
                    <button
                      type="button"
                      onClick={() => setViewMode('text')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#14532D] text-white rounded-lg hover:bg-[#0F3F22] transition-colors"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      U Gudub Qoraalka Offline
                    </button>
                  )}
                </div>
              ) : resolvingFile ? (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                  <Loader2 className={`w-7 h-7 mb-3 animate-spin ${styles.muted}`} />
                  <p className={`text-sm ${styles.muted}`}>Soo furaya faylka buugga...</p>
                </div>
              ) : fileResolveError ? (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center max-w-md mx-auto">
                  <FileText className={`w-8 h-8 mb-3 ${styles.muted}`} />
                  <h3 className="font-serif text-lg font-semibold mb-2">Faylka lama furi karin</h3>
                  <p className={`text-sm mb-5 ${styles.muted}`}>{fileResolveError}</p>
                  <button
                    type="button"
                    onClick={() => setFileRetryTick((t) => t + 1)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#14532D] text-white rounded-lg hover:bg-[#0F3F22] transition-colors"
                  >
                    Isku day mar kale
                  </button>
                </div>
              ) : book.fileType === 'epub' ? (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center max-w-md mx-auto">
                  <FileText className={`w-9 h-9 mb-3 ${styles.muted}`} />
                  <h3 className="font-serif text-lg font-semibold mb-2">
                    Faylka EPUB-ka ({book.fileName || book.title})
                  </h3>
                  <p className={`text-sm mb-5 ${styles.muted}`}>
                    Browser-ku toos uguma furi karo faylasha EPUB gudaha boggan. Waxaad ku akhrisan kartaa Qoraalka Online (haddii uu jiro) ama waad soo dejin kartaa si aad ugu furto EPUB reader-ka telefoonkaaga.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-3">
                    {hasText && (
                      <button
                        type="button"
                        onClick={() => setViewMode('text')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#14532D] text-white rounded-lg hover:bg-[#0F3F22] transition-colors"
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                        Akhri Qoraalka Online
                      </button>
                    )}
                    {book.allowDownload && (
                      <button
                        type="button"
                        onClick={() => void triggerBookDownload(book, isAdmin)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium border border-current rounded-lg hover:opacity-80 transition-opacity"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Soo Deji EPUB
                      </button>
                    )}
                  </div>
                </div>
              ) : normalizedFileUrl &&
                (book.fileType === 'pdf' ||
                  /\.pdf(\?|$)/i.test(normalizedFileUrl) ||
                  /\.pdf$/i.test(book.fileName || '') ||
                  normalizedFileUrl.startsWith('data:application/pdf')) ? (
                <PdfCanvasViewer
                  fileUrl={normalizedFileUrl}
                  iframeSrc={iframeSrc}
                  title={book.title}
                  allowDownload={book.allowDownload}
                  theme={theme}
                  currentPage={currentPage}
                  totalPages={totalPages}
                  onTotalPagesChange={handleDetectedPdfTotalPages}
                  onPageChange={handleStepFilePage}
                />
              ) : iframeSrc ? (
                <iframe
                  src={iframeSrc}
                  title={book.title}
                  className={`w-full flex-1 border-0 min-h-[75vh] ${
                    theme === 'dark' ? 'bg-[#1F1E1C]' : 'bg-white'
                  }`}
                />
              ) : null}
            </div>
          ) : effectiveView === 'comments' ? (
            <div className="max-w-2xl mx-auto px-6 sm:px-10 py-10 sm:py-14">
              <div className={`pb-8 mb-8 border-b ${styles.border}`}>
                <p className={`text-xs tracking-widest uppercase mb-3 ${styles.muted}`}>
                  {book.category} · {book.author}
                </p>
                <h1 className="font-serif text-3xl sm:text-4xl font-semibold leading-tight mb-4">
                  {book.title}
                </h1>
                {book.description && (
                  <p className={`text-sm leading-relaxed mb-5 ${styles.muted}`}>
                    {book.description}
                  </p>
                )}
                <div className={`pt-4 border-t ${styles.border}`}>
                  <StarRating
                    ratingSum={book.ratingSum}
                    ratingCount={book.ratingCount}
                    userRating={userRating}
                    disabled={ratingBusy}
                    darkSurface={theme === 'dark'}
                    variant="detail"
                    onRate={onRate ? (rating) => onRate(book.id, rating) : undefined}
                  />
                </div>
              </div>

              <BookComments
                book={book}
                isFirestoreBacked={isFirestoreBacked}
                currentUserId={currentUserId}
                currentUserName={currentUserName}
                isAdmin={isAdmin}
                theme={theme}
                onRequireAuth={onRequireAuth}
                onNotify={onNotify}
              />
            </div>
          ) : (
            <article className={`${readingMaxWidthClass} w-full mx-auto px-4 sm:px-8 py-6 sm:py-10 transition-all duration-200`}>
              {resumedBanner && (
                <div
                  className={`mb-6 pb-3 border-b text-xs font-mono tabular-nums flex items-center justify-between gap-4 ${styles.border} ${styles.muted}`}
                >
                  <span>
                    Waxaa laga sii waday halkii aad maraysay: Bogga {currentPage}/{totalPages} ·{' '}
                    {percentage}% · {sessionMinutes} daqiiqo
                  </span>
                  <button
                    type="button"
                    onClick={handleResetProgress}
                    className="underline hover:opacity-80"
                  >
                    Ka bilow bilowga
                  </button>
                </div>
              )}

              <div className={`pb-8 mb-8 border-b ${styles.border}`}>
                <p className={`text-xs tracking-widest uppercase mb-3 ${styles.muted}`}>
                  {book.category} · {book.author} · {chapters.length}{' '}
                  {chapters.length === 1 ? 'cutub' : 'cutubyo'}
                </p>
                <h1 className="font-serif text-3xl sm:text-4xl font-semibold leading-tight mb-4">
                  {book.title}
                </h1>
                {book.description && (
                  <p className={`text-sm leading-relaxed mb-5 ${styles.muted}`}>
                    {book.description}
                  </p>
                )}
                <div className={`pt-4 border-t ${styles.border} flex flex-wrap items-center justify-between gap-4`}>
                  <StarRating
                    ratingSum={book.ratingSum}
                    ratingCount={book.ratingCount}
                    userRating={userRating}
                    disabled={ratingBusy}
                    darkSurface={theme === 'dark'}
                    variant="detail"
                    onRate={onRate ? (rating) => onRate(book.id, rating) : undefined}
                  />
                  <button
                    type="button"
                    onClick={() => setViewMode('comments')}
                    className={`inline-flex items-center gap-1.5 text-xs font-medium underline hover:opacity-80 whitespace-nowrap shrink-0 ${styles.muted}`}
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    Doodda Akhristayaasha
                  </button>
                </div>
              </div>

              {paragraphs.length > 0 ? (
                <div
                  className="space-y-6 font-serif"
                  style={{ fontSize: `${fontSize}px`, lineHeight: 1.85 }}
                >
                  {paragraphs.map((para, idx) => {
                    const isHeading = isChapterHeadingParagraph(para) || chapterStartParagraphSet.has(idx);
                    if (isHeading && idx > 0) {
                      return (
                        <h3
                          key={idx}
                          data-reader-para={idx}
                          className="font-serif font-semibold pt-5 text-xl sm:text-2xl scroll-mt-4"
                        >
                          {para.replace(/^#{1,3}\s+/, '')}
                        </h3>
                      );
                    }
                    return (
                      <p
                        key={idx}
                        data-reader-para={idx}
                        className={
                          idx === 0
                            ? 'first-letter:text-5xl first-letter:font-serif first-letter:font-semibold first-letter:float-left first-letter:mr-3 first-letter:leading-none scroll-mt-4'
                            : 'scroll-mt-4'
                        }
                      >
                        {para}
                      </p>
                    );
                  })}
                </div>
              ) : (
                <div className={`py-12 text-center text-sm ${styles.muted}`}>
                  Buuggan qoraal horudhac ah laguma darin; haddii fayl PDF/EPUB ah la soo geliyay fadlan ka fur qaybta faylka.
                </div>
              )}

              {/* Chapter Navigation Footer (Previous / Next Chapter) */}
              {chapters.length > 1 && (
                <div className={`mt-10 pt-6 border-t flex flex-wrap items-center justify-between gap-3 ${styles.border}`}>
                  <button
                    type="button"
                    disabled={activeChapterIdx <= 0}
                    onClick={() => jumpToChapter(activeChapterIdx - 1)}
                    className={`inline-flex items-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl text-xs sm:text-sm font-medium border transition-colors disabled:opacity-40 ${styles.border} ${styles.button}`}
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>Cutubkii Hore</span>
                  </button>

                  <span className={`text-xs font-mono tabular-nums ${styles.muted}`}>
                    Cutubka {activeChapterIdx + 1} / {chapters.length}
                  </span>

                  <button
                    type="button"
                    disabled={activeChapterIdx >= chapters.length - 1}
                    onClick={() => jumpToChapter(activeChapterIdx + 1)}
                    className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold bg-[#14532D] text-white hover:bg-[#0F3F22] disabled:opacity-40 transition-colors"
                  >
                    <span>Cutubka Xiga</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}

              <div className={`mt-12 pt-10 border-t ${styles.border}`}>
                <BookComments
                  book={book}
                  isFirestoreBacked={isFirestoreBacked}
                  currentUserId={currentUserId}
                  currentUserName={currentUserName}
                  isAdmin={isAdmin}
                  theme={theme}
                  onRequireAuth={onRequireAuth}
                  onNotify={onNotify}
                />
              </div>
            </article>
          )}
        </main>

        {/* Sticky Mobile-Friendly Chapter & Font Quick Bar for Text Reading */}
        {effectiveView === 'text' && (
          <footer className={`border-t px-3 sm:px-6 py-2 flex items-center justify-between gap-2 text-xs shrink-0 ${styles.bar}`}>
            <button
              type="button"
              disabled={activeChapterIdx <= 0}
              onClick={() => jumpToChapter(activeChapterIdx - 1)}
              className={`inline-flex items-center gap-1 min-h-[40px] px-3 py-1.5 rounded-lg border transition-colors disabled:opacity-40 ${styles.border} ${styles.button}`}
            >
              <ChevronLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Cutubkii Hore</span>
              <span className="sm:hidden">Hore</span>
            </button>

            <div className="flex items-center gap-2 min-w-0">
              <div className={`flex sm:hidden items-center gap-0.5 px-1 py-0.5 rounded-lg border ${styles.border}`}>
                <button
                  type="button"
                  aria-label="Yaree farta"
                  onClick={() => setFontSize((s) => Math.max(15, s - 1))}
                  className="p-1.5"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="text-[11px] font-mono tabular-nums px-1">{fontSize}</span>
                <button
                  type="button"
                  aria-label="Weynee farta"
                  onClick={() => setFontSize((s) => Math.min(28, s + 1))}
                  className="p-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
              <span className={`font-mono tabular-nums truncate text-[11px] sm:text-xs ${styles.muted}`}>
                {percentage}% · Bogga {currentPage}/{totalPages}
              </span>
            </div>

            <button
              type="button"
              disabled={activeChapterIdx >= chapters.length - 1}
              onClick={() => jumpToChapter(activeChapterIdx + 1)}
              className="inline-flex items-center gap-1 min-h-[40px] px-3 py-1.5 rounded-lg font-medium bg-[#14532D] text-white hover:bg-[#0F3F22] disabled:opacity-40 transition-colors"
            >
              <span className="hidden sm:inline">Cutubka Xiga</span>
              <span className="sm:hidden">Xiga</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </footer>
        )}
      </div>
    </div>
  );
}
