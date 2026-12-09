import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  isFirestoreQuotaError,
  isFirestoreQuotaPaused,
  isTransientOfflineError,
  markFirestoreQuotaExceeded,
  OperationType,
} from '../firebase';
import { BLUEPRINT_LIMITS, type Book, type WriterPost, type WriterProfile } from '../types';

const WRITERS_CACHE_KEY = 'maktabada_cached_writers_v1';
const FOLLOWED_WRITERS_PREFIX = 'maktabada_followed_writers_v1_';
const LIKED_WRITER_POSTS_PREFIX = 'maktabada_liked_writer_posts_v1_';

function writerTimestampMs(val: unknown): number {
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

export function readCachedWriters(): WriterProfile[] {
  try {
    const raw = window.localStorage.getItem(WRITERS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is WriterProfile =>
        Boolean(
          item &&
            typeof item === 'object' &&
            typeof (item as WriterProfile).id === 'string' &&
            typeof (item as WriterProfile).name === 'string'
        )
    );
  } catch {
    return [];
  }
}

export function writeCachedWriters(items: WriterProfile[]): void {
  try {
    const compact = items.slice(0, 80).map((w) => ({
      ...w,
      avatarUrl: w.avatarUrl && w.avatarUrl.length <= 24000 ? w.avatarUrl : '',
      bannerUrl: w.bannerUrl && w.bannerUrl.length <= 24000 ? w.bannerUrl : '',
      createdAt: writerTimestampMs(w.createdAt) || Date.now(),
      updatedAt: writerTimestampMs(w.updatedAt) || Date.now(),
    }));
    window.localStorage.setItem(WRITERS_CACHE_KEY, JSON.stringify(compact));
  } catch {
    // Ignore storage quota errors
  }
}

export function readCachedFollowedWriterIds(uid?: string): string[] {
  if (!uid) return [];
  try {
    const raw = window.localStorage.getItem(`${FOLLOWED_WRITERS_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === 'string' && id.length > 0);
  } catch {
    return [];
  }
}

export function writeCachedFollowedWriterIds(uid: string | undefined, ids: string[]): void {
  if (!uid) return;
  try {
    const unique = Array.from(new Set(ids));
    window.localStorage.setItem(`${FOLLOWED_WRITERS_PREFIX}${uid}`, JSON.stringify(unique));
  } catch {
    // Ignore storage quota errors
  }
}

export function readCachedLikedWriterPostIds(uid?: string): string[] {
  if (!uid) return [];
  try {
    const raw = window.localStorage.getItem(`${LIKED_WRITER_POSTS_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === 'string' && id.length > 0);
  } catch {
    return [];
  }
}

export function writeCachedLikedWriterPostIds(uid: string | undefined, ids: string[]): void {
  if (!uid) return;
  try {
    const unique = Array.from(new Set(ids)).slice(-400);
    window.localStorage.setItem(`${LIKED_WRITER_POSTS_PREFIX}${uid}`, JSON.stringify(unique));
  } catch {
    // Ignore storage quota errors
  }
}

function sanitizeString(value: string, maxLength: number): string {
  return value.trim().slice(0, maxLength);
}

export function normalizeWriterHandle(raw: string): string {
  return raw
    .trim()
    .replace(/^@+/, '')
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, BLUEPRINT_LIMITS.writer.handleMax);
}

export function formatCompactWriterStat(count?: number): string {
  const safe = typeof count === 'number' && Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  if (safe < 1000) return String(safe);
  if (safe < 10000) return `${(safe / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  if (safe < 1000000) return `${Math.floor(safe / 1000)}K`;
  return `${(safe / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Sawirka lama akhrin karin. Fadlan dooro PNG, JPG, ama WebP.'));
    };
    img.src = objectUrl;
  });
}

