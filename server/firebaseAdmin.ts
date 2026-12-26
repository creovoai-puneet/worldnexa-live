import fs from 'node:fs';
import path from 'node:path';
import { getApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';

interface FirebaseAppletConfig {
  projectId: string;
}

let cachedConfig: FirebaseAppletConfig | null = null;
let cachedApp: App | null = null;
let cachedAuth: Auth | null = null;

function readFirebaseAppletConfig(): FirebaseAppletConfig {
  if (cachedConfig) return cachedConfig;
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (!fs.existsSync(configPath)) {
    throw new Error('firebase-applet-config.json is missing.');
  }
  const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as Partial<FirebaseAppletConfig>;
  const projectId = typeof parsed.projectId === 'string' ? parsed.projectId.trim() : '';

  if (!projectId || projectId === 'remixed-project-id') {
    throw new Error('firebase-applet-config.json contains placeholder values.');
  }

  cachedConfig = { projectId };
  return cachedConfig;
}

/**
 * Initializes Firebase Admin SDK solely with projectId for zero-IAM
 * cryptographic verification of Firebase ID tokens (verifyIdToken).
 * No Firestore Admin SDK or IAM-gated APIs are used here.
 */
export function getAdminApp(): App {
  if (cachedApp) return cachedApp;
  const config = readFirebaseAppletConfig();
  cachedApp = getApps().length > 0 ? getApp() : initializeApp({ projectId: config.projectId });
  return cachedApp;
}

export function getAdminAuth(): Auth {
  if (cachedAuth) return cachedAuth;
  cachedAuth = getAuth(getAdminApp());
  return cachedAuth;
}
