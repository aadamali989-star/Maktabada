import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  Bell,
  BellRing,
  Check,
  Search,
  BookOpen,
  Heart,
  LogOut,
  LogIn,
  Megaphone,
  Moon,
  Sun,
  HardDriveDownload,
  Image as ImageIcon,
  Palette,
  WifiOff,
  Trash2,
  X,
} from 'lucide-react';
import {
  computeReadingStreak,
  deleteBookRecord,
  deleteStarterBooksFromFirestore,
  extractErrorMessage,
  fetchUserBookRatings,
  getLocalDateKey,
  isMaktabadaCloudFileUrl,
  isStarterBook,
  logoutUser,
  rateBook,
  readLastCachedUserProfile,
  recordDailyReadingSeconds,
  resolveBookFileUrl,
  saveReadingProgress,
  subscribeAuthAndProfile,
  subscribeBooks,
  subscribeUserReadingLogs,
  subscribeUserReadingProgress,
  toggleBookDownloadable,
  toggleFavoriteBook,
  updateDailyReminderSettings,
} from './services/libraryService';
import {
  addPendingReadingSeconds,
  clearAllOfflineBooks,
  formatOfflineBytes,
  readCachedReadingLogs,
  readCachedUserRatings,
  readOfflineBooksMap,
  readOfflineProgressMap,
  readPendingReadingLogs,
  removeBookFromOffline,
  saveBookForOffline,
  saveOfflineProgress,
  writeCachedReadingLogs,
  writeCachedUserRatings,
  writePendingReadingLogs,
} from './services/offlineStorage';
import { normalizeGitHubAssetUrl } from './services/githubHostService';
import type {
  AdminAnnouncement,
  AppSection,
  Book,
  DailyReadingLog,
  OfflineBookRecord,
  ReadingProgress,
  UserProfile,
} from './types';
import { AuthModal } from './components/AuthModal';
import { BookCard } from './components/BookCard';
import { ReaderModal } from './components/ReaderModal';
import { AdminPanel } from './components/AdminPanel';
import { RecentlyRead, type RecentlyReadItem } from './components/RecentlyRead';
import { ProfileDrawer } from './components/ProfileDrawer';
import { DailyNotificationModal } from './components/DailyNotificationModal';
import { BrandLogo } from './components/BrandLogo';
import { UserAvatar } from './components/UserAvatar';
import { PWAInstallButton } from './components/PWAInstallButton';
import { prefetchPdfBuffer } from './components/PdfCanvasViewer';
import { heroLibrarySanctuaryUrl } from './assets/starterAssets';
import {
  getBrowserNotificationPermission,
  getLastReminderSentDate,
  getLocalTimeHHMM,
  getReminderDismissedDate,
  markReminderDismissedDate,
  markReminderSentDate,
  normalizeReminderTime,
  readCachedDailyReminder,
  requestBrowserNotificationPermission,
  showDailyReadingBrowserNotification,
  writeCachedDailyReminder,
  type DailyReminderSettings,
} from './services/dailyReminderService';
import {
  formatAnnouncementTimestamp,
  markAllAnnouncementsRead,
  markAnnouncementRead,
  markAnnouncementsOsNotified,
  readCachedAnnouncements,
  readOsNotifiedAnnouncementIds,
  readReadAnnouncementIds,
  showAdminOsNotification,
  subscribeAnnouncements,
  writeCachedAnnouncements,
} from './services/announcementService';

const READER_DARK_MODE_KEY = 'maktabada_reader_dark_mode';
const RECENTLY_READ_STORAGE_PREFIX = 'maktabada_recently_read_';
const CACHED_BOOKS_STORAGE_KEY = 'maktabada_cached_books_v1';

function readCachedBooks(): Book[] {
  try {
    const raw = window.localStorage.getItem(CACHED_BOOKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (b): b is Book =>
        Boolean(b && typeof b === 'object' && typeof (b as Book).id === 'string' && !isStarterBook(b as Book))
    );
  } catch {
    return [];
  }
}

function writeCachedBooks(items: Book[]): void {
  try {
    const compact = items
      .filter((b) => !isStarterBook(b))
      .slice(0, 80)
      .map((b) => ({
        id: b.id,
        title: b.title,
        author: b.author,
        category: b.category,
        description: b.description,
        coverUrl: b.coverUrl && b.coverUrl.length <= 48000 ? b.coverUrl : '',
        fileUrl: b.fileUrl,
        fileName: b.fileName,
        fileType: b.fileType,
        allowDownload: b.allowDownload,
        published: b.published,
        contentText: b.contentText ? b.contentText.slice(0, 2000) : '',
        createdBy: b.createdBy,
        ratingSum: b.ratingSum,
        ratingCount: b.ratingCount,
      }));
    window.localStorage.setItem(CACHED_BOOKS_STORAGE_KEY, JSON.stringify(compact));
  } catch {
    // Ignore storage quota restrictions
  }
}

function readStoredReaderDarkMode(): boolean {
  try {
    return window.localStorage.getItem(READER_DARK_MODE_KEY) === 'true';
  } catch {
    return false;
  }
}

function getRecentStorageKey(uid: string | undefined): string {
  return `${RECENTLY_READ_STORAGE_PREFIX}${uid || 'guest'}`;
}

function readRecentViewedMap(uid: string | undefined): Record<string, number> {
  try {
    const raw = window.localStorage.getItem(getRecentStorageKey(uid));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const cleaned: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        cleaned[k] = v;
      }
    }
    return cleaned;
  } catch {
    return {};
  }
}

function toTimestampMillis(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (typeof val === 'object' && val !== null && 'toMillis' in val) {
    return (val as { toMillis: () => number }).toMillis();
  }
  return 0;
}

interface PendingReadingLog {
  uid: string;
  dateKey: string;
  seconds: number;
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(() => readLastCachedUserProfile());

  const [firestoreBooks, setFirestoreBooks] = useState<Book[]>([]);
  const [cachedBooks, setCachedBooks] = useState<Book[]>(() => readCachedBooks());
  const [booksLoaded, setBooksLoaded] = useState(false);
  const cleanedStartersRef = useRef(false);

