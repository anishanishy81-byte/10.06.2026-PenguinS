import { initializeApp, getApp, getApps, cert, App } from "firebase-admin/app";
import { getAuth, Auth } from "firebase-admin/auth";
import { getFirestore, Firestore } from "firebase-admin/firestore";
import { getStorage, Storage } from "firebase-admin/storage";
import {
  assertProductionSecretPolicy,
  parseFirebaseServiceAccountOrThrow,
} from "@/lib/secrets-policy";

let _app: App | null = null;
let _auth: Auth | null = null;
let _db: Firestore | null = null;
const ADMIN_APP_NAME = "penguin-scribe-admin";

function getAdminApp(): App {
  if (_app) return _app;

  assertProductionSecretPolicy();

  const existingNamedApp = getApps().find((app) => app.name === ADMIN_APP_NAME);
  if (existingNamedApp) {
    _app = existingNamedApp;
    return _app;
  }

  try {
    // Support both service account JSON string and individual env vars.
    if (process.env.FIREBASE_SERVICE_ACCOUNT_KEY) {
      const serviceAccount = parseFirebaseServiceAccountOrThrow();
      const serviceAccountForCert = {
        projectId: serviceAccount.project_id,
        clientEmail: serviceAccount.client_email,
        privateKey: serviceAccount.private_key,
      };
      _app = initializeApp(
        {
          credential: cert(serviceAccountForCert),
          storageBucket:
            process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ||
            `${serviceAccount.project_id}.firebasestorage.app`,
        },
        ADMIN_APP_NAME
      );
    } else {
      const projectId = (process.env.FIREBASE_PROJECT_ID || "").trim();
      const clientEmail = (process.env.FIREBASE_CLIENT_EMAIL || "").trim();
      const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n") || "";

      if (!projectId || !clientEmail || !privateKey) {
        throw new Error("Missing FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY");
      }

      _app = initializeApp(
        {
          credential: cert({
            projectId,
            clientEmail,
            privateKey,
          }),
          storageBucket:
            process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ||
            `${projectId}.firebasestorage.app`,
        },
        ADMIN_APP_NAME
      );
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown firebase-admin init error";
    console.error("[security] Firebase Admin initialization failed", {
      nodeEnv: process.env.NODE_ENV || "unknown",
      hasServiceAccountKey: Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_KEY),
      hasProjectId: Boolean(process.env.FIREBASE_PROJECT_ID),
      hasClientEmail: Boolean(process.env.FIREBASE_CLIENT_EMAIL),
      hasPrivateKey: Boolean(process.env.FIREBASE_PRIVATE_KEY),
      error: message,
    });
    throw new Error("Server configuration error.");
  }

  return _app;
}

export function getAdminAuth(): Auth {
  if (!_auth) {
    _auth = getAuth(getAdminApp());
  }
  return _auth;
}

export function getAdminDb(): Firestore {
  if (!_db) {
    _db = getFirestore(getAdminApp());
  }
  return _db;
}

let _storage: Storage | null = null;
export function getAdminStorage(): Storage {
  if (!_storage) {
    _storage = getStorage(getAdminApp());
  }
  return _storage;
}

// For backward compatibility - lazy getters
export const adminAuth = new Proxy({} as Auth, {
  get(_, prop) {
    return (getAdminAuth() as any)[prop];
  },
});

export const adminDb = new Proxy({} as Firestore, {
  get(_, prop) {
    return (getAdminDb() as any)[prop];
  },
});

export const adminStorage = new Proxy({} as Storage, {
  get(_, prop) {
    return (getAdminStorage() as any)[prop];
  },
});
