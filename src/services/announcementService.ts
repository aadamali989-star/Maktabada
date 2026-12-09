import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  isFirestoreQuotaError,
  isFirestoreQuotaPaused,
  isTransientOfflineError,
  markFirestoreQuotaExceeded,
  OperationType,
} from '../firebase';
import {
  BLUEPRINT_LIMITS,
  type AdminAnnouncement,
  type AnnouncementPriority,
} from '../types';
import { getBrowserNotificationPermission } from './dailyReminderService';

const CACHED_ANNOUNCEMENTS_KEY = 'maktabada_cached_announcements_v1';
const READ_IDS_PREFIX = 'maktabada_read_announcements_v1_';
const OS_NOTIFIED_IDS_PREFIX = 'maktabada_os_notified_announcements_v1_';
const MAX_STORED_IDS = 120;
const MAX_CACHED_ANNOUNCEMENTS = 40;

export function announcementTimestampMs(val: unknown): number {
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

export function formatAnnouncementTimestamp(val: unknown): string {
  const ms = announcementTimestampMs(val);
  if (!ms) return 'Hadda';

  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Hadda';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} daqiiqo kahor`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} saacadood kahor`;

  try {
    return new Date(ms).toLocaleDateString('so-SO', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return new Date(ms).toLocaleDateString();
  }
}

export function readCachedAnnouncements(): AdminAnnouncement[] {
  try {
    const raw = window.localStorage.getItem(CACHED_ANNOUNCEMENTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is AdminAnnouncement =>
          Boolean(
            item &&
              typeof item === 'object' &&
              typeof (item as AdminAnnouncement).id === 'string' &&
              typeof (item as AdminAnnouncement).title === 'string' &&
              typeof (item as AdminAnnouncement).body === 'string'
          )
      )
      .sort((a, b) => announcementTimestampMs(b.createdAt) - announcementTimestampMs(a.createdAt));
  } catch {
    return [];
  }
}

export function writeCachedAnnouncements(items: AdminAnnouncement[]): void {
  try {
    const compact = items.slice(0, MAX_CACHED_ANNOUNCEMENTS).map((item) => ({
      id: item.id,
      title: item.title,
      body: item.body,
      priority: item.priority === 'important' ? 'important' : 'normal',
      bookId: item.bookId || '',
      authorName: item.authorName || 'Maamulka',
      createdBy: item.createdBy || '',
      active: Boolean(item.active),
      createdAt: announcementTimestampMs(item.createdAt) || Date.now(),
      updatedAt: announcementTimestampMs(item.updatedAt) || Date.now(),
    }));
    window.localStorage.setItem(CACHED_ANNOUNCEMENTS_KEY, JSON.stringify(compact));
  } catch {
    // Ignore localStorage quota/private mode errors
  }
}

function readIdList(storageKey: string): string[] {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === 'string' && id.length > 0);
  } catch {
    return [];
  }
}

function writeIdList(storageKey: string, ids: string[]): string[] {
  const unique = Array.from(new Set(ids)).slice(-MAX_STORED_IDS);
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(unique));
  } catch {
    // Ignore storage restrictions
  }
  return unique;
}

export function readReadAnnouncementIds(uid?: string): string[] {
  return readIdList(`${READ_IDS_PREFIX}${uid || 'guest'}`);
}

export function markAnnouncementRead(uid: string | undefined, announcementId: string): string[] {
  const key = `${READ_IDS_PREFIX}${uid || 'guest'}`;
  return writeIdList(key, [...readIdList(key), announcementId]);
}

export function markAllAnnouncementsRead(uid: string | undefined, ids: string[]): string[] {
  const key = `${READ_IDS_PREFIX}${uid || 'guest'}`;
  return writeIdList(key, [...readIdList(key), ...ids]);
}

export function readOsNotifiedAnnouncementIds(uid?: string): string[] {
  return readIdList(`${OS_NOTIFIED_IDS_PREFIX}${uid || 'guest'}`);
}

export function markAnnouncementsOsNotified(uid: string | undefined, ids: string[]): string[] {
  const key = `${OS_NOTIFIED_IDS_PREFIX}${uid || 'guest'}`;
  return writeIdList(key, [...readIdList(key), ...ids]);
}

