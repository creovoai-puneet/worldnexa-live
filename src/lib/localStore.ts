import { DEV_CONFIG } from './devConfig';
import { createInitialMockDatabase, type LocalDatabaseSnapshot } from './mockCatalog';

const DB_KEY = `${DEV_CONFIG.localStoragePrefix}db`;
const SESSION_KEY = `${DEV_CONFIG.localStoragePrefix}session_uid`;

let memoryFallback: LocalDatabaseSnapshot | null = null;

export function readLocalDb(): LocalDatabaseSnapshot {
  try {
    const raw = window.localStorage.getItem(DB_KEY);
    if (raw) {
      return JSON.parse(raw) as LocalDatabaseSnapshot;
    }
  } catch {
    // Fall back to in-memory copy when storage is unavailable.
  }
  if (!memoryFallback) {
    memoryFallback = createInitialMockDatabase();
    writeLocalDb(memoryFallback);
  }
  return memoryFallback;
}

export function writeLocalDb(next: LocalDatabaseSnapshot): void {
  memoryFallback = next;
  try {
    window.localStorage.setItem(DB_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors in restricted sandboxes.
  }
}

export function resetLocalDb(): LocalDatabaseSnapshot {
  const fresh = createInitialMockDatabase();
  writeLocalDb(fresh);
  return fresh;
}

export function getLocalSessionUid(): string | null {
  try {
    return window.localStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}

export function setLocalSessionUid(uid: string | null): void {
  try {
    if (uid) {
      window.localStorage.setItem(SESSION_KEY, uid);
    } else {
      window.localStorage.removeItem(SESSION_KEY);
    }
  } catch {
    // Ignore storage errors.
  }
}
