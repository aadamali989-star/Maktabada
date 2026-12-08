import {
  BLUEPRINT_LIMITS,
  type Book,
  type DailyReadingLog,
  type OfflineBookRecord,
  type ReadingProgress,
} from '../types';
import { isMaktabadaCloudFileUrl, isStarterBook, resolveBookFileUrl } from './libraryService';
import { normalizeGitHubAssetUrl } from './githubHostService';

const OFFLINE_BOOKS_STORAGE_KEY = 'maktabada_offline_books_v1';
const OFFLINE_PROGRESS_STORAGE_PREFIX = 'maktabada_offline_progress_';
const MAX_INLINE_FILE_BYTES = 900 * 1024; // Fallback cap only when IndexedDB is unavailable
const MAX_INDEXEDDB_FILE_BYTES = 100 * 1024 * 1024; // Up to 100 MB per book in IndexedDB
const OFFLINE_DB_NAME = 'maktabada_offline_db_v1';
const OFFLINE_FILES_STORE = 'bookFiles';

const offlineBlobUrlCache = new Map<string, string>();
let offlineDbPromise: Promise<IDBDatabase | null> | null = null;

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (offlineDbPromise) return offlineDbPromise;

  offlineDbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const request = indexedDB.open(OFFLINE_DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(OFFLINE_FILES_STORE)) {
          db.createObjectStore(OFFLINE_FILES_STORE);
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
  if (!blob || blob.size <= 0 || blob.size > MAX_INDEXEDDB_FILE_BYTES) return false;
  const db = await openOfflineDb();
  if (!db) return false;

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
  return `${mb.toFixed(1)} MB`;
}

export function readOfflineBooksMap(): Record<string, OfflineBookRecord> {
  try {
    const raw = window.localStorage.getItem(OFFLINE_BOOKS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};

    const result: Record<string, OfflineBookRecord> = {};
    for (const [bookId, entry] of Object.entries(parsed)) {
      if (!entry || typeof entry !== 'object') continue;
      const rec = entry as Partial<OfflineBookRecord>;
      if (!rec.book || typeof rec.book !== 'object' || typeof rec.book.id !== 'string') {
        continue;
      }
      if (!rec.book.allowDownload || isStarterBook(rec.book)) continue;
      result[bookId] = {
        book: rec.book,
        savedAt: typeof rec.savedAt === 'number' ? rec.savedAt : Date.now(),
        sizeBytes: typeof rec.sizeBytes === 'number' ? rec.sizeBytes : 0,
      };
    }
    return result;
  } catch {
    return {};
  }
}

function writeOfflineBooksMap(map: Record<string, OfflineBookRecord>): void {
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
        'Kaydka localStorage waa buuxsamay. Fadlan ka saar buugagga qaar kaydka Offline si aad mid cusub u kaydiso.'
      );
    }
    throw new Error('Kaydinta localStorage way fashilantay. Hubi in browser-ku oggol yahay kaydinta.');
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

  const current = readOfflineBooksMap();
  const nextMap: Record<string, OfflineBookRecord> = {
    ...current,
    [book.id]: draftRecord,
  };

  writeOfflineBooksMap(nextMap);
  return nextMap;
}

export function removeBookFromOffline(
  bookId: string
): Record<string, OfflineBookRecord> {
  deleteOfflineBookBlob(bookId);
  const current = readOfflineBooksMap();
  if (!(bookId in current)) return current;
  const nextMap = { ...current };
  delete nextMap[bookId];
  writeOfflineBooksMap(nextMap);
  return nextMap;
}

export function clearAllOfflineBooks(): Record<string, OfflineBookRecord> {
  clearAllOfflineBookBlobs();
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

