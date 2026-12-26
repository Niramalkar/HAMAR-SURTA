import { auth } from '../firebase';
import { FIELD_LIMITS, type AppSettings } from '../types';
import { resolveAssetUrl } from '../utils/accessControl';
import { parseVirtualMediaRef, formatCloudErrorMessage } from '../utils/cloudMedia';
import { resolveMediaBlob } from '../utils/cloudMediaCache';
import {
  firebaseCloudUploadAdmitterBackground,
  firebaseCloudUploadMedia,
  firebaseCloudUploadPrivateMedia,
  handleFirebaseCloudFetch,
  isFirebaseCloudMode,
  subscribeFirebaseCloudEvents,
  type ResumableUploadHooks,
} from './firebaseCloudBridge';
import {
  isStaticHostMode,
  staticUploadMedia,
  staticUploadPrivateMedia,
  subscribeStaticEvents,
} from './staticHostBridge';

// Session Bearer token held strictly in JS memory (never localStorage/sessionStorage)
let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null) {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export function makeId(prefix = 'hs'): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function extractHashtags(text: string): string[] {
  const matches = text.match(/#[\p{L}\p{N}_]+/gu) || [];
  const unique = Array.from(new Set(matches.map((t) => t.slice(0, 60))));
  return unique.slice(0, FIELD_LIMITS.maxHashtags);
}

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export function formatHindiDateTime(ms?: number | null): string {
  if (!ms) return 'अभी-अभी';
  return new Intl.DateTimeFormat('hi-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

export function formatRelativeTime(ms?: number | null): string {
  if (!ms) return 'अभी';
  const diffSec = Math.floor((Date.now() - ms) / 1000);
  if (diffSec < 60) return 'अभी-अभी';
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min} मिनट पहले`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} घंटे पहले`;
  const days = Math.floor(hr / 24);
  if (days < 7) return `${days} दिन पहले`;
  return formatHindiDateTime(ms);
}

export async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const useCloudBridge = isFirebaseCloudMode() || url.includes('qrSig=cloud');
  const headers = new Headers(options.headers || {});
  if (inMemoryToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const resp = useCloudBridge
    ? await handleFirebaseCloudFetch(url, { ...options, headers })
    : await fetch(url, { credentials: 'same-origin', ...options, headers });
  const data = await resp.json().catch(() => ({})) as { error?: string; code?: string };
  if (!resp.ok) {
    if (typeof window !== 'undefined') {
      if (data.code === 'USER_BLOCKED') {
        window.dispatchEvent(
          new CustomEvent('hs:user-blocked', { detail: { reason: data.error || '' } })
        );
      } else if (resp.status === 401) {
        if (isFirebaseCloudMode()) {
          await auth.authStateReady().catch(() => {});
          if (!auth.currentUser) {
            window.dispatchEvent(new CustomEvent('hs:auth-expired'));
          }
        } else if (inMemoryToken) {
          window.dispatchEvent(new CustomEvent('hs:auth-expired'));
        }
      }
    }
    throw new Error(formatCloudErrorMessage(data.error || 'अनुरोध असफल रहा।'));
  }
  return data as T;
}

export interface LiveEventHandlers {
  isAdmin?: boolean;
  onConnected?: (payload: { appSettings?: AppSettings }) => void;
  onSettingsUpdated?: (appSettings: AppSettings) => void;
  onUserStatusChanged?: (payload: {
    uid: string;
    isApproved: boolean;
    isBlocked: boolean;
    blockedReason?: string;
  }) => void;
  onFeedUpdated?: (payload: { reason?: string; postId?: string }) => void;
  onAdmissionUpdated?: (payload: { pendingCount: number; newPendingNames?: string[] }) => void;
  onAdmissionStatusChanged?: (status: 'pending' | 'approved' | 'rejected') => void;
}

export function openLiveEventStream(handlers: LiveEventHandlers): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }
  if (isFirebaseCloudMode()) {
    return subscribeFirebaseCloudEvents(handlers);
  }
  if (isStaticHostMode()) {
    return subscribeStaticEvents(inMemoryToken, handlers);
  }
  if (typeof EventSource === 'undefined') {
    return () => {};
  }
  const qs = inMemoryToken ? `?token=${encodeURIComponent(inMemoryToken)}` : '';
  const es = new EventSource(`/api/events/stream${qs}`);

  es.addEventListener('connected', (ev) => {
    try {
      const parsed = JSON.parse((ev as MessageEvent).data) as { appSettings?: AppSettings };
      handlers.onConnected?.(parsed);
    } catch {
      // Ignore malformed frame
    }
  });

  es.addEventListener('settings_updated', (ev) => {
    try {
      const parsed = JSON.parse((ev as MessageEvent).data) as { appSettings?: AppSettings };
      if (parsed.appSettings) handlers.onSettingsUpdated?.(parsed.appSettings);
    } catch {
      // Ignore malformed frame
    }
  });

  es.addEventListener('user_status_changed', (ev) => {
    try {
      const parsed = JSON.parse((ev as MessageEvent).data) as {
        uid: string;
        isApproved: boolean;
        isBlocked: boolean;
        blockedReason?: string;
      };
      handlers.onUserStatusChanged?.(parsed);
    } catch {
      // Ignore malformed frame
    }
  });

  es.addEventListener('feed_updated', (ev) => {
    try {
      const parsed = JSON.parse((ev as MessageEvent).data) as { reason?: string; postId?: string };
      handlers.onFeedUpdated?.(parsed);
    } catch {
      // Ignore malformed frame
    }
  });

  return () => {
    es.close();
  };
}

export async function uploadAdmitterBackground(
  file: File
): Promise<{ appSettings: AppSettings; url: string }> {
  if (isFirebaseCloudMode()) {
    return firebaseCloudUploadAdmitterBackground(file);
  }
  const form = new FormData();
  form.append('file', file, file.name);
  return apiFetch<{ appSettings: AppSettings; url: string }>('/api/admitter/background-upload', {
    method: 'POST',
    body: form,
  });
}

export function uploadPublicMediaWithProgress(
  file: File | Blob,
  filename: string,
  onProgress?: (percent: number, loadedBytes: number, totalBytes: number) => void,
  purpose: 'media' | 'avatar' = 'media',
  hooks?: ResumableUploadHooks
): Promise<{ url: string; signedUrl: string; size: number }> {
  return new Promise((resolve, reject) => {
    if (!inMemoryToken && !isFirebaseCloudMode()) {
      reject(new Error('अपलोड करने के लिए लॉगिन आवश्यक है।'));
      return;
    }
    if (isFirebaseCloudMode()) {
      firebaseCloudUploadMedia(file, filename, onProgress, purpose, hooks)
        .then(resolve)
        .catch((err) => reject(new Error(formatCloudErrorMessage(err))));
      return;
    }
    if (isStaticHostMode()) {
      onProgress?.(30, Math.round((file.size || 100) * 0.3), file.size || 100);
      staticUploadMedia(file, filename, purpose)
        .then((res) => {
          onProgress?.(100, res.size, res.size);
          resolve(res);
        })
        .catch(reject);
      return;
    }
    const form = new FormData();
    form.append('file', file, filename);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/media/upload?purpose=${purpose}`);
    xhr.setRequestHeader('Authorization', `Bearer ${inMemoryToken}`);
    xhr.timeout = 0;

    hooks?.onTaskCreated?.({
      pause: () => false,
      resume: () => false,
      cancel: () => {
        xhr.abort();
        hooks?.onStateChange?.('canceled');
        return true;
      },
    });

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        const pct = Math.min(100, Math.round((ev.loaded / ev.total) * 100));
        onProgress(pct, ev.loaded, ev.total);
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(parsed);
        } else {
          reject(new Error(parsed.error || 'अपलोड असफल रहा।'));
        }
      } catch {
        reject(new Error('सर्वर प्रतिक्रिया पढ़ने में समस्या हुई।'));
      }
    };

    xhr.onabort = () => reject(new Error('अपलोड रद्द कर दिया गया।'));
    xhr.onerror = () => reject(new Error('नेटवर्क त्रुटि: अपलोड नहीं हो सका।'));
    xhr.send(form);
  });
}

export function uploadPrivateMediaWithProgress(
  file: File | Blob,
  mediaId: string,
  title: string,
  caption: string,
  filename: string,
  onProgress?: (percent: number) => void
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    if (!inMemoryToken && !isFirebaseCloudMode()) {
      reject(new Error('अपलोड करने के लिए लॉगिन आवश्यक है।'));
      return;
    }
    if (isFirebaseCloudMode()) {
      firebaseCloudUploadPrivateMedia(file, mediaId, title, caption, filename, onProgress)
        .then(resolve)
        .catch((err) => reject(new Error(formatCloudErrorMessage(err))));
      return;
    }
    if (isStaticHostMode()) {
      onProgress?.(35);
      staticUploadPrivateMedia(file, mediaId, title, caption, inMemoryToken!)
        .then((res) => {
          onProgress?.(100);
          resolve(res);
        })
        .catch(reject);
      return;
    }
    const form = new FormData();
    form.append('mediaId', mediaId);
    form.append('title', title);
    form.append('caption', caption);
    form.append('file', file, filename);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/private-media/upload');
    xhr.setRequestHeader('Authorization', `Bearer ${inMemoryToken}`);
    xhr.timeout = 0;

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(Math.min(100, Math.round((ev.loaded / ev.total) * 100)));
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(parsed);
        } else {
          reject(new Error(parsed.error || 'प्राइवेट अपलोड असफल रहा।'));
        }
      } catch {
        reject(new Error('सर्वर त्रुटि।'));
      }
    };

    xhr.onerror = () => reject(new Error('नेटवर्क त्रुटि।'));
    xhr.send(form);
  });
}

export async function downloadProtectedFile(url: string, filename: string): Promise<'blob' | 'direct'> {
  const normalizedUrl = resolveAssetUrl(url);
  let blob: Blob | null = null;
  if (parseVirtualMediaRef(normalizedUrl)) {
    blob = await resolveMediaBlob(normalizedUrl);
    if (!blob) {
      throw new Error('यह फ़ाइल क्लाउड/लोकल स्टोरेज में उपलब्ध नहीं है।');
    }
  } else {
    const isCrossOriginHttp =
      /^https?:\/\//i.test(normalizedUrl) &&
      typeof window !== 'undefined' &&
      !normalizedUrl.startsWith(window.location.origin);
    const headers: HeadersInit = {};
    if (inMemoryToken && !isCrossOriginHttp) {
      headers['Authorization'] = `Bearer ${inMemoryToken}`;
    }
    const targetUrl = normalizedUrl.startsWith('/api/media/')
      ? `${normalizedUrl}${normalizedUrl.includes('?') ? '&' : '?'}download=1`
      : normalizedUrl;
    try {
      const resp = await fetch(targetUrl, {
        headers,
        mode: isCrossOriginHttp ? 'cors' : 'same-origin',
      });
      if (!resp.ok) {
        const errBody = await resp.json().catch(() => ({})) as { error?: string };
        throw new Error(errBody.error || 'फ़ाइल डाउनलोड करने की अनुमति नहीं है या फ़ाइल उपलब्ध नहीं है।');
      }
      blob = await resp.blob();
    } catch (err) {
      // Cross-origin Firebase Storage URLs without CORS headers can still trigger direct download via anchor
      if (isCrossOriginHttp && !(err instanceof Error && err.message.includes('अनुमति नहीं है'))) {
        const directLink = document.createElement('a');
        directLink.href = targetUrl;
        directLink.download = filename;
        directLink.rel = 'noopener noreferrer';
        document.body.appendChild(directLink);
        directLink.click();
        document.body.removeChild(directLink);
        return 'direct';
      }
      throw err instanceof Error ? err : new Error('फ़ाइल डाउनलोड असफल रहा। कृपया पुनः प्रयास करें।');
    }
  }
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
  return 'blob';
}