export async function createWriterAvatarDataUrl(file: File): Promise<string> {
  const img = await loadImageElement(file);
  const srcW = img.naturalWidth || img.width || 256;
  const srcH = img.naturalHeight || img.height || 256;
  const side = Math.min(srcW, srcH);
  const sx = Math.max(0, (srcW - side) / 2);
  const sy = Math.max(0, (srcH - side) / 2);

  for (const size of [256, 192, 144, 112]) {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Browser-ku ma taageerayo habaynta sawirka.');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);

    for (const mime of ['image/webp', 'image/jpeg']) {
      for (const quality of [0.86, 0.74, 0.6, 0.45]) {
        const dataUrl = canvas.toDataURL(mime, quality);
        if (dataUrl.length <= BLUEPRINT_LIMITS.writer.imageUrlMax && dataUrl.startsWith('data:image/')) {
          return dataUrl;
        }
      }
    }
  }
  throw new Error('Sawirka profile-ku aad buu u weyn yahay. Fadlan dooro sawir ka yar.');
}

export async function createWriterBannerDataUrl(file: File): Promise<string> {
  const img = await loadImageElement(file);
  const srcW = img.naturalWidth || img.width || 960;
  const srcH = img.naturalHeight || img.height || 360;
  const targetAspect = 16 / 6;
  const srcAspect = srcW / srcH;

  let sx = 0;
  let sy = 0;
  let cropW = srcW;
  let cropH = srcH;
  if (srcAspect > targetAspect) {
    cropW = Math.round(srcH * targetAspect);
    sx = Math.max(0, Math.round((srcW - cropW) / 2));
  } else if (srcAspect < targetAspect) {
    cropH = Math.round(srcW / targetAspect);
    sy = Math.max(0, Math.round((srcH - cropH) / 2));
  }

  for (const w of [960, 720, 560, 420]) {
    const h = Math.round((w * 6) / 16);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Browser-ku ma taageerayo habaynta sawirka.');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, cropW, cropH, 0, 0, w, h);

    for (const mime of ['image/webp', 'image/jpeg']) {
      for (const quality of [0.84, 0.72, 0.58, 0.44]) {
        const dataUrl = canvas.toDataURL(mime, quality);
        if (dataUrl.length <= BLUEPRINT_LIMITS.writer.imageUrlMax && dataUrl.startsWith('data:image/')) {
          return dataUrl;
        }
      }
    }
  }
  throw new Error('Sawirka banner-ku aad buu u weyn yahay. Fadlan dooro sawir ka yar.');
}

export async function createWriterPostMediaDataUrl(file: File): Promise<string> {
  const img = await loadImageElement(file);
  const srcW = img.naturalWidth || img.width || 800;
  const srcH = img.naturalHeight || img.height || 600;
  const ratio = srcH / Math.max(1, srcW);

  for (const targetW of [800, 640, 480, 360]) {
    const w = Math.min(targetW, srcW);
    const h = Math.max(120, Math.round(w * ratio));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Browser-ku ma taageerayo habaynta sawirka.');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, srcW, srcH, 0, 0, w, h);

    for (const mime of ['image/webp', 'image/jpeg']) {
      for (const quality of [0.84, 0.72, 0.58, 0.44]) {
        const dataUrl = canvas.toDataURL(mime, quality);
        if (dataUrl.length <= BLUEPRINT_LIMITS.writer.imageUrlMax && dataUrl.startsWith('data:image/')) {
          return dataUrl;
        }
      }
    }
  }
  throw new Error('Sawirka qoraalka aad buu u weyn yahay. Fadlan dooro sawir ka yar.');
}

function validateWriterImageUrl(raw: string | undefined, label: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (
    !trimmed.startsWith('data:image/') &&
    !trimmed.startsWith('https://') &&
    !trimmed.startsWith('http://')
  ) {
    throw new Error(`${label} waa inuu ku bilaabmaa https://, http://, ama sawir la soo galiyay.`);
  }
  if (trimmed.length > BLUEPRINT_LIMITS.writer.imageUrlMax) {
    throw new Error(`${label} wuu ka weyn yahay xadka la oggol yahay.`);
  }
  return trimmed;
}

