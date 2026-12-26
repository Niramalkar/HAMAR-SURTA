import { collection, doc, getDoc, getDocs } from 'firebase/firestore';
import { getDownloadURL, ref as storageRef } from 'firebase/storage';
import { db, storage } from '../firebase';
import { resolveAssetUrl } from './accessControl';
import { parseVirtualMediaRef, reassembleBase64Chunks } from './cloudMedia';
import { isFirebaseStorageUrl, isGsUri } from './reelsEngine';

const MAX_CACHED_OBJECT_URLS = 10;

const LOCAL_IDB_NAME = 'hamar_surta_local_media_v1';
const LOCAL_IDB_STORE = 'media_blobs';

interface StoredLocalBlobRecord {
  mediaId: string;
  mimeType: string;
  filename: string;
  size: number;
  bytes?: ArrayBuffer;
  blob?: Blob;
  createdAtMs: number;
}

const resolvedObjectUrlCache = new Map<string, string>();
const resolvedStorageUrlCache = new Map<string, string>();
const inFlightResolutions = new Map<string, Promise<string>>();

function setCachedObjectUrl(key: string, objectUrl: string): void {
  if (resolvedObjectUrlCache.has(key)) {
    resolvedObjectUrlCache.delete(key);
  }
  resolvedObjectUrlCache.set(key, objectUrl);

  // Evict oldest unused blob URLs to protect mobile RAM during long Reels scrolling
  while (resolvedObjectUrlCache.size > MAX_CACHED_OBJECT_URLS) {
    const oldestKey = resolvedObjectUrlCache.keys().next().value;
    if (!oldestKey || oldestKey === key) break;
    const oldestUrl = resolvedObjectUrlCache.get(oldestKey);
    resolvedObjectUrlCache.delete(oldestKey);
    if (oldestUrl && oldestUrl.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(oldestUrl);
      } catch {
        // Ignore revoke errors
      }
    }
  }
}

function openLocalMediaDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('indexeddb_unavailable'));
      return;
    }
    const req = indexedDB.open(LOCAL_IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const database = req.result;
      if (!database.objectStoreNames.contains(LOCAL_IDB_STORE)) {
        database.createObjectStore(LOCAL_IDB_STORE, { keyPath: 'mediaId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('indexeddb_open_failed'));
  });
}

async function requestPersistentStorageBestEffort(): Promise<void> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      await navigator.storage.persist();
    }
  } catch {
    // Ignore storage persistence request rejections in restricted contexts
  }
}

export async function saveLocalMediaBlob(
  mediaId: string,
  blob: Blob,
  filename: string,
  mimeType?: string
): Promise<void> {
  // Read bytes BEFORE opening IndexedDB transaction so mobile Safari/WebViews never throw DataCloneError or close tx prematurely
  const resolvedMime = mimeType || blob.type || 'application/octet-stream';
  const bytes = await blob.arrayBuffer();
  void requestPersistentStorageBestEffort();

  const database = await openLocalMediaDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = database.transaction(LOCAL_IDB_STORE, 'readwrite');
      const store = tx.objectStore(LOCAL_IDB_STORE);
      const record: StoredLocalBlobRecord = {
        mediaId,
        mimeType: resolvedMime,
        filename,
        size: bytes.byteLength,
        bytes,
        createdAtMs: Date.now(),
      };
      const putReq = store.put(record);
      putReq.onerror = () => reject(putReq.error || new Error('indexeddb_put_failed'));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('indexeddb_tx_failed'));
    });
  } finally {
    database.close();
  }
}

export async function getLocalMediaBlob(mediaId: string): Promise<Blob | null> {
  const database = await openLocalMediaDb();
  try {
    return await new Promise<Blob | null>((resolve, reject) => {
      const tx = database.transaction(LOCAL_IDB_STORE, 'readonly');
      const store = tx.objectStore(LOCAL_IDB_STORE);
      const getReq = store.get(mediaId);
      getReq.onsuccess = () => {
        const result = getReq.result as StoredLocalBlobRecord | undefined;
        if (!result) {
          resolve(null);
          return;
        }
        if (result.bytes instanceof ArrayBuffer) {
          resolve(
            new Blob([result.bytes], {
              type: result.mimeType || 'application/octet-stream',
            })
          );
          return;
        }
        if (result.blob instanceof Blob) {
          resolve(result.blob);
          return;
        }
        resolve(null);
      };
      getReq.onerror = () => reject(getReq.error || new Error('indexeddb_get_failed'));
    });
  } catch {
    return null;
  } finally {
    database.close();
  }
}

