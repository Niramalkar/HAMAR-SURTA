import type { PostItem, UserPublic } from '../types';

export type VideoQualitySetting = 'auto' | '1080p' | '720p' | '480p';

export interface MediaPreferences {
  videoQuality: VideoQualitySetting;
  captionsEnabled: boolean;
  mutedByDefault: boolean;
  autoPlayReels: boolean;
  allowScreenshotNormal: boolean;
  showPrivacyWatermark: boolean;
  allowEasyMediaShare: boolean;
}

export const DEFAULT_MEDIA_PREFERENCES: MediaPreferences = {
  videoQuality: 'auto',
  captionsEnabled: true,
  mutedByDefault: false,
  autoPlayReels: true,
  allowScreenshotNormal: true,
  showPrivacyWatermark: false,
  allowEasyMediaShare: true,
};

const SAVED_POSTS_PREFIX = 'hamar_surta_saved_posts_v1_';
const MEDIA_PREFS_KEY = 'hamar_surta_media_prefs_v1';
const LOCAL_TRASH_KEY = 'hamar_surta_local_trash_v1';

export interface LocalTrashEntry {
  post: PostItem;
  deletedAtMs: number;
  deletedByUid: string;
  isBundledSeed: boolean;
}

function safeStorageGet(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeStorageSet(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
    }
  } catch {
    // Ignore storage quota/private mode errors
  }
}

export function loadSavedPostIds(uid?: string | null): Set<string> {
  if (!uid) return new Set();
  const raw = safeStorageGet(`${SAVED_POSTS_PREFIX}${uid}`);
  if (!raw) return new Set();
  try {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return new Set();
    return new Set(arr.filter((v): v is string => typeof v === 'string' && v.length > 0));
  } catch {
    return new Set();
  }
}

export function saveSavedPostIds(uid: string | null | undefined, ids: ReadonlySet<string>): void {
  if (!uid) return;
  safeStorageSet(`${SAVED_POSTS_PREFIX}${uid}`, JSON.stringify(Array.from(ids).slice(0, 500)));
}

export function toggleSavedPostId(
  uid: string | null | undefined,
  postId: string
): { saved: boolean; ids: Set<string> } {
  const next = loadSavedPostIds(uid);
  let saved: boolean;
  if (next.has(postId)) {
    next.delete(postId);
    saved = false;
  } else {
    next.add(postId);
    saved = true;
  }
  saveSavedPostIds(uid, next);
  return { saved, ids: next };
}

export function loadMediaPreferences(): MediaPreferences {
  const raw = safeStorageGet(MEDIA_PREFS_KEY);
  if (!raw) return { ...DEFAULT_MEDIA_PREFERENCES };
  try {
    const parsed = JSON.parse(raw) as Partial<MediaPreferences>;
    const validQuality: VideoQualitySetting =
      parsed.videoQuality === '1080p' ||
      parsed.videoQuality === '720p' ||
      parsed.videoQuality === '480p'
        ? parsed.videoQuality
        : 'auto';
    return {
      videoQuality: validQuality,
      captionsEnabled:
        typeof parsed.captionsEnabled === 'boolean'
          ? parsed.captionsEnabled
          : DEFAULT_MEDIA_PREFERENCES.captionsEnabled,
      mutedByDefault:
        typeof parsed.mutedByDefault === 'boolean'
          ? parsed.mutedByDefault
          : DEFAULT_MEDIA_PREFERENCES.mutedByDefault,
      autoPlayReels:
        typeof parsed.autoPlayReels === 'boolean'
          ? parsed.autoPlayReels
          : DEFAULT_MEDIA_PREFERENCES.autoPlayReels,
      allowScreenshotNormal:
        typeof parsed.allowScreenshotNormal === 'boolean'
          ? parsed.allowScreenshotNormal
          : DEFAULT_MEDIA_PREFERENCES.allowScreenshotNormal,
      showPrivacyWatermark:
        typeof parsed.showPrivacyWatermark === 'boolean'
          ? parsed.showPrivacyWatermark
          : DEFAULT_MEDIA_PREFERENCES.showPrivacyWatermark,
      allowEasyMediaShare:
        typeof parsed.allowEasyMediaShare === 'boolean'
          ? parsed.allowEasyMediaShare
          : DEFAULT_MEDIA_PREFERENCES.allowEasyMediaShare,
    };
  } catch {
    return { ...DEFAULT_MEDIA_PREFERENCES };
  }
}

export function saveMediaPreferences(prefs: MediaPreferences): MediaPreferences {
  safeStorageSet(MEDIA_PREFS_KEY, JSON.stringify(prefs));
  return prefs;
}

export function updateMediaPreference<K extends keyof MediaPreferences>(
  key: K,
  value: MediaPreferences[K]
): MediaPreferences {
  const current = loadMediaPreferences();
  const next = { ...current, [key]: value };
  return saveMediaPreferences(next);
}

export function loadLocalTrashEntries(): LocalTrashEntry[] {
  const raw = safeStorageGet(LOCAL_TRASH_KEY);
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.filter(
      (entry): entry is LocalTrashEntry =>
        Boolean(entry && entry.post && typeof entry.post.id === 'string')
    );
  } catch {
    return [];
  }
}

