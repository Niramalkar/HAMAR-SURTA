export const IMAGE_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.bmp',
  '.avif',
  '.heic',
  '.heif',
]);

export const VIDEO_EXTENSIONS = new Set([
  '.mp4',
  '.webm',
  '.mov',
  '.mkv',
  '.avi',
  '.m4v',
  '.3gp',
  '.ogv',
]);

export const AUDIO_EXTENSIONS = new Set([
  '.mp3',
  '.wav',
  '.ogg',
  '.m4a',
  '.aac',
  '.flac',
  '.opus',
]);

export type StrictMediaTarget = 'photo' | 'video' | 'audio' | 'story_media';

export function extractFileExtension(nameOrUrl: string): string {
  const trimmed = (nameOrUrl || '').trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return '';
  let pathPart = trimmed;
  try {
    if (/^https?:\/\//i.test(trimmed)) {
      pathPart = new URL(trimmed).pathname;
    } else {
      pathPart = trimmed.split('?')[0].split('#')[0];
    }
  } catch {
    pathPart = trimmed.split('?')[0].split('#')[0];
  }
  const base = pathPart.split('/').pop() || '';
  const dotIdx = base.lastIndexOf('.');
  if (dotIdx <= 0) return '';
  return base.slice(dotIdx).toLowerCase();
}

export function inferMediaKindFromUrl(
  rawUrl: string
): 'photo' | 'video' | 'audio' | 'unknown' {
  const trimmed = (rawUrl || '').trim().toLowerCase();
  if (!trimmed) return 'unknown';

  if (trimmed.startsWith('data:image/')) return 'photo';
  if (trimmed.startsWith('data:video/')) return 'video';
  if (trimmed.startsWith('data:audio/')) return 'audio';

  const ext = extractFileExtension(trimmed);
  if (IMAGE_EXTENSIONS.has(ext)) return 'photo';
  if (VIDEO_EXTENSIONS.has(ext)) return 'video';
  if (AUDIO_EXTENSIONS.has(ext)) return 'audio';

  if (
    /^https?:\/\/(www\.)?(youtube\.com|youtu\.be|vimeo\.com)\//i.test(trimmed)
  ) {
    return 'video';
  }

  return 'unknown';
}

export function validateMediaFileForType(
  targetType: StrictMediaTarget,
  file: { name: string; type?: string; size?: number }
): { ok: true; detectedKind: 'photo' | 'video' | 'audio' } | { ok: false; error: string } {
  if (typeof file.size === 'number' && file.size <= 0) {
    return { ok: false, error: 'यह फ़ाइल खाली है (0 bytes)। कृपया मान्य फ़ाइल चुनें।' };
  }

  const mime = (file.type || '').trim().toLowerCase();
  const ext = extractFileExtension(file.name);

  const isVideo = mime.startsWith('video/') || VIDEO_EXTENSIONS.has(ext);
  const isAudio = mime.startsWith('audio/') || AUDIO_EXTENSIONS.has(ext);
  const isImage = !isVideo && !isAudio && (mime.startsWith('image/') || IMAGE_EXTENSIONS.has(ext));

  if (targetType === 'photo') {
    if (isVideo) {
      return {
        ok: false,
        error: 'फ़ोटो विकल्प में वीडियो अपलोड नहीं किया जा सकता। वीडियो के लिए "वीडियो" विकल्प चुनें।',
      };
    }
    if (isAudio) {
      return {
        ok: false,
        error: 'फ़ोटो विकल्प में ऑडियो/गाना अपलोड नहीं किया जा सकता। गाने के लिए "गाना/ऑडियो" विकल्प चुनें।',
      };
    }
    if (!isImage) {
      return {
        ok: false,
        error: 'कृपया केवल मान्य फ़ोटो फ़ाइल (JPG, PNG, WEBP, GIF) ही चुनें।',
      };
    }
    return { ok: true, detectedKind: 'photo' };
  }

  if (targetType === 'video') {
    if (isImage) {
      return {
        ok: false,
        error: 'वीडियो विकल्प में फ़ोटो अपलोड नहीं की जा सकती। फ़ोटो के लिए "फ़ोटो" विकल्प चुनें।',
      };
    }
    if (isAudio) {
      return {
        ok: false,
        error: 'वीडियो विकल्प में ऑडियो फ़ाइल अपलोड नहीं की जा सकती। गाने के लिए "गाना/ऑडियो" विकल्प चुनें।',
      };
    }
    if (!isVideo) {
      return {
        ok: false,
        error: 'कृपया केवल मान्य वीडियो फ़ाइल (MP4, WEBM, MOV) ही चुनें।',
      };
    }
    return { ok: true, detectedKind: 'video' };
  }

  if (targetType === 'audio') {
    if (isImage) {
      return {
        ok: false,
        error: 'ऑडियो विकल्प में फ़ोटो अपलोड नहीं की जा सकती। फ़ोटो के लिए "फ़ोटो" विकल्प चुनें।',
      };
    }
    if (isVideo) {
      return {
        ok: false,
        error: 'ऑडियो विकल्प में वीडियो अपलोड नहीं किया जा सकता। वीडियो के लिए "वीडियो" विकल्प चुनें।',
      };
    }
    if (!isAudio) {
      return {
        ok: false,
        error: 'कृपया केवल मान्य ऑडियो फ़ाइल (MP3, WAV, M4A, OGG) ही चुनें।',
      };
    }
    return { ok: true, detectedKind: 'audio' };
  }

  // story_media allows photo or video only
  if (isImage) return { ok: true, detectedKind: 'photo' };
  if (isVideo) return { ok: true, detectedKind: 'video' };
  return {
    ok: false,
    error: 'स्टोरी में केवल फ़ोटो या वीडियो ही अपलोड किया जा सकता है।',
  };
}