export async function deleteLocalMediaBlob(mediaId: string): Promise<void> {
  try {
    const database = await openLocalMediaDb();
    try {
      await new Promise<void>((resolve) => {
        const tx = database.transaction(LOCAL_IDB_STORE, 'readwrite');
        tx.objectStore(LOCAL_IDB_STORE).delete(mediaId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } finally {
      database.close();
    }
  } catch {
    // Ignore IDB cleanup failure
  }
}

export async function fetchCloudMediaBlob(mediaId: string): Promise<Blob | null> {
  const cacheKey = `cloud_${mediaId}`;
  const cachedBlob = await getLocalMediaBlob(cacheKey).catch(() => null);
  if (cachedBlob && cachedBlob.size > 0) {
    return cachedBlob;
  }

  const metaSnap = await getDoc(doc(db, 'cloud_media', mediaId));
  if (!metaSnap.exists()) return null;

  const meta = metaSnap.data() as {
    mimeType?: string;
    chunkCount?: number;
    filename?: string;
    isPrivate?: boolean;
  };
  const mimeType = String(meta.mimeType || 'application/octet-stream');
  const expectedCount = Number(meta.chunkCount || 0);

  const chunksSnap = await getDocs(collection(db, 'cloud_media', mediaId, 'chunks'));
  const chunkEntries: Array<{ index: number; data: string }> = [];
  chunksSnap.forEach((docSnap) => {
    const d = docSnap.data() as { index?: number; data?: string };
    const idx =
      typeof d.index === 'number' ? d.index : Number.parseInt(docSnap.id, 10) || 0;
    chunkEntries.push({
      index: idx,
      data: String(d.data || ''),
    });
  });

  if (expectedCount > 0 && chunkEntries.length === 0) {
    for (let i = 0; i < expectedCount; i++) {
      const cSnap = await getDoc(doc(db, 'cloud_media', mediaId, 'chunks', String(i)));
      if (cSnap.exists()) {
        const d = cSnap.data() as { data?: string };
        chunkEntries.push({ index: i, data: String(d.data || '') });
      }
    }
  }

  chunkEntries.sort((a, b) => a.index - b.index);
  const bytes = reassembleBase64Chunks(chunkEntries.map((c) => c.data));
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: mimeType });

  if (meta.isPrivate === false && blob.size > 0) {
    void saveLocalMediaBlob(cacheKey, blob, String(meta.filename || mediaId), mimeType).catch(
      () => {}
    );
  }
  return blob;
}

export function peekCachedMediaUrl(rawUrl: string): string | null {
  if (!rawUrl) return '';
  if (isGsUri(rawUrl)) {
    return resolvedStorageUrlCache.get(rawUrl.trim()) || null;
  }
  if (!parseVirtualMediaRef(rawUrl)) return resolveAssetUrl(rawUrl);
  const cached = resolvedObjectUrlCache.get(rawUrl);
  if (cached) {
    // Refresh LRU position
    resolvedObjectUrlCache.delete(rawUrl);
    resolvedObjectUrlCache.set(rawUrl, cached);
    return cached;
  }
  return null;
}

export async function refreshFirebaseStorageUrl(rawUrl: string): Promise<string> {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  if (!isFirebaseStorageUrl(trimmed)) return resolveAssetUrl(trimmed);
  try {
    const fresh = await getDownloadURL(storageRef(storage, trimmed));
    if (fresh) {
      resolvedStorageUrlCache.set(trimmed, fresh);
      return fresh;
    }
  } catch {
    // Caller handles fallback error diagnosis
  }
  return isGsUri(trimmed) ? '' : trimmed;
}

export async function diagnoseVideoUrlError(
  rawUrl: string | undefined | null
): Promise<number | null> {
  if (!rawUrl || typeof fetch === 'undefined') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('blob:') || trimmed.startsWith('data:')) return null;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return null;

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 4500);
    try {
      const resp = await fetch(trimmed, {
        method: 'GET',
        headers: { Range: 'bytes=0-1' },
        signal: controller.signal,
      });
      return resp.status;
    } finally {
      window.clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

export async function resolveMediaBlob(rawUrl: string): Promise<Blob | null> {
  const ref = parseVirtualMediaRef(rawUrl);
  if (!ref) return null;
  if (ref.scheme === 'hs-local') {
    return getLocalMediaBlob(ref.mediaId);
  }
  return fetchCloudMediaBlob(ref.mediaId);
}

export async function resolvePlayableMediaUrl(rawUrl: string): Promise<string> {
  const normalized = resolveAssetUrl(rawUrl);
  if (!normalized) return '';

  // Convert gs:// Firebase Storage URIs into playable HTTPS download URLs
  if (isGsUri(normalized)) {
    const cachedGs = resolvedStorageUrlCache.get(normalized);
    if (cachedGs) return cachedGs;
    const existingGsPromise = inFlightResolutions.get(normalized);
    if (existingGsPromise) return existingGsPromise;
    const gsJob = (async () => {
      try {
        return await refreshFirebaseStorageUrl(normalized);
      } finally {
        inFlightResolutions.delete(normalized);
      }
    })();
    inFlightResolutions.set(normalized, gsJob);
    return gsJob;
  }

  const ref = parseVirtualMediaRef(normalized);
  if (!ref) return normalized;

  const cached = resolvedObjectUrlCache.get(normalized);
  if (cached) {
    resolvedObjectUrlCache.delete(normalized);
    resolvedObjectUrlCache.set(normalized, cached);
    return cached;
  }

  const existingPromise = inFlightResolutions.get(normalized);
  if (existingPromise) return existingPromise;

  const job = (async () => {
    try {
      const blob = await resolveMediaBlob(normalized);
      if (!blob || blob.size <= 0) return '';
      const objectUrl = URL.createObjectURL(blob);
      setCachedObjectUrl(normalized, objectUrl);
      return objectUrl;
    } finally {
      inFlightResolutions.delete(normalized);
    }
  })();

  inFlightResolutions.set(normalized, job);
  return job;
}

export function preloadCloudMediaHint(rawUrl: string | undefined | null): void {
  if (!rawUrl) return;
  const normalized = resolveAssetUrl(rawUrl);
  if (!normalized) return;
  if (!isGsUri(normalized) && !parseVirtualMediaRef(normalized)) return;
  if (peekCachedMediaUrl(normalized)) return;
  void resolvePlayableMediaUrl(normalized).catch(() => {});
}
