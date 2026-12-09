import {
  BLUEPRINT_LIMITS,
  type Book,
  type DailyReadingLog,
  type OfflineBookRecord,
  type ReadingProgress,
} from '../types';
import { requestPersistentBrowserStorage } from '../firebase';
import { isMaktabadaCloudFileUrl, isStarterBook, resolveBookFileUrl } from './libraryService';
import { normalizeGitHubAssetUrl } from './githubHostService';

const OFFLINE_BOOKS_STORAGE_KEY = 'maktabada_offline_books_v1';
const LEGACY_CACHED_BOOKS_STORAGE_KEY = 'maktabada_cached_books_v1';
const OFFLINE_PROGRESS_STORAGE_PREFIX = 'maktabada_offline_progress_';
const MAX_INLINE_FILE_BYTES = 900 * 1024; // Fallback cap only when IndexedDB is unavailable
const OFFLINE_DB_NAME = 'maktabada_offline_db_v1';
const OFFLINE_DB_VERSION = 2;
const OFFLINE_FILES_STORE = 'bookFiles';
const OFFLINE_META_STORE = 'booksMeta';
const CATALOG_CACHE_STORE = 'catalogCache';
const CATALOG_BOOKS_KEY = 'catalog_books_v2';

const offlineBlobUrlCache = new Map<string, string>();
let offlineDbPromise: Promise<IDBDatabase | null> | null = null;
let inMemoryOfflineBooks: Record<string, OfflineBookRecord> | null = null;

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (offlineDbPromise) return offlineDbPromise;

  offlineDbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const request = indexedDB.open(OFFLINE_DB_NAME, OFFLINE_DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(OFFLINE_FILES_STORE)) {
          db.createObjectStore(OFFLINE_FILES_STORE);
        }
        if (!db.objectStoreNames.contains(OFFLINE_META_STORE)) {
          db.createObjectStore(OFFLINE_META_STORE);
        }
        if (!db.objectStoreNames.contains(CATALOG_CACHE_STORE)) {
          db.createObjectStore(CATALOG_CACHE_STORE);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        offlineDbPromise = null;
        resolve(null);
      };
      request.onblocked = () => resolve(null);
    } catch {
      offlineDbPromise = null;
      resolve(null);
    }
  });
  return offlineDbPromise;
}

function revokeOfflineBlobUrl(bookId: string): void {
  const existing = offlineBlobUrlCache.get(bookId);
  if (!existing) return;
  try {
    URL.revokeObjectURL(existing);
  } catch {
    // Ignore revoke errors
  }
  offlineBlobUrlCache.delete(bookId);
}

