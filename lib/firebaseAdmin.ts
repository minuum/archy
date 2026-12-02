import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getStorage } from "firebase-admin/storage";
import fs from "node:fs";
import path from "node:path";

const DEFAULT_BUCKET = "einarch.firebasestorage.app";

function resolveServiceAccount(): Record<string, unknown> | null {
  const inline = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (inline) {
    try {
      const decoded = inline.startsWith("{")
        ? inline
        : Buffer.from(inline, "base64").toString("utf8");
      return JSON.parse(decoded) as Record<string, unknown>;
    } catch {
      return null;
    }
  }

  const credPath =
    process.env.GOOGLE_APPLICATION_CREDENTIALS ||
    path.resolve(process.cwd(), "firebase-service-account.json");
  if (fs.existsSync(credPath)) {
    try {
      return JSON.parse(fs.readFileSync(credPath, "utf8")) as Record<string, unknown>;
    } catch {
      return null;
    }
  }

  return null;
}

function getFirebaseApp(): App | null {
  if (getApps().length > 0) {
    return getApps()[0];
  }
  const sa = resolveServiceAccount();
  if (!sa) return null;

  const bucket = process.env.FIREBASE_STORAGE_BUCKET || DEFAULT_BUCKET;
  return initializeApp({
    credential: cert(sa as Parameters<typeof cert>[0]),
    storageBucket: bucket,
  });
}

export function getFirebaseStorageBucket() {
  const app = getFirebaseApp();
  if (!app) return null;
  const bucketName = process.env.FIREBASE_STORAGE_BUCKET || DEFAULT_BUCKET;
  return getStorage(app).bucket(bucketName);
}
