export const MAX_CLOUD_MEDIA_BYTES = 50 * 1024 * 1024;
export const MAX_CLOUD_CHUNKS = 180;
// Divisible by 3 so base64 encoding has no mid-stream padding and stays strictly < 450 KB per Firestore doc
export const CLOUD_CHUNK_RAW_BYTES = 307200;

export interface VirtualMediaRef {
  scheme: 'hs-cloud' | 'hs-local';
  scope: 'media' | 'private';
  mediaId: string;
  ext: string;
}

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/bmp': '.bmp',
  'image/avif': '.avif',
  'image/heic': '.heic',
  'image/heif': '.heif',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'video/x-matroska': '.mkv',
  'video/x-msvideo': '.avi',
  'video/x-m4v': '.m4v',
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/ogg': '.ogg',
  'audio/mp4': '.m4a',
  'audio/aac': '.aac',
  'audio/flac': '.flac',
};

export function inferSafeExtension(filename: string, mimeType = ''): string {
  const cleanName = String(filename || '').trim().split('?')[0].split('#')[0];
  const dotIdx = cleanName.lastIndexOf('.');
  if (dotIdx !== -1) {
    const ext = cleanName.slice(dotIdx).toLowerCase();
    if (/^\.[a-z0-9]{2,5}$/.test(ext)) {
      return ext;
    }
  }
  const cleanMime = String(mimeType || '').split(';')[0].trim().toLowerCase();
  if (cleanMime && MIME_TO_EXT[cleanMime]) {
    return MIME_TO_EXT[cleanMime];
  }
  if (cleanMime.startsWith('image/')) return '.jpg';
  if (cleanMime.startsWith('video/')) return '.mp4';
  if (cleanMime.startsWith('audio/')) return '.mp3';
  return '.bin';
}

export function sanitizeVirtualMediaId(rawId: string): string {
  const clean = String(rawId || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 96);
  return clean || `cm_${Date.now()}`;
}

export function makeCloudMediaUrl(
  scope: 'media' | 'private',
  mediaId: string,
  ext: string
): string {
  const safeId = sanitizeVirtualMediaId(mediaId);
  const safeExt = /^\.[a-z0-9]{2,5}$/i.test(ext) ? ext.toLowerCase() : '.bin';
  return `hs-cloud://${scope}/${safeId}${safeExt}`;
}

export function makeLocalMediaUrl(
  scope: 'media' | 'private',
  mediaId: string,
  ext: string
): string {
  const safeId = sanitizeVirtualMediaId(mediaId);
  const safeExt = /^\.[a-z0-9]{2,5}$/i.test(ext) ? ext.toLowerCase() : '.bin';
  return `hs-local://${scope}/${safeId}${safeExt}`;
}

export function parseVirtualMediaRef(rawUrl: string): VirtualMediaRef | null {
  const trimmed = String(rawUrl || '').trim();
  const match = trimmed.match(/^(hs-cloud|hs-local):\/\/(media|private)\/([a-zA-Z0-9_-]{3,110})(\.[a-z0-9]{2,5})?$/i);
  if (!match) return null;
  return {
    scheme: match[1].toLowerCase() as 'hs-cloud' | 'hs-local',
    scope: match[2].toLowerCase() as 'media' | 'private',
    mediaId: match[3],
    ext: (match[4] || '.bin').toLowerCase(),
  };
}

export function isVirtualMediaUrl(rawUrl: string): boolean {
  return parseVirtualMediaRef(rawUrl) !== null;
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  }
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function splitBytesIntoBase64Chunks(
  bytes: Uint8Array,
  chunkRawBytes: number = CLOUD_CHUNK_RAW_BYTES
): string[] {
  const safeChunkSize = Math.max(3, chunkRawBytes - (chunkRawBytes % 3));
  if (bytes.length === 0) return [''];
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += safeChunkSize) {
    const slice = bytes.subarray(offset, offset + safeChunkSize);
    chunks.push(bytesToBase64(slice));
  }
  return chunks;
}

export function reassembleBase64Chunks(chunks: string[]): Uint8Array {
  if (chunks.length === 0) return new Uint8Array(0);
  const decodedParts = chunks.map((chunk) => (chunk ? base64ToBytes(chunk) : new Uint8Array(0)));
  const totalBytes = decodedParts.reduce((sum, part) => sum + part.length, 0);
  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const part of decodedParts) {
    combined.set(part, offset);
    offset += part.length;
  }
  return combined;
}