export function validateMediaUrlForType(
  targetType: 'photo' | 'video' | 'audio' | 'text' | 'story_media',
  mediaUrl: string
): { ok: true } | { ok: false; error: string } {
  const trimmed = (mediaUrl || '').trim();
  if (!trimmed || targetType === 'text') return { ok: true };

  const lower = trimmed.toLowerCase();
  const hasAllowedScheme =
    lower.startsWith('/') ||
    lower.startsWith('./') ||
    lower.startsWith('../') ||
    lower.startsWith('http://') ||
    lower.startsWith('https://') ||
    lower.startsWith('hs-cloud://') ||
    lower.startsWith('hs-local://') ||
    lower.startsWith('blob:') ||
    lower.startsWith('data:image/') ||
    lower.startsWith('data:video/') ||
    lower.startsWith('data:audio/');

  if (!hasAllowedScheme) {
    return {
      ok: false,
      error: 'अमान्य मीडिया लिंक। कृपया मान्य फ़ाइल चुनें या https:// लिंक दर्ज करें।',
    };
  }

  const inferred = inferMediaKindFromUrl(trimmed);
  if (targetType === 'photo') {
    if (inferred === 'video') {
      return {
        ok: false,
        error: 'फ़ोटो विकल्प में वीडियो लिंक नहीं जोड़ा जा सकता। वीडियो के लिए "वीडियो" विकल्प चुनें।',
      };
    }
    if (inferred === 'audio') {
      return {
        ok: false,
        error: 'फ़ोटो विकल्प में ऑडियो लिंक नहीं जोड़ा जा सकता।',
      };
    }
    return { ok: true };
  }

  if (targetType === 'video') {
    if (inferred === 'photo') {
      return {
        ok: false,
        error: 'वीडियो विकल्प में फ़ोटो लिंक नहीं जोड़ा जा सकता। फ़ोटो के लिए "फ़ोटो" विकल्प चुनें।',
      };
    }
    if (inferred === 'audio') {
      return {
        ok: false,
        error: 'वीडियो विकल्प में ऑडियो लिंक नहीं जोड़ा जा सकता।',
      };
    }
    return { ok: true };
  }

  if (targetType === 'audio') {
    if (inferred === 'photo' || inferred === 'video') {
      return {
        ok: false,
        error: 'गाना/ऑडियो विकल्प में केवल ऑडियो लिंक ही जोड़ें।',
      };
    }
    return { ok: true };
  }

  if (targetType === 'story_media' && inferred === 'audio') {
    return {
      ok: false,
      error: 'स्टोरी में केवल फ़ोटो या वीडियो लिंक ही जोड़ें।',
    };
  }

  return { ok: true };
}

export function coerceNonNegativeInt(val: unknown): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n);
}

const REV_ID_PIVOT = 9999999999999;

export function makeDescendingPostId(nowMs = Date.now(), rand = Math.random().toString(36).slice(2, 8)): string {
  const clamped = Math.max(0, Math.min(REV_ID_PIVOT, Math.floor(nowMs)));
  const inv = String(REV_ID_PIVOT - clamped).padStart(13, '0');
  const safeRand = rand.replace(/[^a-zA-Z0-9]/g, '') || 'cg';
  return `a_${inv}_${safeRand}`;
}
