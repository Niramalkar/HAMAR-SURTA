import type { VideoQualitySetting } from './mediaHub';

export type NetworkTier = 'slow' | 'medium' | 'fast';
export type ReelSlotRole = 'active' | 'next' | 'prev' | 'far';
export type VideoErrorKind =
  | 'offline'
  | 'not_found'
  | 'forbidden'
  | 'unsupported'
  | 'network'
  | 'decode'
  | 'stalled'
  | 'invalid_url'
  | 'unknown';

export interface VideoErrorDiagnosis {
  kind: VideoErrorKind;
  title: string;
  hint: string;
  httpStatus?: number;
  canRetry: boolean;
}

interface NavigatorConnectionLike {
  effectiveType?: string;
  saveData?: boolean;
  downlink?: number;
}

export function detectNetworkTier(
  connection?: NavigatorConnectionLike | null
): NetworkTier {
  const conn =
    connection !== undefined
      ? connection
      : typeof navigator !== 'undefined'
        ? (navigator as Navigator & { connection?: NavigatorConnectionLike }).connection
        : undefined;

  if (!conn) return 'medium';
  if (conn.saveData) return 'slow';

  const type = String(conn.effectiveType || '').toLowerCase();
  if (type === 'slow-2g' || type === '2g' || type === '3g') return 'slow';
  if (typeof conn.downlink === 'number' && conn.downlink > 0) {
    if (conn.downlink < 1.5) return 'slow';
    if (conn.downlink >= 5) return 'fast';
    return 'medium';
  }
  if (type === '4g') return 'fast';
  return 'medium';
}

export function resolveAdaptivePreloadMode(
  role: ReelSlotRole,
  quality: VideoQualitySetting,
  networkTier: NetworkTier
): 'auto' | 'metadata' | 'none' {
  if (role === 'far') return 'none';
  if (role === 'active') {
    return quality === '480p' && networkTier === 'slow' ? 'metadata' : 'auto';
  }
  // Never waste bandwidth preloading adjacent videos on slow/data-saver connections
  if (networkTier === 'slow' || quality === '480p') {
    return role === 'next' ? 'metadata' : 'none';
  }
  if (role === 'next') {
    return networkTier === 'fast' ? 'metadata' : 'metadata';
  }
  return 'none';
}

export function getVisibleReelWindow(
  activeIndex: number,
  total: number,
  radius = 1
): Set<number> {
  const result = new Set<number>();
  if (total <= 0) return result;
  const safeActive = Math.min(Math.max(0, activeIndex), total - 1);
  const start = Math.max(0, safeActive - radius);
  const end = Math.min(total - 1, safeActive + radius);
  for (let i = start; i <= end; i += 1) {
    result.add(i);
  }
  return result;
}

export function pickDominantVisibleIndex(
  entries: ReadonlyArray<{ index: number; ratio: number }>,
  minRatio = 0.5
): number | null {
  let bestIndex: number | null = null;
  let bestRatio = minRatio - 0.0001;
  for (const entry of entries) {
    if (entry.ratio > bestRatio) {
      bestRatio = entry.ratio;
      bestIndex = entry.index;
    }
  }
  return bestIndex;
}

export function isGsUri(url: string | null | undefined): boolean {
  return Boolean(url && /^gs:\/\/[^/]+\/.+/i.test(url.trim()));
}

export function isFirebaseStorageUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  return (
    trimmed.includes('firebasestorage.googleapis.com') ||
    trimmed.includes('firebasestorage.app') ||
    isGsUri(trimmed)
  );
}

export function isValidPlayableVideoUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('data:text/html')
  ) {
    return false;
  }
  return (
    lower.startsWith('https://') ||
    lower.startsWith('http://') ||
    lower.startsWith('blob:') ||
    lower.startsWith('data:video/') ||
    lower.startsWith('hs-cloud://') ||
    lower.startsWith('hs-local://') ||
    lower.startsWith('./') ||
    lower.startsWith('/') ||
    isGsUri(trimmed)
  );
}

