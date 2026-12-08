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

export function requestPersistentBrowserStorage(): void {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) return;
  void navigator.storage
    .persisted()
    .then((already) => {
      if (!already) {
        return navigator.storage.persist();
      }
      return true;
    })
    .catch(() => undefined);
}

function createFirestoreDb(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        localCache: persistentLocalCache({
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

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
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

function isTransientOfflineError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const msg = error.message.toLowerCase();
  const code = (error as { code?: unknown }).code;
  return (
    code === 'unavailable' ||
    msg.includes('client is offline') ||
    msg.includes('unavailable') ||
    msg.includes('network')
  );
}

export async function testConnection(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await getDocFromServer(doc(db, 'test', 'connection'));
      return true;
    } catch (error) {
      if (isTransientOfflineError(error)) {
        if (attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 2000));
          continue;
        }
        console.warn('Firestore connection check: operating in offline/cached mode.');
        return false;
      }
      // Reaching the server (even on permission-denied for test/connection) confirms connectivity
      return true;
    }
  }
  return false;
}

void testConnection();