export async function optimizeImageFileForUpload(
  file: File | Blob,
  filename: string,
  options: { maxDimension?: number; quality?: number } = {}
): Promise<{ blob: Blob; filename: string; mimeType: string }> {
  const mime = (file.type || '').toLowerCase();
  const ext = inferSafeExtension(filename, mime);
  const isImage =
    mime.startsWith('image/') ||
    ['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.avif'].includes(ext);

  if (
    !isImage ||
    mime === 'image/gif' ||
    ext === '.gif' ||
    typeof document === 'undefined' ||
    typeof Image === 'undefined'
  ) {
    return {
      blob: file,
      filename,
      mimeType: mime || 'application/octet-stream',
    };
  }

  const maxDimension = options.maxDimension ?? 1600;
  const quality = options.quality ?? 0.85;

  try {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('image_decode_failed'));
        el.src = objectUrl;
      });

      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      if (!w || !h) {
        return { blob: file, filename, mimeType: mime || 'image/jpeg' };
      }

      const needsResize = w > maxDimension || h > maxDimension;
      // Preserve small crisp images under 280 KB unless resize is required
      if (!needsResize && file.size > 0 && file.size <= 280 * 1024) {
        return {
          blob: file,
          filename,
          mimeType: mime || (ext === '.png' ? 'image/png' : 'image/jpeg'),
        };
      }

      const scale = needsResize ? Math.min(maxDimension / w, maxDimension / h) : 1;
      const targetW = Math.max(1, Math.round(w * scale));
      const targetH = Math.max(1, Math.round(h * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        return { blob: file, filename, mimeType: mime || 'image/jpeg' };
      }
      ctx.drawImage(img, 0, 0, targetW, targetH);

      const outMime = ext === '.webp' ? 'image/webp' : 'image/jpeg';
      const outExt = outMime === 'image/webp' ? '.webp' : '.jpg';
      const encoded = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), outMime, quality)
      );

      if (encoded && (needsResize || encoded.size < file.size)) {
        const baseName = filename.replace(/\.[^.]+$/, '') || 'photo';
        return {
          blob: encoded,
          filename: `${baseName}${outExt}`,
          mimeType: outMime,
        };
      }
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    // Fallback to original file cleanly if browser cannot decode
  }

  return {
    blob: file,
    filename,
    mimeType: mime || (ext === '.png' ? 'image/png' : 'image/jpeg'),
  };
}

export function formatCloudErrorMessage(errOrRaw: unknown): string {
  const rawMessage =
    errOrRaw instanceof Error
      ? errOrRaw.message
      : typeof errOrRaw === 'string'
        ? errOrRaw
        : String(errOrRaw || '');

  let inner = rawMessage.trim();
  if (inner.startsWith('{') && inner.endsWith('}')) {
    try {
      const parsed = JSON.parse(inner) as { error?: unknown };
      if (typeof parsed.error === 'string' && parsed.error.trim()) {
        inner = parsed.error.trim();
      }
    } catch {
      // Keep original string if not JSON
    }
  }

  const lower = inner.toLowerCase();
  if (
    lower.includes('missing or insufficient permissions') ||
    lower.includes('permission-denied') ||
    lower.includes('permission_denied')
  ) {
    return 'क्लाउड डेटाबेस अनुमति अस्वीकृत हुई। कृपया सुनिश्चित करें कि आपका खाता एडमिटर द्वारा स्वीकृत है और आप सत्यापित Google खाते से लॉगिन हैं।';
  }
  if (
    lower.includes('resource-exhausted') ||
    lower.includes('quota exceeded') ||
    lower.includes('quota_exceeded')
  ) {
    return 'क्लाउड डेटाबेस की दैनिक सीमा अस्थायी रूप से भर गई है। कृपया थोड़ी देर बाद पुनः प्रयास करें या बड़ी फ़ाइल के लिए URL लिंक जोड़ें।';
  }
  if (
    lower.includes('unavailable') ||
    lower.includes('client is offline') ||
    lower.includes('network error') ||
    lower.includes('failed to get document because the client is offline')
  ) {
    return 'इंटरनेट या क्लाउड सर्वर से संपर्क नहीं हो सका। कृपया नेटवर्क जांचकर पुनः प्रयास करें।';
  }
  if (lower.includes('unauthenticated') || lower.includes('requires authentication')) {
    return 'आपका लॉगिन सत्र समाप्त हो गया है। कृपया पुनः Google लॉगिन करें।';
  }
  if (lower.includes('deadline-exceeded') || lower.includes('timed out')) {
    return 'फ़ाइल अपलोड करने में समय सीमा समाप्त हो गई। कृपया इंटरनेट गति जांचें या छोटी फ़ाइल चुनें।';
  }
  if (lower.includes('auth/unauthorized-domain')) {
    return 'यह वेबसाइट डोमेन Firebase Authorized Domains में जुड़ा नहीं है। Google लॉगिन चालू करने के लिए इसे Firebase Console में जोड़ें।';
  }
  if (lower.includes('maximum') && lower.includes('size')) {
    return 'फ़ाइल आकार क्लाउड सीमा से बड़ा है। कृपया छोटी फ़ाइल चुनें।';
  }

  return inner || 'क्लाउड अनुरोध असफल रहा। कृपया पुनः प्रयास करें।';
}