export function classifyVideoError(input: {
  mediaErrorCode?: number | null;
  isOffline?: boolean;
  httpStatus?: number | null;
  url?: string | null;
  isStalled?: boolean;
}): VideoErrorDiagnosis {
  const { mediaErrorCode, isOffline, httpStatus, url, isStalled } = input;

  if (isOffline) {
    return {
      kind: 'offline',
      title: 'आप अभी ऑफलाइन हैं',
      hint: 'इंटरनेट कनेक्शन चालू करें और पुनः प्रयास दबाएं।',
      canRetry: true,
    };
  }

  if (url !== undefined && !isValidPlayableVideoUrl(url)) {
    return {
      kind: 'invalid_url',
      title: 'वीडियो लिंक अमान्य है',
      hint: 'इस वीडियो का स्टोरेज लिंक सही नहीं है या हटा दिया गया है।',
      canRetry: false,
    };
  }

  if (httpStatus === 404) {
    return {
      kind: 'not_found',
      title: 'वीडियो फ़ाइल नहीं मिली (404)',
      hint: 'यह वीडियो Firebase Storage से हटाया जा चुका है या इसका पाथ बदल गया है।',
      httpStatus: 404,
      canRetry: true,
    };
  }

  if (httpStatus === 403 || httpStatus === 401) {
    return {
      kind: 'forbidden',
      title: 'वीडियो अनुमति अस्वीकृत (403)',
      hint: 'Firebase Storage अनुमति या लिंक टोकन एक्सपायर हो गया है। नया लिंक लोड करने हेतु पुनः प्रयास करें।',
      httpStatus,
      canRetry: true,
    };
  }

  if (isStalled) {
    return {
      kind: 'stalled',
      title: 'वीडियो लोड होने में समय लग रहा है',
      hint: 'धीमा नेटवर्क या बड़ा वीडियो हो सकता है। डेटा सेवर (480p) चुनें या पुनः प्रयास करें।',
      canRetry: true,
    };
  }

  // Standard HTMLMediaElement MediaError codes
  // 1: ABORTED, 2: NETWORK, 3: DECODE, 4: SRC_NOT_SUPPORTED
  if (mediaErrorCode === 4) {
    return {
      kind: 'unsupported',
      title: 'वीडियो फ़ॉर्मेट सपोर्ट नहीं है',
      hint: 'यह वीडियो ब्राउज़र द्वारा चलाया नहीं जा सका (MP4 H.264 सबसे अच्छा चलता है)।',
      canRetry: true,
    };
  }

  if (mediaErrorCode === 3) {
    return {
      kind: 'decode',
      title: 'वीडियो डिकोड नहीं हो सका',
      hint: 'वीडियो फ़ाइल अधूरी या क्षतिग्रस्त है। पुनः लोड करके देखें।',
      canRetry: true,
    };
  }

  if (mediaErrorCode === 2) {
    return {
      kind: 'network',
      title: 'नेटवर्क रुकावट के कारण वीडियो रुका',
      hint: 'अपना मोबाइल डेटा या Wi-Fi जांचें और दोबारा चलाएं।',
      canRetry: true,
    };
  }

  return {
    kind: 'unknown',
    title: 'वीडियो चलने में समस्या आई',
    hint: 'इंटरनेट कनेक्शन जांचें और दोबारा कोशिश करें।',
    httpStatus: httpStatus ?? undefined,
    canRetry: true,
  };
}

export function pickQualityHintLabel(
  quality: VideoQualitySetting,
  networkTier: NetworkTier
): string {
  if (quality === '480p') return '480p डेटा सेवर';
  if (quality === '720p') return '720p उच्च';
  if (quality === '1080p') return '1080p HD';
  if (networkTier === 'slow') return 'ऑटो (डेटा सेवर)';
  if (networkTier === 'fast') return 'ऑटो (HD)';
  return 'ऑटो';
}

export function isReelPost(
  post: { mediaType?: string | null; mediaUrl?: string | null } | null | undefined
): boolean {
  return Boolean(post && post.mediaType === 'video' && post.mediaUrl && String(post.mediaUrl).trim());
}

export function shouldAutoPlayReel(input: {
  isActive: boolean;
  isPaused: boolean;
  autoPlayPref: boolean;
  userInitiatedPlay: boolean;
  isOffline: boolean;
  hasDiagnosis: boolean;
}): boolean {
  if (!input.isActive || input.isPaused || input.isOffline || input.hasDiagnosis) {
    return false;
  }
  return input.autoPlayPref || input.userInitiatedPlay;
}