export function subscribeAnnouncements(
  isAdmin: boolean,
  onAnnouncements: (items: AdminAnnouncement[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  if (isFirestoreQuotaPaused()) {
    onError?.('Xadka akhriska maalinlaha ah ee Firebase wuu buuxsamay.');
    return () => {};
  }

  const path = 'announcements';
  const ref = collection(db, path);
  const q = isAdmin
    ? query(ref, limit(50))
    : query(ref, where('active', '==', true), limit(50));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: AdminAnnouncement[] = snapshot.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AdminAnnouncement, 'id'>),
        }))
        .sort((a, b) => announcementTimestampMs(b.createdAt) - announcementTimestampMs(a.createdAt));
      onAnnouncements(items);
    },
    (error) => {
      if (isFirestoreQuotaError(error)) {
        markFirestoreQuotaExceeded();
        console.warn(`Firestore Listener Paused (Free Daily Quota) on ${path}`);
        onError?.('Xadka akhriska maalinlaha ah ee Firebase wuu buuxsamay.');
        return;
      }
      if (isTransientOfflineError(error)) {
        console.warn(`Firestore Listener Offline on ${path}`);
        onError?.('Internet ma jiro (Offline).');
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      console.error(
        'Firestore Listener Error: ',
        JSON.stringify({
          error: message,
          operationType: OperationType.LIST,
          path,
          userId: auth.currentUser?.uid ?? null,
        })
      );
      onError?.(message);
    }
  );
}

export async function createAdminAnnouncement(input: {
  adminUid: string;
  authorName: string;
  title: string;
  body: string;
  priority: AnnouncementPriority;
  bookId?: string;
}): Promise<string> {
  const title = input.title.trim().slice(0, BLUEPRINT_LIMITS.announcement.titleMax);
  const body = input.body.trim().slice(0, BLUEPRINT_LIMITS.announcement.bodyMax);
  const authorName = (input.authorName.trim() || 'Maamulka maktabada.so').slice(
    0,
    BLUEPRINT_LIMITS.announcement.authorNameMax
  );
  const rawBookId = (input.bookId || '').trim().slice(0, BLUEPRINT_LIMITS.announcement.bookIdMax);
  const bookId = rawBookId && BLUEPRINT_LIMITS.idPattern.test(rawBookId) ? rawBookId : '';
  const priority: AnnouncementPriority =
    input.priority === 'important' ? 'important' : 'normal';

  if (title.length < BLUEPRINT_LIMITS.announcement.titleMin) {
    throw new Error('Fadlan geli cinwaanka ogeysiiska.');
  }
  if (body.length < BLUEPRINT_LIMITS.announcement.bodyMin) {
    throw new Error('Fadlan qor farriinta ogeysiiska.');
  }

  const path = 'announcements';
  try {
    const docRef = await addDoc(collection(db, path), {
      title,
      body,
      priority,
      bookId,
      authorName,
      createdBy: input.adminUid,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function toggleAdminAnnouncementActive(
  announcementId: string,
  active: boolean
): Promise<void> {
  const path = `announcements/${announcementId}`;
  try {
    await updateDoc(doc(db, 'announcements', announcementId), {
      active: Boolean(active),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAdminAnnouncement(announcementId: string): Promise<void> {
  const path = `announcements/${announcementId}`;
  try {
    await deleteDoc(doc(db, 'announcements', announcementId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function showAdminOsNotification(
  announcement: AdminAnnouncement,
  onClickFallback?: (announcement: AdminAnnouncement) => void
): Promise<boolean> {
  if (getBrowserNotificationPermission() !== 'granted') {
    return false;
  }

  const isImportant = announcement.priority === 'important';
  const titlePrefix = isImportant ? 'Muhiim · ' : '';
  const displayTitle = `${titlePrefix}${announcement.title}`;
  const targetUrl = announcement.bookId
    ? `/?openBook=${encodeURIComponent(announcement.bookId)}`
    : '/';

  const swOptions: NotificationOptions & {
    vibrate?: number[];
    renotify?: boolean;
  } = {
    body: announcement.body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: `maktabada-admin-${announcement.id}`,
    requireInteraction: isImportant,
    renotify: true,
    vibrate: isImportant ? [200, 100, 200] : [120],
    data: {
      url: targetUrl,
      bookId: announcement.bookId || '',
      announcementId: announcement.id,
    },
  };

  try {
    if ('serviceWorker' in navigator) {
      const registration = await navigator.serviceWorker.getRegistration();
      if (registration && typeof registration.showNotification === 'function') {
        await registration.showNotification(displayTitle, swOptions);
        return true;
      }
    }
  } catch {
    // Fall back to standard Notification constructor below
  }

  try {
    const notification = new window.Notification(displayTitle, {
      body: announcement.body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: `maktabada-admin-${announcement.id}`,
      requireInteraction: isImportant,
    });
    notification.onclick = () => {
      window.focus();
      notification.close();
      onClickFallback?.(announcement);
    };
    return true;
  } catch {
    return false;
  }
}