export async function saveOfflineBookBlob(bookId: string, blob: Blob): Promise<boolean> {
  if (!blob || blob.size <= 0) return false;
  const db = await openOfflineDb();
  if (!db) return false;

  void requestPersistentBrowserStorage();

  return new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction(OFFLINE_FILES_STORE, 'readwrite');
      tx.objectStore(OFFLINE_FILES_STORE).put(blob, bookId);
      tx.oncomplete = () => {
        revokeOfflineBlobUrl(bookId);
        resolve(true);
      };
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export function getSyncOfflineBookBlobUrl(bookId: string): string | null {
  return offlineBlobUrlCache.get(bookId) ?? null;
}

export async function getOfflineBookBlobUrl(bookId: string): Promise<string | null> {
  const cached = offlineBlobUrlCache.get(bookId);
  if (cached) return cached;

  const db = await openOfflineDb();
  if (!db) return null;

  return new Promise<string | null>((resolve) => {
    try {
      const tx = db.transaction(OFFLINE_FILES_STORE, 'readonly');
      const req = tx.objectStore(OFFLINE_FILES_STORE).get(bookId);
      req.onsuccess = () => {
        const result = req.result;
        if (result instanceof Blob && result.size > 0) {
          const url = URL.createObjectURL(result);
          offlineBlobUrlCache.set(bookId, url);
          resolve(url);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function deleteOfflineBookBlob(bookId: string): void {
  revokeOfflineBlobUrl(bookId);
  void openOfflineDb().then((db) => {
    if (!db) return;
    try {
      const tx = db.transaction(OFFLINE_FILES_STORE, 'readwrite');
      tx.objectStore(OFFLINE_FILES_STORE).delete(bookId);
    } catch {
      // Best-effort cleanup
    }
  });
}

export function clearAllOfflineBookBlobs(): void {
  for (const bookId of Array.from(offlineBlobUrlCache.keys())) {
    revokeOfflineBlobUrl(bookId);
  }
  void openOfflineDb().then((db) => {
    if (!db) return;
    try {
      const tx = db.transaction(OFFLINE_FILES_STORE, 'readwrite');
      tx.objectStore(OFFLINE_FILES_STORE).clear();
    } catch {
      // Best-effort cleanup
    }
  });
}

function normalizeTimestamp(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'object' && val !== null && 'toMillis' in val) {
    try {
      return (val as { toMillis: () => number }).toMillis();
    } catch {
      return 0;
    }
  }
  return 0;
}

function getUtf8ByteLength(text: string): number {
  try {
    return new TextEncoder().encode(text).length;
  } catch {
    return text.length * 2;
  }
}

export function formatOfflineBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.max(1, Math.round(kb))} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

function parseOfflineRecordEntry(
  bookId: string,
  entry: unknown
): OfflineBookRecord | null {
  if (!entry || typeof entry !== 'object') return null;
  const rec = entry as Partial<OfflineBookRecord>;
  if (!rec.book || typeof rec.book !== 'object' || typeof rec.book.id !== 'string') {
    return null;
  }
  if (isStarterBook(rec.book)) return null;
  return {
    book: rec.book,
    savedAt: typeof rec.savedAt === 'number' ? rec.savedAt : Date.now(),
    sizeBytes: typeof rec.sizeBytes === 'number' ? rec.sizeBytes : 0,
  };
}

function readLegacyLocalStorageOfflineBooks(): Record<string, OfflineBookRecord> {
  try {
    const raw = window.localStorage.getItem(OFFLINE_BOOKS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};

    const result: Record<string, OfflineBookRecord> = {};
    for (const [bookId, entry] of Object.entries(parsed)) {
      const valid = parseOfflineRecordEntry(bookId, entry);
      if (valid) {
        result[bookId] = valid;
      }
    }
    return result;
  } catch {
    return {};
  }
}

async function putOfflineMetaRecordInIdb(record: OfflineBookRecord): Promise<boolean> {
  const db = await openOfflineDb();
  if (!db) return false;
  return new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction(OFFLINE_META_STORE, 'readwrite');
      tx.objectStore(OFFLINE_META_STORE).put(record, record.book.id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function readAllOfflineMetaFromIdb(): Promise<Record<string, OfflineBookRecord> | null> {
  const db = await openOfflineDb();
  if (!db) return null;
  return new Promise<Record<string, OfflineBookRecord> | null>((resolve) => {
    try {
      const tx = db.transaction(OFFLINE_META_STORE, 'readonly');
      const store = tx.objectStore(OFFLINE_META_STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = Array.isArray(req.result) ? req.result : [];
        const map: Record<string, OfflineBookRecord> = {};
        for (const item of items) {
          const id = (item as Partial<OfflineBookRecord>)?.book?.id;
          if (typeof id === 'string') {
            const parsed = parseOfflineRecordEntry(id, item);
            if (parsed) map[id] = parsed;
          }
        }
        resolve(map);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function writeLegacyLocalStorageFallback(map: Record<string, OfflineBookRecord>): void {
  try {
    window.localStorage.setItem(OFFLINE_BOOKS_STORAGE_KEY, JSON.stringify(map));
  } catch (err) {
    const isQuotaError =
      err instanceof DOMException &&
      (err.name === 'QuotaExceededError' ||
        err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
        err.code === 22);
    if (isQuotaError) {
      throw new Error(
        'Kaydka browser-ka gaarka ah (Private Mode) waa buuxsamay. Fadlan fur browser caadi ah si IndexedDB kayd weyn ugu shaqeeyo.'
      );
    }
    throw new Error('Kaydinta way fashilantay. Hubi in browser-ku oggol yahay kaydinta.');
  }
}

export function readOfflineBooksMap(): Record<string, OfflineBookRecord> {
  if (inMemoryOfflineBooks) {
    return inMemoryOfflineBooks;
  }
  const legacy = readLegacyLocalStorageOfflineBooks();
  inMemoryOfflineBooks = legacy;
  return legacy;
}

export async function hydrateOfflineBooksMap(): Promise<Record<string, OfflineBookRecord>> {
  const legacy = readLegacyLocalStorageOfflineBooks();
  const idbMap = await readAllOfflineMetaFromIdb();
  if (idbMap === null) {
    inMemoryOfflineBooks = legacy;
    return legacy;
  }

  const merged: Record<string, OfflineBookRecord> = { ...idbMap };
  const legacyEntries = Object.entries(legacy);

  if (legacyEntries.length > 0) {
    let migratedAll = true;
    for (const [bookId, rec] of legacyEntries) {
      const existing = merged[bookId];
      if (!existing || rec.savedAt > existing.savedAt) {
        merged[bookId] = rec;
        const ok = await putOfflineMetaRecordInIdb(rec);
        if (!ok) migratedAll = false;
      }
    }
    if (migratedAll) {
      try {
        // Free the 5 MB localStorage budget so accounts/settings never hit quota limits
        window.localStorage.removeItem(OFFLINE_BOOKS_STORAGE_KEY);
      } catch {
        // Ignore removal error
      }
    }
  }

  inMemoryOfflineBooks = merged;
  return merged;
}

export function readLegacyCachedCatalogBooks(): Book[] {
  try {
    const raw = window.localStorage.getItem(LEGACY_CACHED_BOOKS_STORAGE_KEY);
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

export async function hydrateCachedCatalogBooks(): Promise<Book[]> {
  const legacy = readLegacyCachedCatalogBooks();
  const db = await openOfflineDb();
  if (!db) return legacy;

  const idbBooks = await new Promise<Book[] | null>((resolve) => {
    try {
      const tx = db.transaction(CATALOG_CACHE_STORE, 'readonly');
      const req = tx.objectStore(CATALOG_CACHE_STORE).get(CATALOG_BOOKS_KEY);
      req.onsuccess = () => {
        const val = req.result;
        if (!Array.isArray(val)) {
          resolve(null);
          return;
        }
        resolve(
          val.filter(
            (b): b is Book =>
              Boolean(b && typeof b === 'object' && typeof (b as Book).id === 'string' && !isStarterBook(b as Book))
          )
        );
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  if (idbBooks && idbBooks.length > 0) {
    if (legacy.length > 0) {
      try {
        window.localStorage.removeItem(LEGACY_CACHED_BOOKS_STORAGE_KEY);
      } catch {
        // Ignore
      }
    }
    return idbBooks;
  }

  if (legacy.length > 0) {
    await persistCachedCatalogBooks(legacy);
  }
  return legacy;
}

export async function persistCachedCatalogBooks(items: Book[]): Promise<void> {
  const cleanBooks: Book[] = items
    .filter((b) => !isStarterBook(b))
    .map((b) => ({
      id: b.id,
      title: b.title,
      author: b.author,
      category: b.category,
      description: b.description || '',
      coverUrl: b.coverUrl || '',
      fileUrl: b.fileUrl || '',
      fileName: b.fileName || '',
      fileType: b.fileType,
      allowDownload: Boolean(b.allowDownload),
      published: Boolean(b.published),
      contentText: b.contentText || '',
      createdBy: b.createdBy || '',
      ratingSum: b.ratingSum ?? 0,
      ratingCount: b.ratingCount ?? 0,
      createdAt: normalizeTimestamp(b.createdAt),
      updatedAt: normalizeTimestamp(b.updatedAt),
    }));

  const db = await openOfflineDb();
  if (db) {
    const savedInIdb = await new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction(CATALOG_CACHE_STORE, 'readwrite');
        tx.objectStore(CATALOG_CACHE_STORE).put(cleanBooks, CATALOG_BOOKS_KEY);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch {
        resolve(false);
      }
    });

    if (savedInIdb) {
      try {
        // Remove heavy catalog data from localStorage now that it is stored in IndexedDB
        window.localStorage.removeItem(LEGACY_CACHED_BOOKS_STORAGE_KEY);
      } catch {
        // Ignore
      }
      return;
    }
  }

  // Lightweight fallback only when IndexedDB is blocked
  try {
    const compact = cleanBooks.slice(0, 60).map((b) => ({
      ...b,
      coverUrl: b.coverUrl && b.coverUrl.length <= 32000 ? b.coverUrl : '',
      contentText: b.contentText ? b.contentText.slice(0, 1200) : '',
    }));
    window.localStorage.setItem(LEGACY_CACHED_BOOKS_STORAGE_KEY, JSON.stringify(compact));
  } catch {
    // Ignore storage quota restrictions
  }
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Faylka lama beddeli karin.'));
      }
    };
    reader.onerror = () => reject(new Error('Faylka lama akhrin karin.'));
    reader.readAsDataURL(blob);
  });
}

export async function saveBookForOffline(
  book: Book
): Promise<Record<string, OfflineBookRecord>> {
  if (!book.allowDownload) {
    throw new Error('Buuggan waa Akhris Kaliya; looma oggola kaydinta Offline.');
  }

  void requestPersistentBrowserStorage();

  let contentText = book.contentText || '';
  let fileUrl = book.fileUrl || '';
  let storedBlobBytes = 0;

  if (fileUrl && !fileUrl.startsWith('data:')) {
    try {
      const fetchTarget = isMaktabadaCloudFileUrl(fileUrl)
        ? await resolveBookFileUrl(book)
        : normalizeGitHubAssetUrl(fileUrl);
      const response = await fetch(fetchTarget);
      if (response.ok) {
        if (book.fileType === 'txt' && !contentText.trim()) {
          const fetchedText = await response.text();
          if (fetchedText.trim()) {
            contentText = fetchedText.slice(0, BLUEPRINT_LIMITS.book.contentTextMax);
            const txtBlob = new Blob([fetchedText], { type: 'text/plain;charset=utf-8' });
            const saved = await saveOfflineBookBlob(book.id, txtBlob);
            if (saved) storedBlobBytes = txtBlob.size;
          }
        } else {
          const blob = await response.blob();
          if (blob.size > 0) {
            const savedInIdb = await saveOfflineBookBlob(book.id, blob);
            if (savedInIdb) {
              storedBlobBytes = blob.size;
            } else if (blob.size <= MAX_INLINE_FILE_BYTES) {
              // Private-mode fallback when IndexedDB is blocked
              fileUrl = await blobToDataUrl(blob);
            }
          }
        }
      }
    } catch {
      // Best-effort fetch; if offline or CORS-blocked, keep available metadata/text
    }
  }

  const snapshot: Book = {
    id: book.id,
    title: book.title,
    author: book.author,
    category: book.category,
    description: book.description || '',
    coverUrl: book.coverUrl || '',
    fileUrl,
    fileName: book.fileName || '',
    fileType: book.fileType,
    allowDownload: true,
    published: book.published,
    contentText:
      contentText.trim() ||
      (book.description
        ? `${book.title}\nQoraaga: ${book.author}\n\n${book.description}`
        : ''),
    createdBy: book.createdBy || '',
    ratingSum: book.ratingSum ?? 0,
    ratingCount: book.ratingCount ?? 0,
    createdAt: normalizeTimestamp(book.createdAt),
    updatedAt: normalizeTimestamp(book.updatedAt),
    ...(book.isStarter ? { isStarter: true } : {}),
  };

  const draftRecord: OfflineBookRecord = {
    book: snapshot,
    savedAt: Date.now(),
    sizeBytes: 0,
  };
  draftRecord.sizeBytes =
    getUtf8ByteLength(JSON.stringify(draftRecord)) + storedBlobBytes;

  const current = { ...readOfflineBooksMap() };
  const nextMap: Record<string, OfflineBookRecord> = {
    ...current,
    [book.id]: draftRecord,
  };

  const savedInIdb = await putOfflineMetaRecordInIdb(draftRecord);
  if (!savedInIdb) {
    writeLegacyLocalStorageFallback(nextMap);
  }
  inMemoryOfflineBooks = nextMap;
  return nextMap;
}

export function removeBookFromOffline(
  bookId: string
): Record<string, OfflineBookRecord> {
  deleteOfflineBookBlob(bookId);
  void openOfflineDb().then((db) => {
    if (!db) return;
    try {
      const tx = db.transaction(OFFLINE_META_STORE, 'readwrite');
      tx.objectStore(OFFLINE_META_STORE).delete(bookId);
    } catch {
      // Best-effort cleanup
    }
  });

  const current = readOfflineBooksMap();
  if (!(bookId in current)) return current;
  const nextMap = { ...current };
  delete nextMap[bookId];
  inMemoryOfflineBooks = nextMap;

  try {
    if (window.localStorage.getItem(OFFLINE_BOOKS_STORAGE_KEY) !== null) {
      if (Object.keys(nextMap).length === 0) {
        window.localStorage.removeItem(OFFLINE_BOOKS_STORAGE_KEY);
      } else {
        window.localStorage.setItem(OFFLINE_BOOKS_STORAGE_KEY, JSON.stringify(nextMap));
      }
    }
  } catch {
    // Ignore localStorage cleanup error
  }
  return nextMap;
}

export function clearAllOfflineBooks(): Record<string, OfflineBookRecord> {
  clearAllOfflineBookBlobs();
  inMemoryOfflineBooks = {};
  void openOfflineDb().then((db) => {
    if (!db) return;
    try {
      const tx = db.transaction(OFFLINE_META_STORE, 'readwrite');
      tx.objectStore(OFFLINE_META_STORE).clear();
    } catch {
      // Best-effort cleanup
    }
  });
  try {
    window.localStorage.removeItem(OFFLINE_BOOKS_STORAGE_KEY);
  } catch {
    // Ignore storage removal errors
  }
  return {};
}

function getOfflineProgressKey(uid: string | undefined): string {
  return `${OFFLINE_PROGRESS_STORAGE_PREFIX}${uid || 'guest'}`;
}

export function readOfflineProgressMap(
  uid: string | undefined
): Record<string, ReadingProgress> {
  try {
    const raw = window.localStorage.getItem(getOfflineProgressKey(uid));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const cleaned: Record<string, ReadingProgress> = {};
    for (const [bookId, val] of Object.entries(parsed)) {
      if (!val || typeof val !== 'object') continue;
      const p = val as Partial<ReadingProgress>;
      if (typeof p.percentage === 'number' && typeof p.currentPage === 'number') {
        cleaned[bookId] = {
          userId: typeof p.userId === 'string' ? p.userId : uid || 'guest',
          bookId,
          percentage: p.percentage,
          currentPage: p.currentPage,
          totalPages: typeof p.totalPages === 'number' ? p.totalPages : 1,
          createdAt: p.createdAt ?? Date.now(),
          updatedAt: p.updatedAt ?? Date.now(),
        };
      }
    }
    return cleaned;
  } catch {
    return {};
  }
}

export function saveOfflineProgress(
  uid: string | undefined,
  bookId: string,
  next: { percentage: number; currentPage: number; totalPages: number }
): Record<string, ReadingProgress> {
  const current = readOfflineProgressMap(uid);
  const now = Date.now();
  const updated: Record<string, ReadingProgress> = {
    ...current,
    [bookId]: {
      userId: uid || 'guest',
      bookId,
      percentage: next.percentage,
      currentPage: next.currentPage,
      totalPages: next.totalPages,
      createdAt: current[bookId]?.createdAt ?? now,
      updatedAt: now,
    },
  };
  try {
    window.localStorage.setItem(getOfflineProgressKey(uid), JSON.stringify(updated));
  } catch {
    // Ignore quota errors for lightweight progress metadata
  }
  return updated;
}

const CACHED_READING_LOGS_PREFIX = 'maktabada_cached_reading_logs_v1_';
const PENDING_READING_LOGS_PREFIX = 'maktabada_pending_reading_logs_v1_';
const CACHED_USER_RATINGS_PREFIX = 'maktabada_cached_ratings_v1_';

export function readCachedReadingLogs(
  uid: string | undefined
): Record<string, DailyReadingLog> {
  if (!uid) return {};
  try {
    const raw = window.localStorage.getItem(`${CACHED_READING_LOGS_PREFIX}${uid}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const result: Record<string, DailyReadingLog> = {};
    const now = Date.now();
    for (const [dateKey, entry] of Object.entries(parsed)) {
      if (!entry || typeof entry !== 'object') continue;
      const secs = Math.round(Number((entry as { secondsRead?: unknown }).secondsRead || 0));
      if (Number.isFinite(secs) && secs >= 0) {
        result[dateKey] = {
          userId: uid,
          dateKey,
          secondsRead: secs,
          createdAt: now,
          updatedAt: now,
        };
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function writeCachedReadingLogs(
  uid: string | undefined,
  logsMap: Record<string, { secondsRead?: number }>
): void {
  if (!uid) return;
  try {
    const compact: Record<string, { secondsRead: number }> = {};
    for (const [dateKey, entry] of Object.entries(logsMap)) {
      const secs = Math.round(Number(entry?.secondsRead || 0));
      if (Number.isFinite(secs) && secs > 0) {
        compact[dateKey] = { secondsRead: secs };
      }
    }
    window.localStorage.setItem(`${CACHED_READING_LOGS_PREFIX}${uid}`, JSON.stringify(compact));
  } catch {
    // Ignore storage quota errors
  }
}

export function readPendingReadingLogs(uid: string | undefined): Record<string, number> {
  if (!uid) return {};
  try {
    const raw = window.localStorage.getItem(`${PENDING_READING_LOGS_PREFIX}${uid}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const result: Record<string, number> = {};
    for (const [dateKey, val] of Object.entries(parsed)) {
      const secs = Math.round(Number(val || 0));
      if (Number.isFinite(secs) && secs > 0) {
        result[dateKey] = secs;
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function writePendingReadingLogs(
  uid: string | undefined,
  pending: Record<string, number>
): void {
  if (!uid) return;
  try {
    const cleaned: Record<string, number> = {};
    for (const [dateKey, val] of Object.entries(pending)) {
      const secs = Math.round(Number(val || 0));
      if (Number.isFinite(secs) && secs > 0) {
        cleaned[dateKey] = secs;
      }
    }
    if (Object.keys(cleaned).length === 0) {
      window.localStorage.removeItem(`${PENDING_READING_LOGS_PREFIX}${uid}`);
    } else {
      window.localStorage.setItem(`${PENDING_READING_LOGS_PREFIX}${uid}`, JSON.stringify(cleaned));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function addPendingReadingSeconds(
  uid: string | undefined,
  dateKey: string,
  deltaSeconds: number
): void {
  if (!uid || deltaSeconds <= 0) return;
  const current = readPendingReadingLogs(uid);
  current[dateKey] = (current[dateKey] || 0) + Math.round(deltaSeconds);
  writePendingReadingLogs(uid, current);
}

export function readCachedUserRatings(uid: string | undefined): Record<string, number> {
  if (!uid) return {};
  try {
    const raw = window.localStorage.getItem(`${CACHED_USER_RATINGS_PREFIX}${uid}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const cleaned: Record<string, number> = {};
    for (const [bookId, val] of Object.entries(parsed)) {
      const rating = Number(val);
      if (Number.isFinite(rating) && rating >= 1 && rating <= 5) {
        cleaned[bookId] = rating;
      }
    }
    return cleaned;
  } catch {
    return {};
  }
}

export function writeCachedUserRatings(
  uid: string | undefined,
  ratings: Record<string, number>
): void {
  if (!uid) return;
  try {
    window.localStorage.setItem(`${CACHED_USER_RATINGS_PREFIX}${uid}`, JSON.stringify(ratings));
  } catch {
    // Ignore storage quota errors
  }
}

export interface BookBookmark {
  id: string;
  bookId: string;
  title: string;
  chapterIndex: number;
  chapterTitle: string;
  page: number;
  percentage: number;
  createdAt: number;
}

const BOOKMARKS_STORAGE_PREFIX = 'maktabada_bookmarks_v1_';

function readAllBookmarksMap(uid: string | undefined): Record<string, BookBookmark[]> {
  try {
    const raw = window.localStorage.getItem(`${BOOKMARKS_STORAGE_PREFIX}${uid || 'guest'}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const cleaned: Record<string, BookBookmark[]> = {};
    for (const [bId, list] of Object.entries(parsed)) {
      if (!Array.isArray(list)) continue;
      cleaned[bId] = list.filter(
        (item): item is BookBookmark =>
          Boolean(
            item &&
              typeof item === 'object' &&
              typeof (item as BookBookmark).id === 'string' &&
              typeof (item as BookBookmark).bookId === 'string'
          )
      );
    }
    return cleaned;
  } catch {
    return {};
  }
}

function writeAllBookmarksMap(
  uid: string | undefined,
  map: Record<string, BookBookmark[]>
): void {
  try {
    window.localStorage.setItem(`${BOOKMARKS_STORAGE_PREFIX}${uid || 'guest'}`, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function readBookBookmarks(uid: string | undefined, bookId: string): BookBookmark[] {
  const map = readAllBookmarksMap(uid);
  return [...(map[bookId] || [])].sort((a, b) => b.createdAt - a.createdAt);
}

export function addOrToggleBookBookmark(
  uid: string | undefined,
  entry: Omit<BookBookmark, 'id' | 'createdAt'>
): { bookmarks: BookBookmark[]; added: boolean } {
  const map = readAllBookmarksMap(uid);
  const existingList = [...(map[entry.bookId] || [])];
  const matchIdx = existingList.findIndex(
    (b) => b.page === entry.page && b.chapterIndex === entry.chapterIndex
  );

  if (matchIdx >= 0) {
    existingList.splice(matchIdx, 1);
    map[entry.bookId] = existingList;
    writeAllBookmarksMap(uid, map);
    return { bookmarks: existingList, added: false };
  }

  const nextItem: BookBookmark = {
    ...entry,
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    createdAt: Date.now(),
  };
  const updated = [nextItem, ...existingList].slice(0, 30);
  map[entry.bookId] = updated;
  writeAllBookmarksMap(uid, map);
  return { bookmarks: updated, added: true };
}

export function removeBookBookmark(
  uid: string | undefined,
  bookId: string,
  bookmarkId: string
): BookBookmark[] {
  const map = readAllBookmarksMap(uid);
  const nextList = (map[bookId] || []).filter((b) => b.id !== bookmarkId);
  map[bookId] = nextList;
  writeAllBookmarksMap(uid, map);
  return nextList;
}

const SYNCED_IDS_CACHE_PREFIX = 'maktabada_synced_ids_v1_';
const SYNCED_IDS_TTL_MS = 12 * 60 * 60 * 1000;

export function readSyncedIdsMeta(
  namespace: 'ratings' | 'follows',
  uid: string | undefined
): Set<string> {
  if (!uid || typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(`${SYNCED_IDS_CACHE_PREFIX}${namespace}_${uid}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as { updatedAt?: number; ids?: unknown };
    if (
      !parsed ||
      typeof parsed.updatedAt !== 'number' ||
      Date.now() - parsed.updatedAt > SYNCED_IDS_TTL_MS ||
      !Array.isArray(parsed.ids)
    ) {
      return new Set();
    }
    return new Set(parsed.ids.filter((id): id is string => typeof id === 'string'));
  } catch {
    return new Set();
  }
}

export function markSyncedIdsMeta(
  namespace: 'ratings' | 'follows',
  uid: string | undefined,
  ids: Iterable<string>
): void {
  if (!uid || typeof window === 'undefined') return;
  try {
    const existing = readSyncedIdsMeta(namespace, uid);
    for (const id of ids) {
      if (typeof id === 'string' && id) existing.add(id);
    }
    window.localStorage.setItem(
      `${SYNCED_IDS_CACHE_PREFIX}${namespace}_${uid}`,
      JSON.stringify({
        updatedAt: Date.now(),
        ids: Array.from(existing).slice(0, 500),
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}