export function subscribeWriters(
  isAdmin: boolean,
  onWriters: (writers: WriterProfile[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  if (isFirestoreQuotaPaused()) {
    onError?.('Xadka akhriska maalinlaha ah ee Firebase wuu buuxsamay.');
    return () => {};
  }

  const writersRef = collection(db, 'writers');
  const q = isAdmin
    ? query(writersRef, limit(100))
    : query(writersRef, where('published', '==', true), limit(100));

  const toMillis = (val: unknown): number => {
    if (!val) return 0;
    if (typeof val === 'number') return val;
    if (typeof val === 'object' && val !== null && 'toMillis' in val) {
      return (val as { toMillis: () => number }).toMillis();
    }
    return 0;
  };

  return onSnapshot(
    q,
    (snapshot) => {
      const items: WriterProfile[] = snapshot.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<WriterProfile, 'id'>),
        }))
        .sort((a, b) => {
          const followerDiff = (b.followerCount || 0) - (a.followerCount || 0);
          if (followerDiff !== 0) return followerDiff;
          return toMillis(b.createdAt) - toMillis(a.createdAt);
        });
      onWriters(items);
    },
    (error) => {
      if (isFirestoreQuotaError(error)) {
        markFirestoreQuotaExceeded();
        console.warn('Writers listener paused (Firebase free daily quota reached).');
        onError?.('Xadka akhriska maalinlaha ah ee Firebase wuu buuxsamay.');
        return;
      }
      if (isTransientOfflineError(error)) {
        console.warn('Writers listener offline/cached.');
        onError?.('Internet ma jiro (Offline).');
        return;
      }
      const msg = error instanceof Error ? error.message : String(error);
      onError?.(msg);
    }
  );
}

export interface UpsertWriterInput {
  name: string;
  handle: string;
  bio: string;
  about: string;
  avatarUrl: string;
  bannerUrl: string;
  verified: boolean;
  ownerUid: string;
  followingCount: number;
  published: boolean;
}

