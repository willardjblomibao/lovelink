import { useEffect, useState } from 'react';

/**
 * Small offline helpers for LoveLink.
 *
 * - A tiny IndexedDB key-value store (it can hold photos as Blobs, which
 *   localStorage can't), used for the chat history cache and the outbox.
 * - useOnline(): whether the browser thinks it's online.
 * - isNetworkError(): tells "no internet" apart from real errors, so we
 *   queue the first and show the second.
 */

const DB_NAME = 'lovelink-offline';
const STORE = 'kv';
let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    dbPromise.catch(() => {
      dbPromise = null;
    });
  }
  return dbPromise;
}

export async function idbGet<T>(key: string): Promise<T | undefined> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return undefined; // private mode / storage blocked: just run without a cache
  }
}

export async function idbSet(key: string, value: unknown): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    /* best effort */
  }
}

/** Wipe everything saved for offline use (on sign-out). */
export function clearOfflineData() {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith('lovelink:')) localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
  dbPromise?.then((db) => db.close()).catch(() => {});
  dbPromise = null;
  try {
    indexedDB.deleteDatabase(DB_NAME);
  } catch {
    /* ignore */
  }
}

/** Small JSON values in localStorage (read synchronously at startup). */
export function lsGet<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function lsSet(key: string, value: unknown) {
  try {
    if (value === null || value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked */
  }
}

export function isOnline() {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

export function useOnline() {
  const [online, setOnline] = useState(isOnline());
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

/** True when an error means "couldn't reach the server", not "the server said no". */
export function isNetworkError(err: { message?: string; code?: string } | null | undefined) {
  if (!isOnline()) return true;
  if (!err) return false;
  const msg = err.message ?? '';
  return /failed to fetch|networkerror|network request failed|load failed|fetch failed|timed? ?out|ERR_INTERNET|ERR_NETWORK/i.test(msg);
}
