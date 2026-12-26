export const MAX_FIRESTORE_FALLBACK_BYTES = 50 * 1024 * 1024;
export const MAX_STORAGE_OTHER_BYTES = 50 * 1024 * 1024;
export const MAX_STORAGE_VIDEO_BYTES = 1024 * 1024 * 1024; // 1 GB

export const UPLOAD_SESSIONS_STORAGE_KEY = 'hamar_surta_upload_sessions_v1';

export type UploadSessionStatus =
  | 'queued'
  | 'uploading'
  | 'paused'
  | 'publishing'
  | 'completed'
  | 'failed'
  | 'canceled';

export interface UploadSessionRecord {
  id: string;
  fingerprint: string;
  fileName: string;
  mimeType: string;
  totalBytes: number;
  loadedBytes: number;
  percent: number;
  status: UploadSessionStatus;
  error?: string;
  storagePath?: string;
  requiresFirebaseStorage: boolean;
  updatedAtMs: number;
}

export interface UploadTaskController {
  pause: () => boolean;
  resume: () => boolean;
  cancel: () => boolean;
}

const VIDEO_EXT_MIME_MAP: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.3gp': 'video/3gpp',
  '.ogv': 'video/ogg',
};

export function normalizeVideoMimeType(filename: string, rawMime = ''): string {
  const cleanMime = String(rawMime || '').split(';')[0].trim().toLowerCase();
  if (cleanMime.startsWith('video/')) {
    return cleanMime;
  }
  const cleanName = String(filename || '').trim().split('?')[0].split('#')[0].toLowerCase();
  const dotIdx = cleanName.lastIndexOf('.');
  if (dotIdx !== -1) {
    const ext = cleanName.slice(dotIdx);
    if (VIDEO_EXT_MIME_MAP[ext]) {
      return VIDEO_EXT_MIME_MAP[ext];
    }
  }
  return cleanMime || 'application/octet-stream';
}

export function isVideoMimeOrName(mimeType: string, filename: string): boolean {
  const normalized = normalizeVideoMimeType(filename, mimeType);
  return normalized.startsWith('video/');
}

export function buildUploadFingerprint(file: {
  name: string;
  size: number;
  lastModified?: number;
}): string {
  return `${String(file.name || '').trim()}::${Number(file.size || 0)}::${Number(file.lastModified || 0)}`;
}

export function validateLargeUploadSize(
  sizeBytes: number,
  mimeType: string,
  filename: string
):
  | { ok: true; isVideo: boolean; requiresFirebaseStorage: boolean; normalizedMime: string }
  | { ok: false; error: string } {
  const normalizedMime = normalizeVideoMimeType(filename, mimeType);
  const isVideo = normalizedMime.startsWith('video/');

  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return {
      ok: false,
      error: 'चयनित फ़ाइल खाली है (0 bytes)। कृपया मान्य फ़ाइल चुनें।',
    };
  }

  if (isVideo) {
    if (sizeBytes > MAX_STORAGE_VIDEO_BYTES) {
      return {
        ok: false,
        error:
          'वीडियो का अधिकतम आकार 1 GB है। कृपया 1 GB से छोटा वीडियो चुनें या बाहरी वीडियो लिंक (URL) जोड़ें।',
      };
    }
    return {
      ok: true,
      isVideo: true,
      requiresFirebaseStorage: sizeBytes > MAX_FIRESTORE_FALLBACK_BYTES,
      normalizedMime,
    };
  }

  if (sizeBytes > MAX_STORAGE_OTHER_BYTES) {
    return {
      ok: false,
      error:
        'फ़ोटो और ऑडियो अपलोड की अधिकतम सीमा 50 MB है। कृपया 50 MB से छोटी फ़ाइल चुनें।',
    };
  }

  return {
    ok: true,
    isVideo: false,
    requiresFirebaseStorage: false,
    normalizedMime,
  };
}

