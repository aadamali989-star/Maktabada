import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  getAuth,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  setPersistence,
  type Auth,
} from 'firebase/auth';
import {
  CACHE_SIZE_UNLIMITED,
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import { getDatabase, type Database } from 'firebase/database';
import firebaseConfig from '../firebase-applet-config.json';

const RTDB_URL = 'https://maktada-1d6f0-default-rtdb.firebaseio.com';

const appConfig = {
  ...firebaseConfig,
  databaseURL: RTDB_URL,
};

export const app = initializeApp(appConfig);

function createPersistentAuth(): Auth {
  try {
    return initializeAuth(app, {
      persistence: [indexedDBLocalPersistence, browserLocalPersistence],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    const existing = getAuth(app);
    void setPersistence(existing, indexedDBLocalPersistence).catch(() =>
      setPersistence(existing, browserLocalPersistence).catch(() =>
        setPersistence(existing, browserSessionPersistence).catch(() => undefined)
      )
    );
    return existing;
  }
}

export const auth = createPersistentAuth();
export const googleProvider = new GoogleAuthProvider();

export async function ensureLocalAuthPersistence(): Promise<void> {
  try {
    await setPersistence(auth, indexedDBLocalPersistence);
  } catch {
    try {
      await setPersistence(auth, browserLocalPersistence);
    } catch {
      // Ignore restricted private-mode storage
    }
  }
}

export interface DeviceStorageEstimate {
  usageBytes: number;
  quotaBytes: number;
  persisted: boolean;
  supported: boolean;
}

export async function requestPersistentBrowserStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) return false;
  try {
    const already = await navigator.storage.persisted();
    if (already) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export async function getDeviceStorageEstimate(): Promise<DeviceStorageEstimate> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) {
    return { usageBytes: 0, quotaBytes: 0, persisted: false, supported: false };
  }
  try {
    const [est, persisted] = await Promise.all([
      navigator.storage.estimate(),
      navigator.storage.persisted ? navigator.storage.persisted().catch(() => false) : Promise.resolve(false),
    ]);
    return {
      usageBytes: typeof est.usage === 'number' ? est.usage : 0,
      quotaBytes: typeof est.quota === 'number' ? est.quota : 0,
      persisted: Boolean(persisted),
      supported: true,
    };
  } catch {
    return { usageBytes: 0, quotaBytes: 0, persisted: false, supported: false };
  }
}

function createFirestoreDb(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        localCache: persistentLocalCache({
          cacheSizeBytes: CACHE_SIZE_UNLIMITED,
          tabManager: persistentMultipleTabManager(),
        }),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    try {
      return initializeFirestore(
        app,
        {
          experimentalForceLongPolling: true,
          localCache: memoryLocalCache(),
        },
        firebaseConfig.firestoreDatabaseId
      );
    } catch {
      return getFirestore(app, firebaseConfig.firestoreDatabaseId);
    }
  }
}

export const db = createFirestoreDb();
export const storage = getStorage(app);
storage.maxUploadRetryTime = 10000;
storage.maxOperationRetryTime = 10000;

let rtdbInstance: Database | null = null;
try {
  rtdbInstance = getDatabase(app, RTDB_URL);
} catch {
  rtdbInstance = null;
}
export const rtdb = rtdbInstance;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export const FIRESTORE_QUOTA_EVENT = 'maktabada-firestore-quota';
const QUOTA_PAUSE_STORAGE_KEY = 'maktabada_firestore_quota_pause_v1';
const QUOTA_COOLDOWN_MS = 15 * 60 * 1000;

function readPersistedQuotaPauseUntil(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(QUOTA_PAUSE_STORAGE_KEY);
    const val = raw ? Number(raw) : 0;
    return Number.isFinite(val) && val > Date.now() ? val : 0;
  } catch {
    return 0;
  }
}

let quotaPausedUntilMs = readPersistedQuotaPauseUntil();
let lastQuotaEventAtMs = 0;

export function isTransientOfflineError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  const code = String((error as { code?: unknown }).code || '').toLowerCase();
  return (
    code === 'unavailable' ||
    msg.includes('client is offline') ||
    msg.includes('unavailable') ||
    msg.includes('network')
  );
}

export function isFirestoreQuotaError(error: unknown): boolean {
  if (!error) return false;
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  const code =
    typeof error === 'object' && error !== null
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  return (
    code === 'resource-exhausted' ||
    msg.includes('quota limit exceeded') ||
    msg.includes('quota exceeded') ||
    msg.includes('free daily read units') ||
    msg.includes('resource-exhausted') ||
    msg.includes('xadka akhriska maalinlaha')
  );
}

export function isFirestoreQuotaPaused(): boolean {
  if (quotaPausedUntilMs <= 0) {
    quotaPausedUntilMs = readPersistedQuotaPauseUntil();
  }
  if (Date.now() >= quotaPausedUntilMs) {
    if (quotaPausedUntilMs !== 0 && typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(QUOTA_PAUSE_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
    }
    quotaPausedUntilMs = 0;
    return false;
  }
  return true;
}

export function markFirestoreQuotaExceeded(): void {
  const now = Date.now();
  quotaPausedUntilMs = now + QUOTA_COOLDOWN_MS;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(QUOTA_PAUSE_STORAGE_KEY, String(quotaPausedUntilMs));
    } catch {
      // Ignore storage errors
    }
    if (now - lastQuotaEventAtMs > 10000) {
      lastQuotaEventAtMs = now;
      window.dispatchEvent(new CustomEvent(FIRESTORE_QUOTA_EVENT));
    }
  }
}

export function clearFirestoreQuotaPause(): void {
  quotaPausedUntilMs = 0;
  lastQuotaEventAtMs = 0;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(QUOTA_PAUSE_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  if (isFirestoreQuotaError(error)) {
    markFirestoreQuotaExceeded();
    console.warn(`Firestore free-tier quota reached during ${operationType} on ${path || 'unknown'}.`);
    throw new Error(
      'Xadka akhriska maalinlaha ah ee kaydka (Firebase Free Quota) wuu buuxsamay. Xogta ku kaydsan qalabkaaga ayaad sii isticmaalaysaa.'
    );
  }

  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }
  if (isFirestoreQuotaPaused()) {
    return false;
  }

  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      markFirestoreQuotaExceeded();
      console.warn('Firestore connection check: daily quota limit reached; operating from local cache.');
      return false;
    }
    if (isTransientOfflineError(error)) {
      console.warn('Firestore connection check: operating in offline/cached mode.');
      return false;
    }
    // Reaching the server (even on permission-denied for test/connection) confirms connectivity
    return true;
  }
}

void testConnection();