export async function createWriterProfile(
  creatorUid: string,
  input: UpsertWriterInput,
  existingWriters: WriterProfile[] = [],
  options: { isAdmin?: boolean } = {}
): Promise<string> {
  if (!BLUEPRINT_LIMITS.idPattern.test(creatorUid)) {
    throw new Error('Aqoonsiga isticmaalaha ma saxna.');
  }

  const cleanName = sanitizeString(input.name, BLUEPRINT_LIMITS.writer.nameMax);
  const cleanHandle = normalizeWriterHandle(input.handle || input.name);
  if (cleanName.length < BLUEPRINT_LIMITS.writer.nameMin) {
    throw new Error('Fadlan geli magaca qoraaga ama akoonka.');
  }
  if (
    cleanHandle.length < BLUEPRINT_LIMITS.writer.handleMin ||
    !BLUEPRINT_LIMITS.writer.handlePattern.test(cleanHandle)
  ) {
    throw new Error('Handle-ku waa inuu ka kooban yahay ugu yaraan 2 xaraf/tiro (a-z, 0-9, _).');
  }
  if (existingWriters.some((w) => w.handle.toLowerCase() === cleanHandle)) {
    throw new Error(`Handle-ka @${cleanHandle} horay ayaa loo isticmaalay.`);
  }

  const isAdminCreator = Boolean(options.isAdmin);
  const cleanOwnerUid = isAdminCreator ? input.ownerUid.trim() : creatorUid;
  if (cleanOwnerUid && !BLUEPRINT_LIMITS.idPattern.test(cleanOwnerUid)) {
    throw new Error('Aqoonsiga milkiilaha (Owner UID) ma saxna.');
  }

  const cleanAvatarUrl = validateWriterImageUrl(input.avatarUrl, 'Sawirka Profile-ka');
  const cleanBannerUrl = validateWriterImageUrl(input.bannerUrl, 'Sawirka Banner-ka');
  const cleanFollowingCount = isAdminCreator
    ? Math.max(0, Math.round(Number(input.followingCount) || 0))
    : 0;

  const writerRef = doc(collection(db, 'writers'));
  try {
    await runTransaction(db, async (tx) => {
      tx.set(writerRef, {
        name: cleanName,
        handle: cleanHandle,
        bio: sanitizeString(input.bio, BLUEPRINT_LIMITS.writer.bioMax),
        about: sanitizeString(input.about, BLUEPRINT_LIMITS.writer.aboutMax),
        avatarUrl: cleanAvatarUrl,
        bannerUrl: cleanBannerUrl,
        verified: isAdminCreator ? Boolean(input.verified) : false,
        ownerUid: cleanOwnerUid,
        followerCount: 0,
        followingCount: cleanFollowingCount,
        published: isAdminCreator ? Boolean(input.published) : true,
        createdBy: creatorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    return writerRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `writers/${writerRef.id}`);
  }
}

export async function updateWriterProfile(
  writerId: string,
  input: UpsertWriterInput,
  options: { isAdmin: boolean; existingWriters?: WriterProfile[] }
): Promise<void> {
  if (!BLUEPRINT_LIMITS.idPattern.test(writerId)) {
    throw new Error('Aqoonsiga qoraagu ma saxna.');
  }

  const cleanName = sanitizeString(input.name, BLUEPRINT_LIMITS.writer.nameMax);
  const cleanHandle = normalizeWriterHandle(input.handle || input.name);
  if (cleanName.length < BLUEPRINT_LIMITS.writer.nameMin) {
    throw new Error('Fadlan geli magaca qoraaga.');
  }
  if (
    cleanHandle.length < BLUEPRINT_LIMITS.writer.handleMin ||
    !BLUEPRINT_LIMITS.writer.handlePattern.test(cleanHandle)
  ) {
    throw new Error('Handle-ku waa inuu ka kooban yahay ugu yaraan 2 xaraf/tiro (a-z, 0-9, _).');
  }
  if (options.existingWriters?.some((w) => w.id !== writerId && w.handle.toLowerCase() === cleanHandle)) {
    throw new Error(`Handle-ka @${cleanHandle} horay ayaa loo isticmaalay.`);
  }

  const cleanAvatarUrl = validateWriterImageUrl(input.avatarUrl, 'Sawirka Profile-ka');
  const cleanBannerUrl = validateWriterImageUrl(input.bannerUrl, 'Sawirka Banner-ka');
  const cleanFollowingCount = Math.max(0, Math.round(Number(input.followingCount) || 0));

  const writerPath = `writers/${writerId}`;
  try {
    if (options.isAdmin) {
      const cleanOwnerUid = input.ownerUid.trim();
      if (cleanOwnerUid && !BLUEPRINT_LIMITS.idPattern.test(cleanOwnerUid)) {
        throw new Error('Aqoonsiga milkiilaha (Owner UID) ma saxna.');
      }
      await updateDoc(doc(db, 'writers', writerId), {
        name: cleanName,
        handle: cleanHandle,
        bio: sanitizeString(input.bio, BLUEPRINT_LIMITS.writer.bioMax),
        about: sanitizeString(input.about, BLUEPRINT_LIMITS.writer.aboutMax),
        avatarUrl: cleanAvatarUrl,
        bannerUrl: cleanBannerUrl,
        verified: Boolean(input.verified),
        ownerUid: cleanOwnerUid,
        followingCount: cleanFollowingCount,
        published: Boolean(input.published),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'writers', writerId), {
        name: cleanName,
        handle: cleanHandle,
        bio: sanitizeString(input.bio, BLUEPRINT_LIMITS.writer.bioMax),
        about: sanitizeString(input.about, BLUEPRINT_LIMITS.writer.aboutMax),
        avatarUrl: cleanAvatarUrl,
        bannerUrl: cleanBannerUrl,
        followingCount: cleanFollowingCount,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, writerPath);
  }
}

export async function deleteWriterProfile(writerId: string): Promise<void> {
  if (!BLUEPRINT_LIMITS.idPattern.test(writerId)) {
    throw new Error('Aqoonsiga qoraagu ma saxna.');
  }
  const writerPath = `writers/${writerId}`;
  try {
    const postsSnap = await getDocs(collection(db, 'writers', writerId, 'posts')).catch(() => null);
    if (postsSnap && !postsSnap.empty) {
      await Promise.all(postsSnap.docs.map((d) => deleteDoc(d.ref).catch(() => {})));
    }
    await deleteDoc(doc(db, 'writers', writerId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, writerPath);
  }
}

export async function fetchUserFollowedWriterIds(
  uid: string,
  writerIds: string[]
): Promise<{ followedIds: string[]; checkedIds: string[]; quotaAborted: boolean }> {
  const validIds = Array.from(
    new Set(writerIds.filter((id) => BLUEPRINT_LIMITS.idPattern.test(id)))
  );
  if (
    !BLUEPRINT_LIMITS.idPattern.test(uid) ||
    validIds.length === 0 ||
    isFirestoreQuotaPaused() ||
    (typeof navigator !== 'undefined' && navigator.onLine === false)
  ) {
    return { followedIds: [], checkedIds: [], quotaAborted: isFirestoreQuotaPaused() };
  }

  const followedIds: string[] = [];
  const checkedIds: string[] = [];
  let quotaAborted = false;

  const BATCH_SIZE = 4;
  for (let i = 0; i < validIds.length; i += BATCH_SIZE) {
    if (isFirestoreQuotaPaused() || quotaAborted) {
      quotaAborted = true;
      break;
    }
    const batch = validIds.slice(i, i + BATCH_SIZE);
    await Promise.all(
      batch.map(async (writerId) => {
        if (quotaAborted) return;
        try {
          const snap = await getDoc(doc(db, 'writers', writerId, 'followers', uid));
          checkedIds.push(writerId);
          if (snap.exists()) {
            followedIds.push(writerId);
          }
        } catch (error) {
          if (isFirestoreQuotaError(error)) {
            quotaAborted = true;
            markFirestoreQuotaExceeded();
          }
        }
      })
    );
  }

  return { followedIds, checkedIds, quotaAborted };
}

export async function toggleFollowWriter(
  uid: string,
  writerId: string,
  currentUserWriterId?: string | null
): Promise<{ following: boolean; followerCount: number }> {
  if (!BLUEPRINT_LIMITS.idPattern.test(uid) || !BLUEPRINT_LIMITS.idPattern.test(writerId)) {
    throw new Error('Aqoonsiga qoraaga ama isticmaalaha ma saxna.');
  }

  const writerRef = doc(db, 'writers', writerId);
  const followerRef = doc(db, 'writers', writerId, 'followers', uid);
  const validMyWriterId =
    currentUserWriterId &&
    currentUserWriterId !== writerId &&
    BLUEPRINT_LIMITS.idPattern.test(currentUserWriterId)
      ? currentUserWriterId
      : null;
  const myWriterRef = validMyWriterId ? doc(db, 'writers', validMyWriterId) : null;

  try {
    return await runTransaction(db, async (tx) => {
      const writerSnap = await tx.get(writerRef);
      if (!writerSnap.exists()) {
        throw new Error('Bogga qoraagan lagama helin kaydka.');
      }

      const followerSnap = await tx.get(followerRef);
      const myWriterSnap = myWriterRef ? await tx.get(myWriterRef) : null;

      const writerData = writerSnap.data();
      const prevCount = typeof writerData.followerCount === 'number' ? writerData.followerCount : 0;

      if (followerSnap.exists()) {
        const nextCount = Math.max(0, prevCount - 1);
        tx.delete(followerRef);
        tx.update(writerRef, {
          followerCount: nextCount,
          updatedAt: serverTimestamp(),
        });
        if (myWriterRef && myWriterSnap?.exists() && myWriterSnap.data()?.ownerUid === uid) {
          const prevFollowing =
            typeof myWriterSnap.data()?.followingCount === 'number'
              ? myWriterSnap.data().followingCount
              : 0;
          tx.update(myWriterRef, {
            followingCount: Math.max(0, prevFollowing - 1),
            updatedAt: serverTimestamp(),
          });
        }
        return { following: false, followerCount: nextCount };
      } else {
        const nextCount = prevCount + 1;
        tx.set(followerRef, {
          userId: uid,
          writerId,
          createdAt: serverTimestamp(),
        });
        tx.update(writerRef, {
          followerCount: nextCount,
          updatedAt: serverTimestamp(),
        });
        if (myWriterRef && myWriterSnap?.exists() && myWriterSnap.data()?.ownerUid === uid) {
          const prevFollowing =
            typeof myWriterSnap.data()?.followingCount === 'number'
              ? myWriterSnap.data().followingCount
              : 0;
          tx.update(myWriterRef, {
            followingCount: prevFollowing + 1,
            updatedAt: serverTimestamp(),
          });
        }
        return { following: true, followerCount: nextCount };
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `writers/${writerId}/followers/${uid}`);
  }
}

export function subscribeWriterPosts(
  writerId: string,
  canSeeHidden: boolean,
  onPosts: (posts: WriterPost[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  if (isFirestoreQuotaPaused()) {
    onError?.('Xadka akhriska maalinlaha ah ee Firebase wuu buuxsamay.');
    return () => {};
  }

  const postsRef = collection(db, 'writers', writerId, 'posts');
  const q = canSeeHidden
    ? query(postsRef, limit(100))
    : query(postsRef, where('published', '==', true), limit(100));

  const toMillis = (val: unknown): number => {
    if (!val) return 0;
    if (typeof val === 'number') return val;
    if (typeof val === 'object' && val !== null && 'toMillis' in val) {
      return (val as { toMillis: () => number }).toMillis();
    }
    return 0;
  };

  return onSnapshot(
    q,
    (snapshot) => {
      const items: WriterPost[] = snapshot.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<WriterPost, 'id'>),
        }))
        .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onPosts(items);
    },
    (error) => {
      if (isFirestoreQuotaError(error)) {
        markFirestoreQuotaExceeded();
        console.warn(`Writer posts listener paused (quota) for ${writerId}`);
        onError?.('Xadka akhriska maalinlaha ah ee Firebase wuu buuxsamay.');
        return;
      }
      if (isTransientOfflineError(error)) {
        onError?.('Internet ma jiro (Offline).');
        return;
      }
      const msg = error instanceof Error ? error.message : String(error);
      onError?.(msg);
    }
  );
}

export async function createWriterPost(params: {
  writerId: string;
  authorName: string;
  content: string;
  mediaUrl?: string;
  createdBy: string;
  published?: boolean;
}): Promise<string> {
  const { writerId, authorName, content, mediaUrl, createdBy, published = true } = params;
  if (!BLUEPRINT_LIMITS.idPattern.test(writerId) || !BLUEPRINT_LIMITS.idPattern.test(createdBy)) {
    throw new Error('Aqoonsiga qoraaga ma saxna.');
  }

  const cleanContent = sanitizeString(content, BLUEPRINT_LIMITS.writer.postContentMax);
  if (cleanContent.length < BLUEPRINT_LIMITS.writer.postContentMin) {
    throw new Error('Fadlan qor fariinta ama qoraalka ka hor intaadan dirin.');
  }

  const cleanMediaUrl = validateWriterImageUrl(mediaUrl, 'Sawirka qoraalka');
  const cleanAuthorName =
    sanitizeString(authorName, BLUEPRINT_LIMITS.writer.nameMax) || 'Qoraa';

  try {
    const docRef = await addDoc(collection(db, 'writers', writerId, 'posts'), {
      writerId,
      authorName: cleanAuthorName,
      content: cleanContent,
      mediaUrl: cleanMediaUrl,
      likeCount: 0,
      published: Boolean(published),
      createdBy,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `writers/${writerId}/posts`);
  }
}

export async function toggleWriterPostLike(
  uid: string,
  writerId: string,
  postId: string
): Promise<{ liked: boolean; likeCount: number }> {
  if (
    !BLUEPRINT_LIMITS.idPattern.test(uid) ||
    !BLUEPRINT_LIMITS.idPattern.test(writerId) ||
    !BLUEPRINT_LIMITS.idPattern.test(postId)
  ) {
    throw new Error('Aqoonsiga qoraalka ama isticmaalaha ma saxna.');
  }

  const postRef = doc(db, 'writers', writerId, 'posts', postId);
  const likeRef = doc(db, 'writers', writerId, 'posts', postId, 'likes', uid);

  try {
    return await runTransaction(db, async (tx) => {
      const postSnap = await tx.get(postRef);
      if (!postSnap.exists()) {
        throw new Error('Qoraalkan lagama helin kaydka.');
      }
      const likeSnap = await tx.get(likeRef);
      const data = postSnap.data();
      const prevLikes = typeof data.likeCount === 'number' && data.likeCount >= 0 ? data.likeCount : 0;

      if (likeSnap.exists()) {
        const nextLikes = Math.max(0, prevLikes - 1);
        tx.delete(likeRef);
        tx.update(postRef, {
          likeCount: nextLikes,
          updatedAt: serverTimestamp(),
        });
        return { liked: false, likeCount: nextLikes };
      } else {
        const nextLikes = prevLikes + 1;
        tx.set(likeRef, {
          userId: uid,
          writerId,
          postId,
          createdAt: serverTimestamp(),
        });
        tx.update(postRef, {
          likeCount: nextLikes,
          updatedAt: serverTimestamp(),
        });
        return { liked: true, likeCount: nextLikes };
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `writers/${writerId}/posts/${postId}/likes/${uid}`);
  }
}

export async function deleteWriterPost(writerId: string, postId: string): Promise<void> {
  if (!BLUEPRINT_LIMITS.idPattern.test(writerId) || !BLUEPRINT_LIMITS.idPattern.test(postId)) {
    throw new Error('Aqoonsiga qoraalka ma saxna.');
  }
  try {
    await deleteDoc(doc(db, 'writers', writerId, 'posts', postId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `writers/${writerId}/posts/${postId}`);
  }
}

export function matchWriterBooks(
  writer: Pick<WriterProfile, 'id' | 'ownerUid'>,
  books: Book[]
): Book[] {
  const ownerUid = (writer.ownerUid || '').trim();
  return books.filter((b) => {
    if (b.writerId && b.writerId === writer.id) return true;
    return Boolean(ownerUid && b.createdBy === ownerUid);
  });
}

export function findWriterForBook(
  book: Pick<Book, 'writerId' | 'createdBy'>,
  writers: WriterProfile[]
): WriterProfile | undefined {
  if (book.writerId) {
    const direct = writers.find((w) => w.id === book.writerId);
    if (direct) return direct;
  }
  if (book.createdBy) {
    return writers.find((w) => Boolean(w.ownerUid && w.ownerUid === book.createdBy));
  }
  return undefined;
}

export function buildWriterShareUrl(handleOrId: string): string {
  try {
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set('writer', handleOrId);
    return url.toString();
  } catch {
    return typeof window !== 'undefined' ? window.location.href : 'https://maktabada.so';
  }
}

export async function shareWriterProfile(
  writer: Pick<WriterProfile, 'name' | 'handle' | 'bio'>
): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> {
  const url = buildWriterShareUrl(writer.handle);
  const title = `${writer.name} (@${writer.handle}) — maktabada.so`;
  const text = writer.bio
    ? `${writer.name}: "${writer.bio}" · maktabada.so`
    : `Akhri buugagga iyo qoraallada ${writer.name} ee maktabada.so`;

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text, url });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'cancelled';
      }
    }
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(url);
      return 'copied';
    } catch {
      return 'failed';
    }
  }
  return 'failed';
}