export function formatUploadSpeedAndEta(
  loadedBytes: number,
  totalBytes: number,
  elapsedMs: number
): { speedLabel: string; etaLabel: string } {
  if (elapsedMs < 350 || loadedBytes <= 0 || totalBytes <= 0) {
    return { speedLabel: 'गणना हो रही है...', etaLabel: '' };
  }
  const bytesPerSec = loadedBytes / (elapsedMs / 1000);
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) {
    return { speedLabel: '', etaLabel: '' };
  }
  const speedLabel =
    bytesPerSec >= 1024 * 1024
      ? `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`
      : `${Math.max(1, Math.round(bytesPerSec / 1024))} KB/s`;

  const remainingBytes = Math.max(0, totalBytes - loadedBytes);
  if (remainingBytes === 0) {
    return { speedLabel, etaLabel: 'लगभग पूर्ण' };
  }
  const etaSec = Math.ceil(remainingBytes / bytesPerSec);
  if (!Number.isFinite(etaSec) || etaSec > 86400) {
    return { speedLabel, etaLabel: '' };
  }
  const min = Math.floor(etaSec / 60);
  const sec = etaSec % 60;
  const etaLabel = min > 0 ? `${min} मि ${sec} से` : `${sec} से`;
  return { speedLabel, etaLabel };
}

export function loadUploadSessions(): UploadSessionRecord[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(UPLOAD_SESSIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    return parsed
      .filter(
        (item): item is UploadSessionRecord =>
          Boolean(item && typeof item.id === 'string' && typeof item.updatedAtMs === 'number' && item.updatedAtMs >= cutoff)
      )
      .slice(0, 12);
  } catch {
    return [];
  }
}

export function saveUploadSession(record: UploadSessionRecord): UploadSessionRecord[] {
  const existing = loadUploadSessions().filter((item) => item.id !== record.id);
  const next = [{ ...record, updatedAtMs: Date.now() }, ...existing].slice(0, 12);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(UPLOAD_SESSIONS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota errors
    }
  }
  return next;
}

export function removeUploadSession(sessionId: string): UploadSessionRecord[] {
  const next = loadUploadSessions().filter((item) => item.id !== sessionId);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(UPLOAD_SESSIONS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota errors
    }
  }
  return next;
}

export function hasDuplicateActiveSession(
  sessions: ReadonlyArray<UploadSessionRecord>,
  fingerprint: string
): boolean {
  return sessions.some(
    (item) =>
      item.fingerprint === fingerprint &&
      (item.status === 'queued' || item.status === 'uploading' || item.status === 'paused' || item.status === 'publishing')
  );
}

/**
 * Extracts a lightweight JPEG thumbnail Blob from a video File WITHOUT reading
 * the full video into RAM via arrayBuffer(). Always revokes object URLs and
 * resolves safely to null on unsupported codecs or timeout.
 */
export function extractVideoThumbnailBlob(
  file: File | Blob,
  seekSeconds = 0.5,
  maxWidth = 640
): Promise<Blob | null> {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    let settled = false;
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    const objUrl = URL.createObjectURL(file);

    const cleanup = (result: Blob | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.onloadedmetadata = null;
      video.onseeked = null;
      video.onerror = null;
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch {
        // Ignore cleanup errors
      }
      try {
        URL.revokeObjectURL(objUrl);
      } catch {
        // Ignore revoke errors
      }
      resolve(result);
    };

    const timer = window.setTimeout(() => cleanup(null), 6500);

    video.onerror = () => cleanup(null);
    video.onloadedmetadata = () => {
      const targetTime =
        Number.isFinite(video.duration) && video.duration > 0
          ? Math.min(seekSeconds, Math.max(0, video.duration * 0.15))
          : 0;
      try {
        video.currentTime = targetTime;
      } catch {
        cleanup(null);
      }
    };

    video.onseeked = () => {
      try {
        const vw = video.videoWidth || 0;
        const vh = video.videoHeight || 0;
        if (vw <= 0 || vh <= 0) {
          cleanup(null);
          return;
        }
        const scale = vw > maxWidth ? maxWidth / vw : 1;
        const cw = Math.max(1, Math.round(vw * scale));
        const ch = Math.max(1, Math.round(vh * scale));
        const canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          cleanup(null);
          return;
        }
        ctx.drawImage(video, 0, 0, cw, ch);
        canvas.toBlob(
          (blob) => cleanup(blob && blob.size > 0 ? blob : null),
          'image/jpeg',
          0.78
        );
      } catch {
        cleanup(null);
      }
    };

    video.src = objUrl;
  });
}