  const [section, setSection] = useState<AppSection>('library');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [coverDisplayMode, setCoverDisplayMode] = useState<'image' | 'styled'>('image');
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [profileDrawerOpen, setProfileDrawerOpen] = useState(false);
  const [notificationModalOpen, setNotificationModalOpen] = useState(false);
  const [notificationModalTab, setNotificationModalTab] = useState<'inbox' | 'reminder' | undefined>(
    undefined
  );
  const [firestoreAnnouncements, setFirestoreAnnouncements] = useState<AdminAnnouncement[]>([]);
  const [cachedAnnouncements, setCachedAnnouncements] = useState<AdminAnnouncement[]>(() =>
    readCachedAnnouncements()
  );
  const [announcementsLoaded, setAnnouncementsLoaded] = useState(false);
  const [readAnnouncementIds, setReadAnnouncementIds] = useState<string[]>(() =>
    readReadAnnouncementIds(undefined)
  );
  const openProfileOnAuthRef = useRef(false);
  const pendingDeepLinkBookIdRef = useRef<string | null>(
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('openBook')
      : null
  );
  const [activeBookId, setActiveBookId] = useState<string | null>(null);
  const [readerInitialTab, setReaderInitialTab] = useState<'read' | 'comments'>('read');
  const [userRatings, setUserRatings] = useState<Record<string, number>>({});
  const [readingProgressMap, setReadingProgressMap] = useState<Record<string, ReadingProgress>>({});
  const [offlineProgressMap, setOfflineProgressMap] = useState<Record<string, ReadingProgress>>(() =>
    readOfflineProgressMap(undefined)
  );
  const [offlineBooksMap, setOfflineBooksMap] = useState<Record<string, OfflineBookRecord>>(() =>
    readOfflineBooksMap()
  );
  const [offlineBusyBookId, setOfflineBusyBookId] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [ratingBusyBookId, setRatingBusyBookId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [readerDarkMode, setReaderDarkMode] = useState<boolean>(readStoredReaderDarkMode);
  const [recentViewedMap, setRecentViewedMap] = useState<Record<string, number>>(() =>
    readRecentViewedMap(undefined)
  );
  const [sessionSecondsByBook, setSessionSecondsByBook] = useState<Record<string, number>>({});
  const [readingLogsMap, setReadingLogsMap] = useState<Record<string, DailyReadingLog>>({});
  const [readingStreakLoading, setReadingStreakLoading] = useState<boolean>(false);
  const [reminderSettings, setReminderSettings] = useState<DailyReminderSettings>(() =>
    readCachedDailyReminder(undefined)
  );
  const [reminderSaving, setReminderSaving] = useState<boolean>(false);
  const [reminderErrorMsg, setReminderErrorMsg] = useState<string | null>(null);
  const [notificationPermission, setNotificationPermission] = useState<
    NotificationPermission | 'unsupported'
  >(() => getBrowserNotificationPermission());
  const [dailyReminderBanner, setDailyReminderBanner] = useState<{
    title: string;
    body: string;
  } | null>(null);
  const pendingReadingLogRef = useRef<PendingReadingLog | null>(null);

  const persistInMemoryPendingLog = useCallback(() => {
    const pending = pendingReadingLogRef.current;
    if (!pending || pending.seconds <= 0) return;
    pendingReadingLogRef.current = null;
    addPendingReadingSeconds(pending.uid, pending.dateKey, pending.seconds);
  }, []);

  const flushPendingReadingLog = useCallback(async () => {
    persistInMemoryPendingLog();
    const targetUid = user?.uid;
    if (!targetUid || !isOnline) return;
    const queued = readPendingReadingLogs(targetUid);
    const entries = Object.entries(queued).filter(([, secs]) => secs > 0);
    if (entries.length === 0) return;

    const remaining: Record<string, number> = {};
    for (const [dateKey, seconds] of entries) {
      try {
        await recordDailyReadingSeconds(targetUid, dateKey, seconds);
      } catch {
        remaining[dateKey] = (remaining[dateKey] || 0) + seconds;
      }
    }
    writePendingReadingLogs(targetUid, remaining);
  }, [isOnline, persistInMemoryPendingLog, user?.uid]);

  const handleReadingTick = useCallback(
    (bookId: string) => {
      setSessionSecondsByBook((prev) => ({
        ...prev,
        [bookId]: (prev[bookId] || 0) + 1,
      }));

      if (!user || !profile) return;
      const dateKey = getLocalDateKey();
      const current = pendingReadingLogRef.current;
      if (current && (current.uid !== user.uid || current.dateKey !== dateKey)) {
        void flushPendingReadingLog();
        pendingReadingLogRef.current = { uid: user.uid, dateKey, seconds: 1 };
        return;
      }

      if (current) {
        current.seconds += 1;
        if (current.seconds >= 30) {
          if (isOnline) {
            void flushPendingReadingLog();
          } else {
            persistInMemoryPendingLog();
          }
        }
      } else {
        pendingReadingLogRef.current = { uid: user.uid, dateKey, seconds: 1 };
      }
    },
    [user, profile, isOnline, flushPendingReadingLog, persistInMemoryPendingLog]
  );

  const handleSetReaderDarkMode = (nextValue?: boolean) => {
    setReaderDarkMode((prev) => {
      const resolved = typeof nextValue === 'boolean' ? nextValue : !prev;
      try {
        window.localStorage.setItem(READER_DARK_MODE_KEY, String(resolved));
      } catch {
        // Ignore storage restrictions
      }
      return resolved;
    });
  };

  const isAdmin = Boolean(user && profile?.role === 'admin');
  const hasAccountSession = Boolean(user || profile);

  const prefetchBook = useCallback(
    (book: Book) => {
      if (!isOnline || !book.fileUrl) return;
      if (isMaktabadaCloudFileUrl(book.fileUrl)) {
        void resolveBookFileUrl(book, isAdmin).catch(() => {});
        return;
      }
      const isPdf =
        book.fileType === 'pdf' ||
        /\.pdf(\?|$)/i.test(book.fileUrl) ||
        /\.pdf$/i.test(book.fileName || '');
      if (isPdf) {
        void prefetchPdfBuffer(normalizeGitHubAssetUrl(book.fileUrl));
      }
    },
    [isOnline, isAdmin]
  );

  const openBookReader = (book: Book, tab: 'read' | 'comments' = 'read') => {
    if (tab === 'read') {
      prefetchBook(book);
    }
    const now = Date.now();
    setRecentViewedMap((prev) => {
      const next = { ...prev, [book.id]: now };
      const trimmed = Object.fromEntries(
        Object.entries(next)
          .sort(([, a], [, b]) => b - a)
          .slice(0, 12)
      );
      try {
        window.localStorage.setItem(getRecentStorageKey(user?.uid), JSON.stringify(trimmed));
      } catch {
        // Ignore storage restrictions
      }
      return trimmed;
    });
    setReaderInitialTab(tab);
    setActiveBookId(book.id);
  };

  // Sync Tailwind v4 site-wide dark mode class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', readerDarkMode);
  }, [readerDarkMode]);

  // Track browser online / offline connectivity and PWA offline-ready notification
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    const handleOfflineReady = () => {
      setToastMessage('maktabada.so hadda way diyaar u tahay in lagu isticmaalo Offline (internet la\'aan).');
      window.setTimeout(() => {
        setToastMessage((prev) =>
          prev === 'maktabada.so hadda way diyaar u tahay in lagu isticmaalo Offline (internet la\'aan).'
            ? null
            : prev
        );
      }, 4000);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('maktabada-offline-ready', handleOfflineReady);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('maktabada-offline-ready', handleOfflineReady);
    };
  }, []);

  // Watch auth & user profile
  useEffect(() => {
    const unsub = subscribeAuthAndProfile(({ authReady: ready, user: u, profile: p }) => {
      setAuthReady(ready);
      setUser(u);
      setProfile(p);
      if (ready && !u && !p) {
        openProfileOnAuthRef.current = false;
        setProfileDrawerOpen(false);
      }
    });
    return () => unsub();
  }, []);

  // Automatically open ProfileDrawer immediately after user logs in or signs up
  useEffect(() => {
    if (openProfileOnAuthRef.current && user && profile) {
      setProfileDrawerOpen(true);
      openProfileOnAuthRef.current = false;
    }
  }, [user, profile]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3500);
  }, []);

  const handleSelectSection = (nextSection: AppSection) => {
    setSection(nextSection);
    setSelectedCategories([]);
  };

  const toggleCategoryFilter = (category: string) => {
    if (category === 'Dhammaan') {
      setSelectedCategories([]);
      return;
    }
    setSelectedCategories((prev) =>
      prev.includes(category) ? prev.filter((item) => item !== category) : [...prev, category]
    );
  };

  // Subscribe to Firestore books immediately (start fetching public books before auth settles for fast first paint)
  useEffect(() => {
    const unsub = subscribeBooks(
      Boolean(authReady && isAdmin),
      (items) => {
        setFirestoreBooks(items);
        setBooksLoaded(true);
        const realOnly = items.filter((b) => !isStarterBook(b));
        setCachedBooks(realOnly);
        writeCachedBooks(realOnly);
      },
      () => {
        setBooksLoaded(true);
      }
    );
    return () => unsub();
  }, [authReady, isAdmin]);

  // Subscribe to Admin broadcast announcements (online real-time + localStorage offline cache)
  useEffect(() => {
    const unsub = subscribeAnnouncements(
      Boolean(authReady && isAdmin),
      (items) => {
        setFirestoreAnnouncements(items);
        setAnnouncementsLoaded(true);
        const activeOnly = items.filter((a) => a.active);
        setCachedAnnouncements(activeOnly);
        writeCachedAnnouncements(activeOnly);
      },
      () => {
        setAnnouncementsLoaded(true);
      }
    );
    return () => unsub();
  }, [authReady, isAdmin]);

  // Sync per-user read announcement IDs when auth state changes
  useEffect(() => {
    setReadAnnouncementIds(readReadAnnouncementIds(user?.uid));
  }, [user?.uid]);

  const allAnnouncements: AdminAnnouncement[] = useMemo(() => {
    if (firestoreAnnouncements.length > 0) return firestoreAnnouncements;
    if (isOnline && announcementsLoaded) return [];
    return cachedAnnouncements;
  }, [firestoreAnnouncements, cachedAnnouncements, announcementsLoaded, isOnline]);

  const activeAnnouncements: AdminAnnouncement[] = useMemo(
    () => allAnnouncements.filter((a) => a.active),
    [allAnnouncements]
  );

  const unreadAnnouncements: AdminAnnouncement[] = useMemo(() => {
    const readSet = new Set(readAnnouncementIds);
    return activeAnnouncements.filter((a) => !readSet.has(a.id));
  }, [activeAnnouncements, readAnnouncementIds]);

  const latestUnreadAnnouncement = unreadAnnouncements[0] ?? null;

  const handleMarkAnnouncementRead = useCallback(
    (announcementId: string) => {
      setReadAnnouncementIds(markAnnouncementRead(user?.uid, announcementId));
    },
    [user?.uid]
  );

  const handleMarkAllAnnouncementsRead = useCallback(() => {
    setReadAnnouncementIds(
      markAllAnnouncementsRead(
        user?.uid,
        activeAnnouncements.map((a) => a.id)
      )
    );
  }, [user?.uid, activeAnnouncements]);

  // Remove any previously seeded sample starter books from Firestore when an Admin is signed in
  useEffect(() => {
    if (!authReady || !booksLoaded || !isAdmin || !user || cleanedStartersRef.current) return;
    const hasStarters = firestoreBooks.some((b) => isStarterBook(b));
    cleanedStartersRef.current = true;
    if (hasStarters) {
      void deleteStarterBooksFromFirestore(firestoreBooks).catch((err) => {
        console.error('Failed to clean starter books:', err);
      });
    }
  }, [authReady, booksLoaded, isAdmin, user, firestoreBooks]);

  const realFirestoreBooks = useMemo(
    () => firestoreBooks.filter((b) => !isStarterBook(b)),
    [firestoreBooks]
  );

  // Fetch current user's existing star ratings (with offline localStorage cache)
  useEffect(() => {
    const uid = user?.uid;
    if (!authReady) return;
    if (!uid) {
      setUserRatings({});
      return;
    }
    setUserRatings(readCachedUserRatings(uid));
    if (!isOnline || realFirestoreBooks.length === 0) {
      return;
    }
    let cancelled = false;
    void fetchUserBookRatings(
      uid,
      realFirestoreBooks.map((b) => b.id)
    )
      .then((ratingsMap) => {
        if (!cancelled) {
          setUserRatings(ratingsMap);
          writeCachedUserRatings(uid, ratingsMap);
        }
      })
      .catch(() => {
        // Keep cached ratings on transient offline/rating lookup errors
      });
    return () => {
      cancelled = true;
    };
  }, [authReady, user?.uid, isOnline, realFirestoreBooks]);

  // Subscribe to signed-in user's per-book reading progress
  useEffect(() => {
    const uid = user?.uid;
    if (!authReady) return;
    setRecentViewedMap(readRecentViewedMap(uid));
    setOfflineProgressMap(readOfflineProgressMap(uid));
    if (!uid) {
      setReadingProgressMap({});
      return;
    }
    const unsub = subscribeUserReadingProgress(uid, (progressMap) => {
      setReadingProgressMap(progressMap);
    });
    return () => unsub();
  }, [authReady, user?.uid]);

  // Sync newer offline reading progress back to Firestore automatically when reconnecting
  const syncedOfflineProgressRef = useRef<Record<string, number>>({});
  useEffect(() => {
    const uid = user?.uid;
    if (!authReady || !uid || !isOnline || realFirestoreBooks.length === 0) return;
    const validBookIds = new Set(realFirestoreBooks.map((b) => b.id));
    for (const [bookId, localProg] of Object.entries(offlineProgressMap)) {
      if (!validBookIds.has(bookId)) continue;
      const localMs =
        toTimestampMillis(localProg.updatedAt) || toTimestampMillis(localProg.createdAt);
      const remoteProg = readingProgressMap[bookId];
      const remoteMs = remoteProg
        ? toTimestampMillis(remoteProg.updatedAt) || toTimestampMillis(remoteProg.createdAt)
        : 0;
      const syncKey = `${uid}:${bookId}`;
      if (localMs > remoteMs && syncedOfflineProgressRef.current[syncKey] !== localMs) {
        syncedOfflineProgressRef.current[syncKey] = localMs;
        void saveReadingProgress(uid, bookId, {
          percentage: localProg.percentage,
          currentPage: localProg.currentPage,
          totalPages: localProg.totalPages,
        }).catch(() => {
          delete syncedOfflineProgressRef.current[syncKey];
        });
      }
    }
  }, [authReady, user?.uid, isOnline, offlineProgressMap, readingProgressMap, realFirestoreBooks]);

  // Subscribe to signed-in user's daily reading logs (hydrated instantly from localStorage cache for offline stability)
  useEffect(() => {
    const uid = user?.uid;
    if (!authReady) return;
    if (!uid) {
      setReadingLogsMap({});
      setReadingStreakLoading(false);
      return;
    }
    const cachedLogs = readCachedReadingLogs(uid);
    const hasCachedLogs = Object.keys(cachedLogs).length > 0;
    if (hasCachedLogs) {
      setReadingLogsMap(cachedLogs);
      setReadingStreakLoading(false);
    } else {
      setReadingStreakLoading(isOnline);
    }
    const unsub = subscribeUserReadingLogs(
      uid,
      (logsMap) => {
        if (Object.keys(logsMap).length > 0 || isOnline) {
          setReadingLogsMap(logsMap);
          writeCachedReadingLogs(uid, logsMap);
        }
        setReadingStreakLoading(false);
      },
      () => {
        setReadingStreakLoading(false);
      }
    );
    return () => unsub();
  }, [authReady, user?.uid]);

  // Persist / flush pending reading seconds when the page hides or connectivity returns
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        void flushPendingReadingLog();
      }
    };
    const handlePageHide = () => {
      persistInMemoryPendingLog();
      void flushPendingReadingLog();
    };
    const handleOffline = () => {
      persistInMemoryPendingLog();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('offline', handleOffline);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('offline', handleOffline);
    };
  }, [flushPendingReadingLog, persistInMemoryPendingLog]);

  useEffect(() => {
    if (isOnline && user?.uid) {
      void flushPendingReadingLog();
    }
  }, [isOnline, user?.uid, flushPendingReadingLog]);

  const readingStreak = useMemo(() => computeReadingStreak(readingLogsMap), [readingLogsMap]);

  const totalSessionSeconds = useMemo(
    () => Object.values(sessionSecondsByBook).reduce((sum, sec) => sum + (sec || 0), 0),
    [sessionSecondsByBook]
  );

  const effectiveTodaySeconds = user
    ? Math.max(readingStreak.todaySeconds, totalSessionSeconds)
    : totalSessionSeconds;

  const effectiveGoalMinutes =
    typeof profile?.dailyReadingGoalMinutes === 'number' &&
    profile.dailyReadingGoalMinutes >= 5 &&
    profile.dailyReadingGoalMinutes <= 480
      ? profile.dailyReadingGoalMinutes
      : 15;

  // Sync reminder settings from Firestore profile (when logged in) or localStorage cache (guest/offline)
  useEffect(() => {
    const cached = readCachedDailyReminder(user?.uid);
    if (user && profile) {
      const resolved: DailyReminderSettings = {
        enabled:
          typeof profile.dailyReminderEnabled === 'boolean'
            ? profile.dailyReminderEnabled
            : cached.enabled,
        time: normalizeReminderTime(profile.dailyReminderTime || cached.time),
      };
      setReminderSettings(resolved);
      writeCachedDailyReminder(user.uid, resolved);
    } else {
      setReminderSettings(cached);
    }
    setNotificationPermission(getBrowserNotificationPermission());
  }, [user, profile?.uid, profile?.dailyReminderEnabled, profile?.dailyReminderTime]);

  const handleRequestReminderPermission = useCallback(async () => {
    const permission = await requestBrowserNotificationPermission();
    setNotificationPermission(permission);
    if (permission === 'granted') {
      showToast('Ogeysiisyada browser-ka waa la oggolaaday.');
    } else if (permission === 'denied') {
      showToast(
        'Browser-ku wuu diiday ogeysiiska tooska ah; xasuusinta gudaha website-ka ayaad weli heli doontaa.'
      );
    }
  }, [showToast]);

  const saveReminderSettings = useCallback(
    async (nextEnabled: boolean, nextTime: string) => {
      const cleanTime = normalizeReminderTime(nextTime);
      setReminderErrorMsg(null);
      setReminderSaving(true);
      try {
        if (nextEnabled && getBrowserNotificationPermission() === 'default') {
          const permission = await requestBrowserNotificationPermission();
          setNotificationPermission(permission);
        }

        if (user && profile) {
          const saved = await updateDailyReminderSettings(user.uid, nextEnabled, cleanTime);
          setReminderSettings(saved);
          writeCachedDailyReminder(user.uid, saved);
          showToast(
            saved.enabled
              ? `Xasuusinta maalinlaha ah waa la daaray (${saved.time}).`
              : 'Xasuusinta maalinlaha ah waa la damiyay.'
          );
        } else {
          const saved: DailyReminderSettings = { enabled: nextEnabled, time: cleanTime };
          setReminderSettings(saved);
          writeCachedDailyReminder(undefined, saved);
          showToast(
            saved.enabled
              ? `Xasuusinta maalinlaha ah waa la daaray (${saved.time}).`
              : 'Xasuusinta maalinlaha ah waa la damiyay.'
          );
        }
      } catch (err) {
        setReminderErrorMsg(
          err instanceof Error ? err.message : 'Xasuusinta maalinlaha ah lama kaydin karin.'
        );
      } finally {
        setReminderSaving(false);
      }
    },
    [user, profile, showToast]
  );

  const triggerDailyReminder = useCallback(
    async (isTest = false) => {
      if (isTest && getBrowserNotificationPermission() === 'default') {
        const perm = await requestBrowserNotificationPermission();
        setNotificationPermission(perm);
      }

      const todayMinutes = Math.floor(effectiveTodaySeconds / 60);
      const remainingMinutes = Math.max(0, effectiveGoalMinutes - todayMinutes);

      const title = isTest
        ? 'Tijaabada Xasuusinta Akhriska · maktabada.so'
        : 'Waqtigii Akhriska Maanta · maktabada.so';
      const body =
        remainingMinutes > 0
          ? `Waxaa kuu haray ${remainingMinutes} daqiiqo si aad u gaarto hadafkaaga maanta (${effectiveGoalMinutes} daqiiqo).${
              readingStreak.currentStreak > 0
                ? ` Ilaali ${readingStreak.currentStreak}-maalmood streak-kaaga!`
                : ''
            }`
          : `Hadafkaaga maanta (${effectiveGoalMinutes} daqiiqo) waad buuxisay! Waad sii akhrisan kartaa bogagga cusub.`;

      setDailyReminderBanner({ title, body });
      const nativeShown = await showDailyReadingBrowserNotification({
        title,
        body,
        tag: isTest ? `maktabada-reminder-test-${Date.now()}` : 'maktabada-daily-reading-reminder',
      });
      if (isTest) {
        showToast(
          nativeShown
            ? 'Ogeysiiska tijaabada waa la diray (Browser + Website).'
            : 'Ogeysiiska tijaabada waxaa laga muujiyay bogga sare ee website-ka.'
        );
      }
    },
    [
      effectiveTodaySeconds,
      effectiveGoalMinutes,
      readingStreak.currentStreak,
      showToast,
    ]
  );

  useEffect(() => {
    if (!authReady) return;

    const checkDailyReminder = () => {
      if (!reminderSettings.enabled) {
        setDailyReminderBanner(null);
        return;
      }

      const targetTime = normalizeReminderTime(reminderSettings.time);
      const goalCompleted = effectiveTodaySeconds >= effectiveGoalMinutes * 60;
      if (goalCompleted) {
        setDailyReminderBanner(null);
        return;
      }

      const todayKey = getLocalDateKey();
      const dismissedToday = getReminderDismissedDate(user?.uid) === todayKey;
      if (dismissedToday) {
        return;
      }

      const nowTime = getLocalTimeHHMM();
      if (nowTime < targetTime) {
        return;
      }

      const alreadySentToday = getLastReminderSentDate(user?.uid) === todayKey;
      if (!alreadySentToday) {
        markReminderSentDate(user?.uid, todayKey);
        void triggerDailyReminder(false);
      } else if (!dailyReminderBanner) {
        const remainingMinutes = Math.max(
          1,
          effectiveGoalMinutes - Math.floor(effectiveTodaySeconds / 60)
        );
        setDailyReminderBanner({
          title: 'Xasuusinta Akhriska Maanta · maktabada.so',
          body: `Waxaa kuu haray ${remainingMinutes} daqiiqo si aad u gaarto hadafkaaga maanta (${effectiveGoalMinutes} daqiiqo).`,
        });
      }
    };

    checkDailyReminder();
    const interval = window.setInterval(checkDailyReminder, 20000);
    return () => window.clearInterval(interval);
  }, [
    authReady,
    user?.uid,
    reminderSettings.enabled,
    reminderSettings.time,
    effectiveTodaySeconds,
    effectiveGoalMinutes,
    dailyReminderBanner,
    triggerDailyReminder,
  ]);

  const effectiveProgressMap = useMemo(() => {
    const merged: Record<string, ReadingProgress> = { ...offlineProgressMap };
    for (const [bookId, remote] of Object.entries(readingProgressMap)) {
      const local = merged[bookId];
      if (!local) {
        merged[bookId] = remote;
        continue;
      }
      const remoteMs = toTimestampMillis(remote.updatedAt) || toTimestampMillis(remote.createdAt);
      const localMs = toTimestampMillis(local.updatedAt) || toTimestampMillis(local.createdAt);
      merged[bookId] = remoteMs >= localMs ? remote : local;
    }
    return merged;
  }, [offlineProgressMap, readingProgressMap]);

  const offlineRecords = useMemo(
    () => Object.values(offlineBooksMap).sort((a, b) => b.savedAt - a.savedAt),
    [offlineBooksMap]
  );

  const totalOfflineBytes = useMemo(
    () => offlineRecords.reduce((sum, rec) => sum + (rec.sizeBytes || 0), 0),
    [offlineRecords]
  );

  // Prune offline-cached books when online Firestore confirms deletion, unpublishing, or revoked download permission
  useEffect(() => {
    if (!isOnline || !booksLoaded) return;
    const remoteById = new Map(realFirestoreBooks.map((b) => [b.id, b]));
    let nextMap: Record<string, OfflineBookRecord> | null = null;

    for (const rec of Object.values(offlineBooksMap)) {
      const remote = remoteById.get(rec.book.id);
      const shouldRemove =
        isStarterBook(rec.book) ||
        (remote
          ? !remote.allowDownload || (!remote.published && !isAdmin)
          : realFirestoreBooks.length > 0);
      if (shouldRemove) {
        nextMap = removeBookFromOffline(rec.book.id);
      }
    }

    if (nextMap) {
      setOfflineBooksMap(nextMap);
    }
  }, [isOnline, booksLoaded, realFirestoreBooks, offlineBooksMap, isAdmin]);

  // Show real Firestore books immediately (hydrated via instant localStorage cache until live snapshot arrives)
  const books: Book[] = useMemo(() => {
    const base =
      realFirestoreBooks.length > 0
        ? realFirestoreBooks
        : isOnline && booksLoaded
        ? []
        : cachedBooks;
    const byId = new Map<string, Book>();
    for (const b of base) {
      if (!isStarterBook(b)) {
        byId.set(b.id, b);
      }
    }
    for (const rec of offlineRecords) {
      if (!isStarterBook(rec.book)) {
        byId.set(rec.book.id, rec.book);
      }
    }
    return Array.from(byId.values());
  }, [realFirestoreBooks, cachedBooks, booksLoaded, offlineRecords, isOnline]);

  // Proactively pre-warm top visible books so the first tap opens PDFs near-instantaneously
  useEffect(() => {
    if (!isOnline || books.length === 0) return;
    const timer = window.setTimeout(() => {
      const candidates = books.slice(0, 2);
      for (const b of candidates) {
        prefetchBook(b);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [books, isOnline, prefetchBook]);

  // Deliver unseen admin announcements as native OS / PWA notifications (background, live, or upon reconnect)
  useEffect(() => {
    if (activeAnnouncements.length === 0) return;
    if (notificationPermission !== 'granted') return;

    const alreadyNotified = new Set(readOsNotifiedAnnouncementIds(user?.uid));
    const readSet = new Set(readAnnouncementIds);
    const pending = activeAnnouncements
      .filter((item) => !alreadyNotified.has(item.id) && !readSet.has(item.id))
      .slice(0, 3);

    if (pending.length === 0) return;

    markAnnouncementsOsNotified(
      user?.uid,
      pending.map((item) => item.id)
    );

    for (const item of pending) {
      void showAdminOsNotification(item, (clicked) => {
        handleMarkAnnouncementRead(clicked.id);
        if (clicked.bookId) {
          const target = books.find((b) => b.id === clicked.bookId);
          if (target) {
            openBookReader(target, 'read');
            return;
          }
        }
        setNotificationModalTab('inbox');
        setNotificationModalOpen(true);
      });
    }
  }, [
    activeAnnouncements,
    readAnnouncementIds,
    notificationPermission,
    user?.uid,
    books,
    handleMarkAnnouncementRead,
  ]);

  // Open linked book when arriving from an OS notification click (?openBook=... or SW postMessage)
  useEffect(() => {
    const targetBookId = pendingDeepLinkBookIdRef.current;
    if (!targetBookId || books.length === 0) return;
    const match = books.find((b) => b.id === targetBookId);
    if (match) {
      pendingDeepLinkBookIdRef.current = null;
      openBookReader(match, 'read');
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('openBook');
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
      } catch {
        // Ignore history restrictions
      }
    }
  }, [books]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const handleSwMessage = (event: MessageEvent) => {
      const data = event.data as
        | { type?: string; bookId?: string; announcementId?: string }
        | undefined;
      if (!data || data.type !== 'MAKTABADA_NOTIFICATION_CLICK') return;
      if (data.announcementId) {
        handleMarkAnnouncementRead(data.announcementId);
      }
      if (data.bookId) {
        const match = books.find((b) => b.id === data.bookId);
        if (match) {
          openBookReader(match, 'read');
        } else {
          pendingDeepLinkBookIdRef.current = data.bookId;
        }
      } else {
        setNotificationModalTab('inbox');
        setNotificationModalOpen(true);
      }
    };
    navigator.serviceWorker.addEventListener('message', handleSwMessage);
    return () => navigator.serviceWorker.removeEventListener('message', handleSwMessage);
  }, [books, handleMarkAnnouncementRead]);

  const activeBook = useMemo(
    () => (activeBookId ? books.find((b) => b.id === activeBookId) ?? null : null),
    [books, activeBookId]
  );

  const recentlyReadItems = useMemo<RecentlyReadItem[]>(() => {
    const items: RecentlyReadItem[] = [];
    for (const book of books) {
      const progress = effectiveProgressMap[book.id];
      const progressAt =
        toTimestampMillis(progress?.updatedAt) || toTimestampMillis(progress?.createdAt);
      const viewedAt = recentViewedMap[book.id] || 0;
      const lastActivityAt = Math.max(viewedAt, progressAt);
      if (lastActivityAt > 0) {
        items.push({ book, progress, lastActivityAt });
      }
    }
    return items.sort((a, b) => b.lastActivityAt - a.lastActivityAt).slice(0, 3);
  }, [books, effectiveProgressMap, recentViewedMap]);

  const categories = useMemo(() => {
    const unique = Array.from(new Set(books.map((b) => b.category).filter(Boolean)));
    return ['Dhammaan', ...unique];
  }, [books]);

  const favorites = profile?.favorites ?? [];

  const sectionBooks = useMemo(() => {
    return books.filter((book) => {
      if (section === 'favorites' && !favorites.includes(book.id)) {
        return false;
      }
      if (section === 'offline' && !offlineBooksMap[book.id]) {
        return false;
      }
      return true;
    });
  }, [books, section, favorites, offlineBooksMap]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { Dhammaan: sectionBooks.length };
    for (const book of sectionBooks) {
      if (book.category) {
        counts[book.category] = (counts[book.category] || 0) + 1;
      }
    }
    return counts;
  }, [sectionBooks]);

  const activeCategories = useMemo(
    () => selectedCategories.filter((cat) => categories.includes(cat)),
    [selectedCategories, categories]
  );

  const filteredBooks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sectionBooks.filter((book) => {
      if (activeCategories.length > 0 && !activeCategories.includes(book.category)) {
        return false;
      }
      if (!q) return true;
      return (
        book.title.toLowerCase().includes(q) ||
        book.author.toLowerCase().includes(q) ||
        book.category.toLowerCase().includes(q) ||
        book.description.toLowerCase().includes(q)
      );
    });
  }, [sectionBooks, activeCategories, searchQuery]);

  const handleToggleFavorite = async (bookId: string) => {
    if (!user || !profile) {
      setAuthModalOpen(true);
      showToast('Fadlan soo gal akoonkaaga si aad u kaydsato buugagga aad jeceshahay.');
      return;
    }
    const previousFavorites = favorites;
    const alreadyFav = previousFavorites.includes(bookId);
    const optimisticFavorites = alreadyFav
      ? previousFavorites.filter((id) => id !== bookId)
      : [...previousFavorites, bookId];

    // Optimistic update so Favorites feels instant online and offline
    setProfile((prev) => (prev ? { ...prev, favorites: optimisticFavorites } : prev));
    try {
      const { queuedOffline } = await toggleFavoriteBook(user.uid, previousFavorites, bookId);
      if (queuedOffline) {
        showToast(
          alreadyFav
            ? 'Buugga waa laga saaray (offline — wuxuu la waafajin doonaa marka khadku soo noqdo).'
            : 'Waxaa lagu daray Favorites (offline — wuxuu la waafajin doonaa marka khadku soo noqdo).'
        );
      } else {
        showToast(alreadyFav ? 'Buugga waa laga saaray kaydkaaga.' : 'Buugga waxaa lagu daray Favorites.');
      }
    } catch (err) {
      setProfile((prev) => (prev ? { ...prev, favorites: previousFavorites } : prev));
      showToast(`Favorites lama cusboonaysiin karin: ${extractErrorMessage(err)}`);
    }
  };

  const handleRateBook = async (bookId: string, rating: number) => {
    if (!user || !profile) {
      setAuthModalOpen(true);
      showToast('Fadlan soo gal akoonkaaga si aad u qiimayso buugagga.');
      return;
    }
    if (!isOnline) {
      showToast('Qiimaynta buugagga waxay u baahan tahay khad internet. Fadlan isku day marka aad online noqoto.');
      return;
    }
    if (realFirestoreBooks.length === 0) {
      showToast('Fadlan ku dar buugag Firestore si loo qiimeeyo.');
      return;
    }
    const previousRating = userRatings[bookId];
    setUserRatings((prev) => {
      const next = { ...prev, [bookId]: rating };
      writeCachedUserRatings(user.uid, next);
      return next;
    });
    setRatingBusyBookId(bookId);
    try {
      await rateBook(user.uid, bookId, rating);
      showToast(`Waad ku mahadsan tahay qiimayntaada (${rating}/5).`);
    } catch (err) {
      setUserRatings((prev) => {
        const next = { ...prev };
        if (previousRating !== undefined) {
          next[bookId] = previousRating;
        } else {
          delete next[bookId];
        }
        writeCachedUserRatings(user.uid, next);
        return next;
      });
      let msg = err instanceof Error ? err.message : String(err);
      try {
        const parsed = JSON.parse(msg) as { error?: string };
        if (parsed.error) msg = parsed.error;
      } catch {
        // Plain error message
      }
      showToast(`Qiimaynta lama kaydin karin: ${msg}`);
    } finally {
      setRatingBusyBookId(null);
    }
  };

  const handleSaveProgress = (
    bookId: string,
    next: { percentage: number; currentPage: number; totalPages: number }
  ) => {
    if (!isOnline || Boolean(offlineBooksMap[bookId]) || !user) {
      setOfflineProgressMap(saveOfflineProgress(user?.uid, bookId, next));
    }
    if (!user) return;

    // Update local state immediately for snappy UX
    setReadingProgressMap((prev) => ({
      ...prev,
      [bookId]: {
        userId: user.uid,
        bookId,
        percentage: next.percentage,
        currentPage: next.currentPage,
        totalPages: next.totalPages,
        createdAt: prev[bookId]?.createdAt ?? Date.now(),
        updatedAt: Date.now(),
      },
    }));

    // Persist to Firestore when online and the book document exists in Firestore
    if (isOnline && realFirestoreBooks.some((b) => b.id === bookId)) {
      void saveReadingProgress(user.uid, bookId, next).catch((err) => {
        console.error('Failed to save reading progress:', err);
      });
    }
  };

  const handleToggleOffline = async (book: Book) => {
    if (!book.allowDownload) {
      showToast('Buuggan waa Akhris Kaliya; looma oggola kaydinta Offline.');
      return;
    }

    if (offlineBooksMap[book.id]) {
      setOfflineBooksMap(removeBookFromOffline(book.id));
      showToast('Buugga waa laga saaray kaydka Offline.');
      return;
    }

    setOfflineBusyBookId(book.id);
    try {
      const nextMap = await saveBookForOffline(book);
      setOfflineBooksMap(nextMap);
      showToast('Buugga waa la kaydiyay — hadda waxaad ku akhrisan kartaa Offline (internet la\'aan).');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Buugga lama kaydin karin.');
    } finally {
      setOfflineBusyBookId(null);
    }
  };

  const handleClearAllOffline = () => {
    setOfflineBooksMap(clearAllOfflineBooks());
    showToast('Dhammaan buugagga kaydka Offline waa la tirtiray.');
  };

  const handleDeleteBook = async (bookId: string) => {
    try {
      await deleteBookRecord(bookId);
      setOfflineBooksMap(removeBookFromOffline(bookId));
      setConfirmDeleteId(null);
      showToast('Buugga waa la tirtiray.');
    } catch (err) {
      showToast(`Buugga lama tirtiri karin: ${extractErrorMessage(err)}`);
    }
  };

  const handleToggleDownloadable = async (book: Book) => {
    try {
      const nextAllow = !book.allowDownload;
      await toggleBookDownloadable(book.id, nextAllow);
      if (!nextAllow && offlineBooksMap[book.id]) {
        setOfflineBooksMap(removeBookFromOffline(book.id));
      }
      showToast(
        nextAllow
          ? 'Soo dejinta (Download) waa loo furay buuggan.'
          : 'Buuggan waxaa laga dhigay Akhris Kaliya.'
      );
    } catch (err) {
      showToast(`Oggolaanshaha download-ka lama beddeli karin: ${extractErrorMessage(err)}`);
    }
  };

  const handleLogout = async () => {
    try {
      await flushPendingReadingLog();
      const targetUid = user?.uid || profile?.uid;
      setUser(null);
      setProfile(null);
      setProfileDrawerOpen(false);
      await logoutUser(targetUid);
      if (section === 'admin') {
        handleSelectSection('library');
      }
      showToast('Waad ka baxday akoonkaaga.');
    } catch (err) {
      showToast(`Ka bixidda akoonka way fashilantay: ${extractErrorMessage(err)}`);
    }
  };

  const navItems: Array<{ id: AppSection; label: string }> = [
    { id: 'library', label: 'Maktabadda' },
    { id: 'favorites', label: 'Kaydkaaga' },
    {
      id: 'offline',
      label: offlineRecords.length > 0 ? `Offline (${offlineRecords.length})` : 'Offline',
    },
    ...(isAdmin ? [{ id: 'admin' as AppSection, label: 'Admin Panel' }] : []),
  ];

  const downloadableCount = books.filter((b) => b.allowDownload).length;

  return (
    <div className="min-h-screen flex flex-col bg-[#F8F6F1] dark:bg-[#111110] text-[#1C1917] dark:text-[#F5F2EB] transition-colors">
      {/* Top Bar Contract: 1 row, 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 bg-[#F8F6F1]/92 dark:bg-[#111110]/92 backdrop-blur-md border-b border-[#E5E0D5] dark:border-[#2E2C29] shadow-[0_1px_2px_rgba(28,25,23,0.03)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.2)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 sm:h-[72px] flex items-center justify-between gap-4 lg:gap-8">
          {/* Zone 1: Brand crest logo + serif wordmark */}
          <button
            type="button"
            onClick={() => handleSelectSection('library')}
            aria-label="Ku noqo bogga hore ee maktabada.so"
            className="group inline-flex items-center whitespace-nowrap shrink-0 rounded-xl py-1 pr-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F8F6F1] dark:focus-visible:ring-offset-[#111110]"
          >
            <BrandLogo />
          </button>

          {/* Zone 2: Concise single-line editorial nav links */}
          <nav
            aria-label="Bogagga muhiimka ah"
            className="hidden md:flex items-center gap-6 lg:gap-7 text-sm font-medium"
          >
            {navItems.map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectSection(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative py-2 transition-colors whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D] rounded ${
                    active
                      ? 'text-[#14532D] dark:text-[#4ADE80] font-semibold'
                      : 'text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F2EB]'
                  }`}
                >
                  <span>{item.label}</span>
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-x-0 -bottom-0.5 h-[2px] rounded-full transition-opacity duration-200 ${
                      active
                        ? 'bg-[#14532D] dark:bg-[#4ADE80] opacity-100'
                        : 'bg-transparent opacity-0'
                    }`}
                  />
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Precision-aligned h-10 utility controls & primary action */}
          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />

            <button
              type="button"
              onClick={() => {
                setNotificationPermission(getBrowserNotificationPermission());
                setNotificationModalTab(
                  unreadAnnouncements.length > 0 ? 'inbox' : undefined
                );
                setNotificationModalOpen(true);
              }}
              aria-label={
                unreadAnnouncements.length > 0
                  ? `Ogeysiisyada (${unreadAnnouncements.length} aan la akhrin)`
                  : 'Ogeysiisyada iyo Xasuusinta Maalinlaha ah'
              }
              title="Ogeysiisyada & Xasuusinta"
              className={`relative inline-flex items-center justify-center gap-1.5 h-10 px-3 text-xs font-medium rounded-xl border transition-colors whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D] ${
                unreadAnnouncements.length > 0 || reminderSettings.enabled
                  ? 'bg-[#14532D]/10 dark:bg-[#15803D]/20 border-[#14532D]/30 dark:border-[#22C55E]/40 text-[#14532D] dark:text-[#4ADE80] hover:bg-[#14532D]/15 dark:hover:bg-[#15803D]/30'
                  : 'bg-white dark:bg-[#1C1B19] border-[#D6CEBE] dark:border-[#383531] text-[#57534E] dark:text-[#D6D3CD] hover:text-[#1C1917] dark:hover:text-[#F5F2EB] hover:bg-[#EFECE5] dark:hover:bg-[#292724]'
              }`}
            >
              {unreadAnnouncements.length > 0 || reminderSettings.enabled ? (
                <BellRing className="w-4 h-4 shrink-0" />
              ) : (
                <Bell className="w-4 h-4 shrink-0" />
              )}
              <span className="hidden xl:inline font-mono tabular-nums">
                {unreadAnnouncements.length > 0
                  ? `${unreadAnnouncements.length} Cusub`
                  : reminderSettings.enabled
                  ? reminderSettings.time
                  : 'Ogeysiis'}
              </span>
              {unreadAnnouncements.length > 0 && (
                <span className="xl:hidden font-mono tabular-nums text-[11px] font-semibold">
                  {unreadAnnouncements.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleSetReaderDarkMode()}
              aria-pressed={readerDarkMode}
              aria-label={
                readerDarkMode
                  ? 'Demi Dark Mode-ka bogga'
                  : 'Shid Dark Mode-ka bogga'
              }
              title={readerDarkMode ? 'Qaabka Iftiin (Light Mode)' : 'Qaabka Madow (Dark Mode)'}
              className={`inline-flex items-center justify-center gap-1.5 h-10 px-3 text-xs font-medium rounded-xl border transition-colors whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D] ${
                readerDarkMode
                  ? 'bg-[#242320] border-[#383531] text-[#F5F2EB] hover:bg-[#2E2C29]'
                  : 'bg-white border-[#D6CEBE] text-[#57534E] hover:text-[#1C1917] hover:bg-[#EFECE5]'
              }`}
            >
              {readerDarkMode ? (
                <Sun className="w-4 h-4 text-[#FBBF24] shrink-0" />
              ) : (
                <Moon className="w-4 h-4 shrink-0" />
              )}
              <span className="hidden xl:inline">
                {readerDarkMode ? 'Light' : 'Dark'}
              </span>
            </button>

            {!authReady && !hasAccountSession ? (
              <div
                aria-hidden="true"
                className="h-10 w-24 rounded-xl bg-[#EFECE5] dark:bg-[#1C1B19] border border-[#E5E0D5] dark:border-[#2E2C29] animate-pulse shrink-0"
              />
            ) : hasAccountSession ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    void flushPendingReadingLog();
                    setProfileDrawerOpen(true);
                  }}
                  aria-label="Fur bogga akoonkaaga (Profile)"
                  className="inline-flex items-center gap-2 h-10 pl-1.5 pr-3 text-xs font-medium border border-[#D6CEBE] dark:border-[#383531] bg-white dark:bg-[#1C1B19] text-[#1C1917] dark:text-[#F5F2EB] rounded-xl hover:bg-[#EFECE5] dark:hover:bg-[#292724] transition-colors whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D]"
                >
                  <UserAvatar
                    src={profile?.avatarUrl || user?.photoURL}
                    name={profile?.name || user?.displayName || 'Akhriste'}
                    sizeClass="w-7 h-7"
                    textClass="text-[10px]"
                  />
                  <span className="max-w-[96px] truncate hidden sm:inline">
                    {profile?.name || user?.displayName || 'Akoonka'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleLogout}
                  aria-label="Ka bax akoonka"
                  title="Ka Bax"
                  className="inline-flex items-center justify-center gap-1.5 h-10 px-3 text-xs font-medium border border-[#D6CEBE] dark:border-[#383531] bg-white dark:bg-[#1C1B19] text-[#57534E] dark:text-[#D6D3CD] hover:text-[#991B1B] dark:hover:text-[#FCA5A5] rounded-xl hover:bg-[#EFECE5] dark:hover:bg-[#292724] transition-colors whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D]"
                >
                  <LogOut className="w-4 h-4 shrink-0" />
                  <span className="hidden lg:inline">Ka Bax</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="inline-flex items-center justify-center gap-2 h-10 px-4 text-xs font-semibold bg-[#14532D] dark:bg-[#15803D] text-white rounded-xl hover:bg-[#0F3F22] dark:hover:bg-[#166534] shadow-xs transition-colors whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D]"
              >
                <LogIn className="w-3.5 h-3.5 shrink-0" />
                <span>Soo Gal</span>
              </button>
            )}
          </div>
        </div>

        {/* Mobile navigation row */}
        <nav
          aria-label="Menu-ga taleefanka"
          className="md:hidden border-t border-[#EFECE5] dark:border-[#2E2C29] px-4 py-1.5 flex items-center gap-5 overflow-x-auto text-xs font-medium"
        >
          {navItems.map((item) => {
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectSection(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`py-1.5 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                  active
                    ? 'border-[#14532D] dark:border-[#4ADE80] text-[#14532D] dark:text-[#4ADE80] font-semibold'
                    : 'border-transparent text-[#57534E] dark:text-[#A8A29E]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {!isOnline && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-5">
            <div
              role="status"
              className="bg-white dark:bg-[#1C1B19] border border-[#D6CEBE] dark:border-[#383531] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5 text-xs sm:text-sm text-[#1C1917] dark:text-[#F5F2EB]">
                <WifiOff className="w-4 h-4 text-[#9A3412] dark:text-[#FB923C] shrink-0" />
                <span>
                  Internet ma jiro (Offline). Waxaad akhrisan kartaa{' '}
                  <strong className="font-mono tabular-nums">{offlineRecords.length}</strong> buug oo ku kaydsan localStorage.
                </span>
              </div>
              {section !== 'offline' && (
                <button
                  type="button"
                  onClick={() => handleSelectSection('offline')}
                  className="px-3 py-1.5 text-xs font-medium bg-[#14532D] dark:bg-[#15803D] text-white rounded-lg hover:bg-[#0F3F22] dark:hover:bg-[#166534] transition-colors whitespace-nowrap shrink-0"
                >
                  Eeg Kaydka Offline
                </button>
              )}
            </div>
          </div>
        )}

        {latestUnreadAnnouncement && (() => {
          const isImportant = latestUnreadAnnouncement.priority === 'important';
          const linkedBook = latestUnreadAnnouncement.bookId
            ? books.find((b) => b.id === latestUnreadAnnouncement.bookId)
            : undefined;
          return (
            <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-4">
              <div
                role="status"
                aria-live={isImportant ? 'assertive' : 'polite'}
                className={`rounded-xl px-4 py-3 border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  isImportant
                    ? 'bg-[#FFF7ED] dark:bg-[#2C1A12] border-[#FDBA74] dark:border-[#9A3412]'
                    : 'bg-white dark:bg-[#1C1B19] border-[#14532D]/35 dark:border-[#22C55E]/35'
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={`w-8 h-8 rounded-lg text-white flex items-center justify-center shrink-0 mt-0.5 ${
                      isImportant
                        ? 'bg-[#9A3412] dark:bg-[#C2410C]'
                        : 'bg-[#14532D] dark:bg-[#15803D]'
                    }`}
                  >
                    {isImportant ? (
                      <AlertTriangle className="w-4 h-4" />
                    ) : (
                      <Megaphone className="w-4 h-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#78716C] dark:text-[#A8A29E]">
                      <span
                        className={`font-semibold ${
                          isImportant
                            ? 'text-[#9A3412] dark:text-[#FB923C]'
                            : 'text-[#14532D] dark:text-[#4ADE80]'
                        }`}
                      >
                        {isImportant ? 'Ogeysiis Muhiim ah' : 'Ogeysiis Maamulka'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatAnnouncementTimestamp(latestUnreadAnnouncement.createdAt)}
                      </span>
                      {!isOnline && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Kaydsan (Offline)</span>
                        </>
                      )}
                    </div>
                    <p className="text-sm font-semibold text-[#1C1917] dark:text-[#F5F2EB] leading-snug mt-0.5">
                      {latestUnreadAnnouncement.title}
                    </p>
                    <p className="text-xs sm:text-sm text-[#44403C] dark:text-[#D6D3CD] mt-0.5 line-clamp-2 whitespace-pre-wrap">
                      {latestUnreadAnnouncement.body}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {linkedBook && (
                    <button
                      type="button"
                      onClick={() => {
                        handleMarkAnnouncementRead(latestUnreadAnnouncement.id);
                        openBookReader(linkedBook, 'read');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#14532D] dark:bg-[#15803D] text-white rounded-lg hover:bg-[#0F3F22] dark:hover:bg-[#166534] transition-colors whitespace-nowrap"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>Akhri Buugga</span>
                    </button>
                  )}
                  {notificationPermission === 'default' && (
                    <button
                      type="button"
                      onClick={() => void handleRequestReminderPermission()}
                      className="px-2.5 py-1.5 text-xs font-medium border border-[#D6CEBE] dark:border-[#383531] text-[#1C1917] dark:text-[#F5F2EB] rounded-lg hover:bg-[#EFECE5] dark:hover:bg-[#292724] transition-colors whitespace-nowrap"
                    >
                      Oggolow Dibadda
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setNotificationModalTab('inbox');
                      setNotificationModalOpen(true);
                    }}
                    className="px-2.5 py-1.5 text-xs font-medium text-[#14532D] dark:text-[#4ADE80] hover:underline whitespace-nowrap"
                  >
                    {unreadAnnouncements.length > 1
                      ? `Eeg Dhammaan (${unreadAnnouncements.length})`
                      : 'Faahfaahin'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMarkAnnouncementRead(latestUnreadAnnouncement.id)}
                    aria-label="Xir ogeysiiska"
                    className="p-1.5 rounded-lg text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F2EB] hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {dailyReminderBanner && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-5">
            <div
              role="status"
              className="bg-[#14532D]/[0.06] dark:bg-[#15803D]/15 border border-[#14532D]/25 dark:border-[#22C55E]/30 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-start sm:items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-[#14532D] dark:bg-[#15803D] text-white flex items-center justify-center shrink-0">
                  <BellRing className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#14532D] dark:text-[#4ADE80]">
                    {dailyReminderBanner.title}
                  </p>
                  <p className="text-xs sm:text-sm text-[#1C1917] dark:text-[#F5F2EB]">
                    {dailyReminderBanner.body}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const latestBook = recentlyReadItems[0]?.book || filteredBooks[0] || books[0];
                    setDailyReminderBanner(null);
                    markReminderDismissedDate(user?.uid, getLocalDateKey());
                    if (latestBook) {
                      openBookReader(latestBook, 'read');
                    }
                  }}
                  className="px-3 py-1.5 text-xs font-medium bg-[#14532D] dark:bg-[#15803D] text-white rounded-lg hover:bg-[#0F3F22] dark:hover:bg-[#166534] transition-colors whitespace-nowrap"
                >
                  Akhri Hadda
                </button>
                <button
                  type="button"
                  onClick={() => {
                    markReminderDismissedDate(user?.uid, getLocalDateKey());
                    setDailyReminderBanner(null);
                  }}
                  aria-label="Xir xasuusinta maanta"
                  className="p-1.5 rounded-lg text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F2EB] hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        {section === 'library' && (
          <>
            <section
              aria-label="Hordhaca Maktabadda"
              className="max-w-7xl mx-auto px-4 sm:px-6 pt-4 sm:pt-6 pb-3"
            >
              <div className="bg-white dark:bg-[#1C1B19] border border-[#E5E0D5] dark:border-[#2E2C29] rounded-2xl overflow-hidden shadow-[0_1px_3px_rgba(28,25,23,0.04)] dark:shadow-[0_1px_3px_rgba(0,0,0,0.25)]">
                <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
                  {/* Left: Editorial Intro, Actions & Compact Stats */}
                  <div className="lg:col-span-7 p-5 sm:p-7 flex flex-col justify-between gap-5">
                    <div>
                      <p className="text-xs font-medium text-[#14532D] dark:text-[#4ADE80] tracking-wide mb-2">
                        Maktabadda Dhijitaalka ah · Af-Soomaali
                      </p>
                      <h1 className="font-serif text-2xl sm:text-3xl lg:text-[2.15rem] font-semibold text-[#1C1917] dark:text-[#F5F2EB] leading-[1.16] tracking-tight max-w-xl">
                        Aqoon la wadaago oo meel kasta laga akhriyo.
                      </h1>
                      <p className="mt-2.5 text-sm sm:text-[15px] leading-relaxed text-[#57534E] dark:text-[#A8A29E] max-w-2xl">
                        Ka hel buugag cilmi ah, suugaan, taariikh, iyo qoraallo casri ah oo Af-Soomaali ah. Ku akhriso qaabka Light, Sepia, ama Dark, kaydso kuwaad jeceshahay, ama soo dejiso buugagga furan.
                      </p>

                      <div className="mt-4 flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            document
                              .getElementById('catalog')
                              ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                          }}
                          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold bg-[#14532D] dark:bg-[#15803D] text-white rounded-xl hover:bg-[#0F3F22] dark:hover:bg-[#166534] transition-colors whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D]"
                        >
                          <BookOpen className="w-4 h-4 shrink-0" />
                          <span>Eeg Buugagga</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            if (user && profile) {
                              void flushPendingReadingLog();
                              setProfileDrawerOpen(true);
                            } else {
                              setAuthModalOpen(true);
                            }
                          }}
                          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium bg-[#F8F6F1] dark:bg-[#242320] text-[#1C1917] dark:text-[#F5F2EB] border border-[#D6CEBE] dark:border-[#383531] rounded-xl hover:bg-[#EFECE5] dark:hover:bg-[#2E2C29] transition-colors whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D]"
                        >
                          <Heart className="w-4 h-4 text-[#14532D] dark:text-[#4ADE80] shrink-0" />
                          <span className="tabular-nums">
                            {user
                              ? `Eeg Akoonkaaga (${favorites.length} Favorites)`
                              : 'Eeg Akoonkaaga (Favorites)'}
                          </span>
                        </button>
                      </div>
                    </div>

                    {/* Unified Inline Metrics Row */}
                    <div className="grid grid-cols-3 gap-3 sm:gap-6 pt-4 border-t border-[#E5E0D5] dark:border-[#2E2C29]">
                      <div>
                        <p className="font-mono tabular-nums text-xl sm:text-2xl font-semibold text-[#1C1917] dark:text-[#F5F2EB] leading-none">
                          {books.length}
                        </p>
                        <p className="mt-1.5 text-[11px] sm:text-xs text-[#78716C] dark:text-[#A8A29E]">
                          Buugag Diyaar ah
                        </p>
                      </div>

                      <div>
                        <p className="font-mono tabular-nums text-xl sm:text-2xl font-semibold text-[#1C1917] dark:text-[#F5F2EB] leading-none">
                          {Math.max(0, categories.length - 1)}
                        </p>
                        <p className="mt-1.5 text-[11px] sm:text-xs text-[#78716C] dark:text-[#A8A29E]">
                          Qaybood
                        </p>
                      </div>

                      <div>
                        <p className="font-mono tabular-nums text-xl sm:text-2xl font-semibold text-[#14532D] dark:text-[#4ADE80] leading-none">
                          {downloadableCount}
                        </p>
                        <p className="mt-1.5 text-[11px] sm:text-xs text-[#78716C] dark:text-[#A8A29E]">
                          Soo Dejin Furan
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Right: Reading Room Visual */}
                  <div className="lg:col-span-5 relative h-44 sm:h-52 lg:h-auto lg:min-h-full bg-[#EFECE5] dark:bg-[#171614] border-t lg:border-t-0 lg:border-l border-[#E5E0D5] dark:border-[#2E2C29] overflow-hidden">
                    <img
                      src={heroLibrarySanctuaryUrl}
                      alt="Qolka akhriska ee maktabada.so"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover object-center lg:absolute lg:inset-0"
                    />
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent"
                    />
                    <div className="absolute inset-x-0 bottom-0 p-4 sm:p-5 flex items-end justify-between gap-3">
                      <p className="font-serif text-sm sm:text-base font-medium text-white drop-shadow-sm">
                        Qolka akhriska ee maktabada.so
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            <RecentlyRead
              items={recentlyReadItems}
              sessionSecondsByBook={sessionSecondsByBook}
              preferStyledCover={coverDisplayMode === 'styled'}
              onResume={(b) => openBookReader(b, 'read')}
            />
          </>
        )}

        {(section === 'library' || section === 'favorites' || section === 'offline') && (
          <section id="catalog" className="max-w-7xl mx-auto px-4 sm:px-6 pb-10 pt-3">
            {/* Workspace Status & Filter Toolbar */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-4 mb-5 border-b border-[#E5E0D5] dark:border-[#2E2C29]">
              <div>
                <h2 className="font-serif text-2xl font-semibold text-[#1C1917] dark:text-[#F5F2EB]">
                  {section === 'favorites'
                    ? 'Buugagga Aad Jeceshahay (Favorites)'
                    : section === 'offline'
                    ? "Kaydka Offline (Akhris Internet La'aan)"
                    : 'Diiwaanka Buugagga'}
                </h2>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#78716C] dark:text-[#A8A29E] mt-1">
                  {section === 'offline' ? (
                    <>
                      <span className="font-mono tabular-nums">
                        {offlineRecords.length} Buug Kaydsan
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatOfflineBytes(totalOfflineBytes)} localStorage
                      </span>
                      {offlineRecords.length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <button
                            type="button"
                            onClick={handleClearAllOffline}
                            className="inline-flex items-center gap-1 text-[#991B1B] dark:text-[#FCA5A5] hover:underline"
                          >
                            <Trash2 className="w-3 h-3" />
                            Nadiifi Dhammaan
                          </button>
                        </>
                      )}
                    </>
                  ) : user || profile ? (
                    <>
                      <span>
                        Akoonka:{' '}
                        <button
                          type="button"
                          onClick={() => setProfileDrawerOpen(true)}
                          className="font-medium text-[#1C1917] dark:text-[#F5F2EB] hover:underline"
                        >
                          {profile?.name || user?.displayName || user?.email?.split('@')[0] || 'Akhriste'}
                        </button>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Doorka:{' '}
                        <strong className="font-medium text-[#14532D] dark:text-[#4ADE80]">
                          {profile?.role === 'admin' ? 'Admin (Maamule)' : 'Reader (Akhriste)'}
                        </strong>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {favorites.length} Favorites
                      </span>
                      <span aria-hidden="true">·</span>
                      <button
                        type="button"
                        onClick={() => setNotificationModalOpen(true)}
                        className="inline-flex items-center gap-1 font-medium text-[#14532D] dark:text-[#4ADE80] hover:underline"
                      >
                        <BellRing className="w-3 h-3" />
                        <span>
                          {reminderSettings.enabled
                            ? `Xasuusin: ${reminderSettings.time}`
                            : 'Daar Xasuusinta Maalinlaha'}
                        </span>
                      </button>
                    </>
                  ) : (
                    <>
                      <span>
                        Soo gal akoonkaaga si aad u kaydsato Favorites oo aad u hesho khibrad buuxda.
                      </span>
                      <span aria-hidden="true">·</span>
                      <button
                        type="button"
                        onClick={() => setNotificationModalOpen(true)}
                        className="inline-flex items-center gap-1 font-medium text-[#14532D] dark:text-[#4ADE80] hover:underline"
                      >
                        <BellRing className="w-3 h-3" />
                        <span>
                          {reminderSettings.enabled
                            ? `Xasuusinta Maalinlaha: ${reminderSettings.time}`
                            : 'Deji Xasuusinta Maalinlaha ah'}
                        </span>
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Search Input */}
              <div className="relative w-full md:w-80">
                <Search className="w-4 h-4 text-[#78716C] dark:text-[#A8A29E] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Raadi buug, qoraa, ama qayb..."
                  aria-label="Raadi buugagga"
                  className="w-full pl-10 pr-4 py-2.5 bg-white dark:bg-[#1C1B19] border border-[#D6CEBE] dark:border-[#383531] rounded-lg text-sm text-[#1C1917] dark:text-[#F5F2EB] placeholder:text-[#A8A29E] dark:placeholder:text-[#78716C] focus:outline-none focus:ring-2 focus:ring-[#14532D]/30 focus:border-[#14532D]"
                />
              </div>
            </div>

            {/* Category Multi-Select Filter Buttons & Cover Mode Toggle */}
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-6">
              <div
                role="group"
                aria-label="Shaandhaynta qaybaha buugagga (waxaad dooran kartaa in ka badan hal qayb)"
                className="flex flex-wrap items-center gap-2"
              >
                {categories.map((cat) => {
                  const isAll = cat === 'Dhammaan';
                  const isSelected = isAll
                    ? activeCategories.length === 0
                    : activeCategories.includes(cat);
                  const count = categoryCounts[cat] ?? 0;

                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => toggleCategoryFilter(cat)}
                      aria-pressed={isSelected}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                        isSelected
                          ? 'bg-[#14532D] dark:bg-[#15803D] border-[#14532D] dark:border-[#15803D] text-white'
                          : 'bg-white dark:bg-[#1C1B19] border-[#E5E0D5] dark:border-[#2E2C29] text-[#57534E] dark:text-[#D6D3CD] hover:text-[#1C1917] dark:hover:text-[#F5F2EB] hover:border-[#D6CEBE] dark:hover:border-[#4A4640]'
                      }`}
                    >
                      {!isAll && isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                      <span>{cat}</span>
                      <span
                        className={`font-mono tabular-nums text-[11px] ${
                          isSelected
                            ? 'text-white/80'
                            : 'text-[#78716C] dark:text-[#A8A29E]'
                        }`}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}

                {activeCategories.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedCategories([])}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-dashed border-[#D6CEBE] dark:border-[#4A4640] text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F2EB] hover:bg-[#EFECE5]/60 dark:hover:bg-[#242320] transition-colors whitespace-nowrap shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Nadiifi ({activeCategories.length})</span>
                  </button>
                )}
              </div>

              <div
                role="group"
                aria-label="Qaabka jaldiga buugagga"
                className="inline-flex items-center gap-1 p-1 bg-[#EFECE5] dark:bg-[#1C1B19] border border-[#E5E0D5] dark:border-[#2E2C29] rounded-lg self-start sm:self-auto shrink-0"
              >
                <button
                  type="button"
                  onClick={() => setCoverDisplayMode('image')}
                  aria-pressed={coverDisplayMode === 'image'}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    coverDisplayMode === 'image'
                      ? 'bg-white dark:bg-[#292724] text-[#1C1917] dark:text-[#F5F2EB] shadow-sm'
                      : 'text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F2EB]'
                  }`}
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>Sawirro</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCoverDisplayMode('styled')}
                  aria-pressed={coverDisplayMode === 'styled'}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    coverDisplayMode === 'styled'
                      ? 'bg-white dark:bg-[#292724] text-[#1C1917] dark:text-[#F5F2EB] shadow-sm'
                      : 'text-[#57534E] dark:text-[#A8A29E] hover:text-[#1C1917] dark:hover:text-[#F5F2EB]'
                  }`}
                >
                  <Palette className="w-3.5 h-3.5" />
                  <span>Midabbo &amp; Frame</span>
                </button>
              </div>
            </div>

            {/* Inline Delete Confirmation Banner (replaces window.confirm) */}
            {confirmDeleteId && (
              <div className="mb-6 p-4 bg-[#FEF2F2] dark:bg-[#451A1A]/40 border border-[#FECACA] dark:border-[#7F1D1D] rounded-xl flex flex-wrap items-center justify-between gap-4">
                <p className="text-sm text-[#991B1B] dark:text-[#FCA5A5]">
                  Ma hubtaa inaad tirtirayso buuggan maktabadda? Tallaabadan dib loogama noqon karo.
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(null)}
                    className="px-3 py-1.5 text-xs font-medium bg-white dark:bg-[#1C1B19] border border-[#E5E0D5] dark:border-[#383531] rounded-lg text-[#1C1917] dark:text-[#F5F2EB]"
                  >
                    Jooji
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteBook(confirmDeleteId)}
                    className="px-3 py-1.5 text-xs font-medium bg-[#991B1B] text-white rounded-lg hover:bg-[#7F1D1D]"
                  >
                    Haa, Tirtir
                  </button>
                </div>
              </div>
            )}

            {/* Books Grid */}
            {section === 'favorites' && !hasAccountSession ? (
              <div className="bg-white dark:bg-[#1C1B19] border border-[#E5E0D5] dark:border-[#2E2C29] rounded-xl p-12 text-center">
                <Heart className="w-8 h-8 text-[#78716C] dark:text-[#A8A29E] mx-auto mb-3" />
                <h3 className="font-serif text-xl font-semibold text-[#1C1917] dark:text-[#F5F2EB] mb-2">
                  Soo Gal Si Aad U Aragto Kaydkaaga
                </h3>
                <p className="text-sm text-[#57534E] dark:text-[#A8A29E] max-w-md mx-auto mb-6">
                  Markaad soo gasho akoonkaaga, buugagga aad calaamadaysato (Favorites) waxay si toos ah ugu kaydsamayaan akoonkaaga Firebase.
                </p>
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(true)}
                  className="px-5 py-2.5 text-sm font-medium bg-[#14532D] dark:bg-[#15803D] text-white rounded-lg hover:bg-[#0F3F22] dark:hover:bg-[#166534]"
                >
                  Soo Gal Hadda
                </button>
              </div>
            ) : filteredBooks.length === 0 ? (
              <div className="bg-white dark:bg-[#1C1B19] border border-[#E5E0D5] dark:border-[#2E2C29] rounded-xl p-12 text-center">
                {section === 'offline' ? (
                  <HardDriveDownload className="w-8 h-8 text-[#78716C] dark:text-[#A8A29E] mx-auto mb-3" />
                ) : (
                  <BookOpen className="w-8 h-8 text-[#78716C] dark:text-[#A8A29E] mx-auto mb-3" />
                )}
                <h3 className="font-serif text-xl font-semibold text-[#1C1917] dark:text-[#F5F2EB] mb-2">
                  {section === 'offline' ? 'Kaydka Offline Waa Madhan Yahay' : 'Buug Lagama Helin'}
                </h3>
                <p className="text-sm text-[#57534E] dark:text-[#A8A29E] max-w-md mx-auto mb-5">
                  {section === 'favorites'
                    ? 'Weli wax buug ah kuma aadan darin Favorites. Guji calaamadda wadnaha ee buugagga si aad halkan ugu kaydsato.'
                    : section === 'offline'
                    ? 'Guji badhanka "Kaydi Offline" ee buug kasta oo leh Soo Dejin Furan si uu ugu kaydsamo localStorage oo aad u akhrido internet la\'aan.'
                    : 'Wax buug ah oo u dhigma raadintaada lama helin. Isku day erey kale ama dooro "Dhammaan".'}
                </p>
                {section === 'offline' && sectionBooks.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => handleSelectSection('library')}
                    className="px-4 py-2 text-xs font-medium bg-[#14532D] dark:bg-[#15803D] text-white rounded-lg hover:bg-[#0F3F22] dark:hover:bg-[#166534] transition-colors"
                  >
                    U Gudub Maktabadda
                  </button>
                ) : (activeCategories.length > 0 || searchQuery.trim().length > 0) ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCategories([]);
                      setSearchQuery('');
                    }}
                    className="px-4 py-2 text-xs font-medium bg-[#14532D] dark:bg-[#15803D] text-white rounded-lg hover:bg-[#0F3F22] dark:hover:bg-[#166534] transition-colors"
                  >
                    Nadiifi Shaandhaynta
                  </button>
                ) : null}
              </div>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-5">
                {filteredBooks.map((book) => (
                  <BookCard
                    key={book.id}
                    book={book}
                    isFavorite={favorites.includes(book.id)}
                    isAdmin={isAdmin}
                    preferStyledCover={coverDisplayMode === 'styled'}
                    isOfflineSaved={Boolean(offlineBooksMap[book.id])}
                    offlineBusy={offlineBusyBookId === book.id}
                    isOnline={isOnline}
                    userRating={userRatings[book.id] || 0}
                    ratingBusy={ratingBusyBookId === book.id}
                    progress={effectiveProgressMap[book.id]}
                    sessionMinutes={Math.floor((sessionSecondsByBook[book.id] || 0) / 60)}
                    onRead={(b) => openBookReader(b, 'read')}
                    onPrefetch={prefetchBook}
                    onOpenComments={(b) => openBookReader(b, 'comments')}
                    onToggleFavorite={handleToggleFavorite}
                    onToggleOffline={handleToggleOffline}
                    onRate={handleRateBook}
                    onDelete={(id) => setConfirmDeleteId(id)}
                    onToggleDownloadable={handleToggleDownloadable}
                    onNotify={showToast}
                  />
                ))}
              </div>
            )}
          </section>
        )}

        {section === 'admin' && isAdmin && user && (
          <AdminPanel
            adminUid={user.uid}
            adminName={profile?.name || user.displayName || 'Maamulka maktabada.so'}
            books={books}
            announcements={allAnnouncements}
            firestoreBooksCount={realFirestoreBooks.length}
            existingCategories={categories.filter((c) => c !== 'Dhammaan')}
            onOpenBook={(b, tab = 'read') => openBookReader(b, tab)}
            onNotify={showToast}
          />
        )}
      </main>

      {/* Clean Editorial Footer */}
      <footer className="border-t border-[#E5E0D5] dark:border-[#2E2C29] bg-white dark:bg-[#1C1B19]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#78716C] dark:text-[#A8A29E]">
          <p className="font-serif text-sm text-[#1C1917] dark:text-[#F5F2EB]">maktabada.so</p>
          <p>Maktabadda Dhijitaalka ah · Af-Soomaali</p>
        </div>
      </footer>

      {/* Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-40 max-w-sm bg-[#1C1917] dark:bg-[#292724] text-[#F8F6F1] text-xs px-4 py-3 rounded-lg shadow-lg border border-white/10"
        >
          {toastMessage}
        </div>
      )}

      {/* Modals & Drawers */}
      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={() => {
          openProfileOnAuthRef.current = true;
          if (user && profile) {
            setProfileDrawerOpen(true);
            openProfileOnAuthRef.current = false;
          }
        }}
      />

      <ProfileDrawer
        open={profileDrawerOpen}
        profile={profile}
        googlePhotoUrl={user?.photoURL || undefined}
        books={books}
        readingProgressMap={effectiveProgressMap}
        sessionSecondsByBook={sessionSecondsByBook}
        readingStreak={readingStreak}
        readingStreakLoading={readingStreakLoading}
        userRatings={userRatings}
        onClose={() => setProfileDrawerOpen(false)}
        onOpenBook={(b) => openBookReader(b, 'read')}
        onToggleFavorite={handleToggleFavorite}
        onOpenAdminPanel={isAdmin ? () => handleSelectSection('admin') : undefined}
        onTestDailyReminder={() => {
          void triggerDailyReminder(true);
        }}
        onReminderSettingsChange={(saved) => setReminderSettings(saved)}
        onLogout={handleLogout}
        onNotify={showToast}
      />

      <DailyNotificationModal
        open={notificationModalOpen}
        initialTab={notificationModalTab}
        isOnline={isOnline}
        enabled={reminderSettings.enabled}
        time={reminderSettings.time}
        goalMinutes={effectiveGoalMinutes}
        todaySeconds={effectiveTodaySeconds}
        currentStreak={readingStreak.currentStreak}
        isLoggedIn={Boolean(user && profile)}
        saving={reminderSaving}
        errorMsg={reminderErrorMsg}
        permission={notificationPermission}
        activeBanner={dailyReminderBanner}
        announcements={activeAnnouncements}
        readAnnouncementIds={readAnnouncementIds}
        books={books}
        onClose={() => setNotificationModalOpen(false)}
        onMarkAnnouncementRead={handleMarkAnnouncementRead}
        onMarkAllAnnouncementsRead={handleMarkAllAnnouncementsRead}
        onOpenLinkedBook={(book, announcementId) => {
          if (announcementId) {
            handleMarkAnnouncementRead(announcementId);
          }
          openBookReader(book, 'read');
        }}
        onToggleEnabled={() => saveReminderSettings(!reminderSettings.enabled, reminderSettings.time)}
        onSaveTime={(nextTime) => saveReminderSettings(true, nextTime)}
        onRequestPermission={handleRequestReminderPermission}
        onSendTestNotification={() => triggerDailyReminder(true)}
        onStartReading={() => {
          const latestBook = recentlyReadItems[0]?.book || filteredBooks[0] || books[0];
          if (latestBook) {
            openBookReader(latestBook, 'read');
          }
        }}
        onOpenProfile={
          user && profile
            ? () => {
                void flushPendingReadingLog();
                setProfileDrawerOpen(true);
              }
            : undefined
        }
      />

      {activeBook && (
        <ReaderModal
          key={`${activeBook.id}-${readerInitialTab}`}
          book={activeBook}
          initialTab={readerInitialTab}
          darkMode={readerDarkMode}
          onDarkModeChange={handleSetReaderDarkMode}
          isFirestoreBacked={realFirestoreBooks.some((b) => b.id === activeBook.id)}
          isOfflineSaved={Boolean(offlineBooksMap[activeBook.id])}
          offlineBusy={offlineBusyBookId === activeBook.id}
          isOnline={isOnline}
          currentUserId={user?.uid ?? null}
          currentUserName={profile?.name || user?.displayName || 'Akhriste'}
          isAdmin={isAdmin}
          userRating={userRatings[activeBook.id] || 0}
          ratingBusy={ratingBusyBookId === activeBook.id}
          progress={effectiveProgressMap[activeBook.id]}
          onRate={handleRateBook}
          onToggleOffline={handleToggleOffline}
          onSaveProgress={handleSaveProgress}
          onReadingTick={handleReadingTick}
          onRequireAuth={() => {
            void flushPendingReadingLog();
            setActiveBookId(null);
            setAuthModalOpen(true);
          }}
          onNotify={showToast}
          onClose={() => {
            void flushPendingReadingLog();
            setActiveBookId(null);
          }}
        />
      )}
    </div>
  );
}