export function pushLocalTrashEntry(
  post: PostItem,
  deletedByUid: string,
  isBundledSeed: boolean
): LocalTrashEntry[] {
  const existing = loadLocalTrashEntries().filter((e) => e.post.id !== post.id);
  const next: LocalTrashEntry[] = [
    {
      post: { ...post, status: 'removed' as const },
      deletedAtMs: Date.now(),
      deletedByUid,
      isBundledSeed,
    },
    ...existing,
  ].slice(0, 100);
  safeStorageSet(LOCAL_TRASH_KEY, JSON.stringify(next));
  return next;
}

export function removeLocalTrashEntry(postId: string): LocalTrashEntry[] {
  const next = loadLocalTrashEntries().filter((e) => e.post.id !== postId);
  safeStorageSet(LOCAL_TRASH_KEY, JSON.stringify(next));
  return next;
}

export function clearLocalTrashEntries(): void {
  safeStorageSet(LOCAL_TRASH_KEY, JSON.stringify([]));
}

export function canEditPost(
  post: Pick<PostItem, 'authorId' | 'id'>,
  currentProfile: Pick<UserPublic, 'uid' | 'role'> | null | undefined,
  isAdmin: boolean
): boolean {
  if (!currentProfile) return false;
  if (post.id.startsWith('nss_2026_')) return isAdmin;
  return isAdmin || post.authorId === currentProfile.uid;
}

export function canDeletePost(
  post: Pick<PostItem, 'authorId' | 'id'>,
  currentProfile: Pick<UserPublic, 'uid' | 'role'> | null | undefined,
  isAdmin: boolean
): boolean {
  if (!currentProfile) return false;
  if (post.id.startsWith('nss_2026_')) return isAdmin;
  return isAdmin || post.authorId === currentProfile.uid;
}

export function clampIndex(index: number, length: number): number {
  if (length <= 0) return 0;
  if (index < 0) return 0;
  if (index >= length) return length - 1;
  return index;
}

export function nextCircularIndex(index: number, length: number): number {
  if (length <= 0) return 0;
  return (index + 1) % length;
}

export function prevCircularIndex(index: number, length: number): number {
  if (length <= 0) return 0;
  return (index - 1 + length) % length;
}

export function resolveSwipeDirection(
  deltaX: number,
  deltaY: number,
  thresholdPx = 56
): 'left' | 'right' | 'up' | 'down' | null {
  const absX = Math.abs(deltaX);
  const absY = Math.abs(deltaY);
  if (absX < thresholdPx && absY < thresholdPx) return null;
  if (absX > absY) {
    return deltaX < 0 ? 'left' : 'right';
  }
  return deltaY < 0 ? 'up' : 'down';
}

export function computePinchDistance(
  p1: { x: number; y: number },
  p2: { x: number; y: number }
): number {
  return Math.hypot(p2.x - p1.x, p2.y - p1.y);
}

export function clampZoomScale(scale: number, min = 1, max = 4): number {
  if (!Number.isFinite(scale)) return min;
  return Math.min(max, Math.max(min, scale));
}

export function isDoubleTapEvent(
  lastTapMs: number,
  nowMs: number,
  windowMs = 300
): boolean {
  return lastTapMs > 0 && nowMs - lastTapMs <= windowMs;
}

export function formatPlaybackTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function getVideoQualityLabel(quality: VideoQualitySetting): string {
  switch (quality) {
    case '1080p':
      return 'HD (1080p)';
    case '720p':
      return 'उच्च (720p)';
    case '480p':
      return 'डेटा सेवर (480p)';
    default:
      return 'ऑटो (Auto)';
  }
}

export function getVideoPreloadForQuality(quality: VideoQualitySetting): 'auto' | 'metadata' | 'none' {
  return quality === '480p' ? 'metadata' : 'auto';
}

export function buildPostShareLink(postId: string, baseUrl?: string): string {
  const origin =
    baseUrl ??
    (typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : 'https://niramalkar.github.io/HAMAR-SURTA/');
  const cleanOrigin = origin.split('#')[0].split('?')[0];
  return `${cleanOrigin}#post-${encodeURIComponent(postId)}`;
}

export const PLAYBACK_SPEEDS = [0.75, 1, 1.25, 1.5, 2] as const;
export type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number];

export function nextPlaybackSpeed(current: number): PlaybackSpeed {
  const idx = PLAYBACK_SPEEDS.findIndex((s) => Math.abs(s - current) < 0.01);
  if (idx < 0 || idx === PLAYBACK_SPEEDS.length - 1) return PLAYBACK_SPEEDS[0];
  return PLAYBACK_SPEEDS[idx + 1];
}

export function buildSafeDownloadFilename(
  postId: string,
  ext: string,
  prefix = 'hamar-surta'
): string {
  const cleanId = String(postId || 'media')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 48) || 'media';
  const normalizedExt = ext.startsWith('.') ? ext : `.${ext}`;
  const safeExt = /^\.[a-zA-Z0-9]{2,6}$/.test(normalizedExt) ? normalizedExt.toLowerCase() : '.mp4';
  return `${prefix}-${cleanId}${safeExt}`;
}

export function computeNextVisibleCount(
  current: number,
  total: number,
  step = 8
): number {
  if (total <= 0) return 0;
  return Math.min(total, Math.max(step, current + step));
}

