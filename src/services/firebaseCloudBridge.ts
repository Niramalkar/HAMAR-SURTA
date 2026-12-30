import {
  GoogleAuthProvider,
  RecaptchaVerifier,
  createUserWithEmailAndPassword,
  getRedirectResult,
  linkWithCredential,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updatePassword,
  updateProfile,
  type AuthCredential,
  type ConfirmationResult,
  type User,
} from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type Query,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
} from 'firebase/firestore';
import {
  deleteObject,
  getDownloadURL,
  ref as storageRef,
  uploadBytesResumable,
} from 'firebase/storage';
import QRCode from 'qrcode';
import { auth, db, googleProvider, storage } from '../firebase';
import firebaseConfig from '../../firebase-applet-config.json';
import { OperationType, handleFirestoreError } from '../firestoreErrors';
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_USER_PERMISSIONS,
  RESTRICTED_USER_PERMISSIONS,
  evaluateUserAccess,
  normalizePermissions,
  resolveAssetUrl,
  sanitizeAppSettingsPatch,
  stripInternalMediaSignature,
} from '../utils/accessControl';
import {
  normalizeVideoMimeType,
  validateLargeUploadSize,
  type UploadTaskController,
} from '../utils/largeVideoUpload';
import {
  MAX_CLOUD_CHUNKS,
  MAX_CLOUD_MEDIA_BYTES,
  formatCloudErrorMessage,
  inferSafeExtension,
  makeCloudMediaUrl,
  optimizeImageFileForUpload,
  parseVirtualMediaRef,
  splitBytesIntoBase64Chunks,
} from '../utils/cloudMedia';
import {
  coerceNonNegativeInt,
  makeDescendingPostId,
  validateMediaUrlForType,
} from '../utils/mediaValidation';
import type {
  AdmissionRequestItem,
  AppSettings,
  FollowItem,
  FriendRequestItem,
  LinkMemoryItem,
  NotificationItem,
  PlaylistItem,
  PostComment,
  PostItem,
  PrivateMediaItem,
  ReportItem,
  SecurityLogItem,
  StoryItem,
  UserPermissions,
  UserPublic,
} from '../types';

import {
  formatFirebaseAuthError,
  getFirebaseAuthConsoleUrls,
  maskEmailAddress,
  parseLoginIdentifier,
  suggestUsernameFromSeed,
  validateUsernameFormat,
} from '../utils/authHelpers';

const ADMIN_EMAIL = 'gangberrt@gmail.com';
const FIREBASE_CLOUD_FLAG_KEY = 'hamar_surta_firebase_cloud_session';
const FIREBASE_REDIRECT_PENDING_KEY = 'hamar_surta_firebase_redirect_pending';
const FIREBASE_PENDING_SIGNUP_PREFIX = 'hamar_surta_pending_signup_';
const SETTINGS_DOC_ID = 'global';
const LOCAL_LOGS_KEY = 'hamar_surta_cloud_admin_logs_v1';

let firebaseCloudActive = false;

interface PendingSignupMeta {
  displayName: string;
  username?: string;
  bio?: string;
  city: string;
  phone?: string;
  isArtist: boolean;
  reason: string;
}

let activeRecaptchaVerifier: RecaptchaVerifier | null = null;
const STORAGE_UNAVAILABLE_KEY = 'hamar_surta_storage_unavailable_ts';
const STORAGE_RETRY_COOLDOWN_MS = 10 * 60 * 1000;
let storageUnavailableCache = false;
let pendingAvatarBlob: { blob: Blob; filename: string } | null = null;

function isStorageTemporarilyUnavailable(): boolean {
  if (storageUnavailableCache) return true;
  if (typeof window === 'undefined') return false;
  try {
    const raw = sessionStorage.getItem(STORAGE_UNAVAILABLE_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    if (Number.isFinite(ts) && Date.now() - ts < STORAGE_RETRY_COOLDOWN_MS) {
      storageUnavailableCache = true;
      return true;
    }
    sessionStorage.removeItem(STORAGE_UNAVAILABLE_KEY);
  } catch {
    // Ignore storage access errors
  }
  return false;
}

function markStorageTemporarilyUnavailable(): void {
  storageUnavailableCache = true;
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(STORAGE_UNAVAILABLE_KEY, String(Date.now()));
  } catch {
    // Ignore storage access errors
  }
}
let pendingLinkCredential: { email: string; credential: AuthCredential } | null = null;
let lastRedirectError: unknown = null;

export function getPendingLinkEmail(): string {
  return pendingLinkCredential?.email || '';
}

export function clearPendingLinkCredential(): void {
  pendingLinkCredential = null;
}

export function consumeLastRedirectError(): unknown {
  const err = lastRedirectError;
  lastRedirectError = null;
  return err;
}

function isCloudUserVerified(user: User | null | undefined): boolean {
  return Boolean(user && (user.emailVerified || user.phoneNumber));
}

function clearRecaptchaVerifier(): void {
  if (activeRecaptchaVerifier) {
    try {
      activeRecaptchaVerifier.clear();
    } catch {
      // Ignore cleanup errors
    }
    activeRecaptchaVerifier = null;
  }
}

export function clearPendingSignupAvatar(): void {
  pendingAvatarBlob = null;
}

function assertBrowserOnline(): void {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('इंटरनेट कनेक्शन बंद है। कृपया नेटवर्क चालू करके पुनः प्रयास करें।');
  }
}

function savePendingSignupMeta(uid: string, meta: PendingSignupMeta): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(`${FIREBASE_PENDING_SIGNUP_PREFIX}${uid}`, JSON.stringify(meta));
  } catch {
    // Ignore storage access errors
  }
}

function consumePendingSignupMeta(uid: string): PendingSignupMeta | null {
  if (typeof window === 'undefined') return null;
  try {
    const key = `${FIREBASE_PENDING_SIGNUP_PREFIX}${uid}`;
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    sessionStorage.removeItem(key);
    return JSON.parse(raw) as PendingSignupMeta;
  } catch {
    return null;
  }
}

export function getFirebaseAuthorizedDomainsConsoleUrl(): string {
  return getFirebaseAuthConsoleUrls(firebaseConfig.projectId).authorizedDomainsUrl;
}

export function getFirebaseSignInProvidersConsoleUrl(): string {
  return getFirebaseAuthConsoleUrls(firebaseConfig.projectId).signInProvidersUrl;
}

function setRedirectPending(pending: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (pending) {
      sessionStorage.setItem(FIREBASE_REDIRECT_PENDING_KEY, '1');
    } else {
      sessionStorage.removeItem(FIREBASE_REDIRECT_PENDING_KEY);
    }
  } catch {
    // Ignore storage access errors in restricted browsers
  }
}

function isRedirectPending(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return sessionStorage.getItem(FIREBASE_REDIRECT_PENDING_KEY) === '1';
  } catch {
    return false;
  }
}

export function isFirebaseCloudMode(): boolean {
  return firebaseCloudActive;
}

export function setFirebaseCloudMode(active: boolean) {
  firebaseCloudActive = active;
  if (typeof window !== 'undefined') {
    try {
      if (active) {
        localStorage.setItem(FIREBASE_CLOUD_FLAG_KEY, '1');
      } else {
        localStorage.removeItem(FIREBASE_CLOUD_FLAG_KEY);
      }
    } catch {
      // Ignore storage access errors in restricted browsers
    }
  }
}

export function hasSavedFirebaseCloudSession(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(FIREBASE_CLOUD_FLAG_KEY) === '1';
  } catch {
    return false;
  }
}

function makeId(prefix = 'hs'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function tsToMs(val: unknown, fallback = Date.now()): number {
  if (!val) return fallback;
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'object' && val !== null && 'toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (typeof val === 'number') return val;
  return fallback;
}

function sanitizeUsername(raw: string, uid: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  if (cleaned.length >= 3) return cleaned;
  return `member_${uid.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 8).toLowerCase() || 'cg'}`;
}

export type UsernameAvailabilityStatus = {
  available: boolean;
  normalized: string;
  reason: 'ok' | 'taken' | 'invalid' | 'rules_pending';
  error?: string;
};

export async function checkUsernameAvailabilityCloud(
  rawUsername: string,
  excludeUid?: string
): Promise<UsernameAvailabilityStatus> {
  const check = validateUsernameFormat(rawUsername);
  if (!check.ok) {
    return {
      available: false,
      normalized: check.normalized,
      reason: 'invalid',
      error: check.error,
    };
  }
  const normalized = check.normalized;
  let rulesPending = false;
  try {
    const snap = await getDoc(doc(db, 'usernames', normalized));
    if (snap.exists()) {
      const ownerUid = String(snap.data()?.uid || '');
      if (!excludeUid || ownerUid !== excludeUid) {
        return {
          available: false,
          normalized,
          reason: 'taken',
          error: 'यह Username पहले से लिया जा चुका है। कृपया कोई दूसरा Username चुनें।',
        };
      }
      return { available: true, normalized, reason: 'ok' };
    }
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'permission-denied') {
      rulesPending = true;
    } else {
      throw err;
    }
  }

  // Secondary check against existing public profiles (handles legacy accounts created before /usernames)
  try {
    const qSnap = await getDocs(
      query(
        collection(db, 'users_public'),
        where('isBlocked', '==', false),
        where('username', '==', normalized),
        limit(3)
      )
    );
    const conflict = qSnap.docs.find((d) => !excludeUid || d.id !== excludeUid);
    if (conflict) {
      return {
        available: false,
        normalized,
        reason: 'taken',
        error: 'यह Username पहले से किसी सदस्य द्वारा उपयोग किया जा रहा है।',
      };
    }
  } catch {
    // Non-fatal fallback
  }

  if (rulesPending) {
    return { available: true, normalized, reason: 'rules_pending' };
  }
  return { available: true, normalized, reason: 'ok' };
}

export async function claimUsernameCloud(
  rawUsername: string,
  uid: string,
  email: string,
  previousUsername?: string
): Promise<string> {
  const check = validateUsernameFormat(rawUsername);
  if (!check.ok) {
    throw new Error(check.error);
  }
  const normalized = check.normalized;
  const cleanEmail = email.trim().toLowerCase().slice(0, 150);

  // Verify no legacy profile already owns this username
  const availability = await checkUsernameAvailabilityCloud(normalized, uid);
  if (!availability.available && availability.reason === 'taken') {
    throw Object.assign(
      new Error(availability.error || 'यह Username पहले से लिया जा चुका है।'),
      { code: 'USERNAME_TAKEN' }
    );
  }

  if (cleanEmail && availability.reason !== 'rules_pending') {
    const newRef = doc(db, 'usernames', normalized);
    try {
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(newRef);
        if (snap.exists() && String(snap.data()?.uid || '') !== uid) {
          throw Object.assign(
            new Error('यह Username पहले से किसी अन्य सदस्य ने ले लिया है। कृपया दूसरा चुनें।'),
            { code: 'USERNAME_TAKEN' }
          );
        }
        if (snap.exists()) {
          tx.update(newRef, {
            uid,
            username: normalized,
            email: cleanEmail,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(newRef, {
            uid,
            username: normalized,
            email: cleanEmail,
            updatedAt: serverTimestamp(),
          });
        }
      });

      const oldNorm = (previousUsername || '').trim().toLowerCase();
      if (oldNorm && oldNorm !== normalized && /^[a-z0-9_]{3,30}$/.test(oldNorm)) {
        try {
          const oldRef = doc(db, 'usernames', oldNorm);
          const oldSnap = await getDoc(oldRef);
          if (oldSnap.exists() && String(oldSnap.data()?.uid || '') === uid) {
            await deleteDoc(oldRef);
          }
        } catch {
          // Non-fatal cleanup of previous username mapping
        }
      }
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'USERNAME_TAKEN') throw err;
      if (code !== 'permission-denied') {
        throw err;
      }
    }
  }
  return normalized;
}

export async function resolveLoginEmailCloud(identifier: string): Promise<{
  email: string;
  viaUsername: boolean;
}> {
  const parsed = parseLoginIdentifier(identifier);
  if (parsed.kind === 'invalid') {
    throw new Error(parsed.error);
  }
  if (parsed.kind === 'email') {
    return { email: parsed.value, viaUsername: false };
  }
  try {
    const snap = await getDoc(doc(db, 'usernames', parsed.value));
    if (!snap.exists()) {
      throw Object.assign(
        new Error('यह Username किसी खाते से नहीं जुड़ा है। कृपया सही Username या अपना Gmail पता दर्ज करें।'),
        { code: 'USERNAME_NOT_FOUND' }
      );
    }
    const resolvedEmail = String(snap.data()?.email || '').trim().toLowerCase();
    if (!resolvedEmail) {
      throw Object.assign(
        new Error('इस Username के साथ कोई ईमेल पता नहीं मिला। कृपया Gmail से लॉगिन करें।'),
        { code: 'USERNAME_NOT_FOUND' }
      );
    }
    return { email: resolvedEmail, viaUsername: true };
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'USERNAME_NOT_FOUND') throw err;
    if (code === 'permission-denied') {
      throw Object.assign(
        new Error(
          'Username लॉगिन के लिए Firebase Console में अपडेट किए गए Firestore Rules प्रकाशित करना बाकी है। अभी कृपया अपने Gmail पते से लॉगिन करें।'
        ),
        { code: 'USERNAME_RULES_MISSING' }
      );
    }
    throw err;
  }
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function parseRequestJson(init?: RequestInit): Promise<Record<string, unknown>> {
  if (!init?.body || typeof init.body !== 'string') return {};
  try {
    return JSON.parse(init.body) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function loadLocalSecurityLogs(): SecurityLogItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LOCAL_LOGS_KEY);
    return raw ? (JSON.parse(raw) as SecurityLogItem[]) : [];
  } catch {
    return [];
  }
}

function recordLocalSecurityLog(
  actor: UserPublic,
  action: SecurityLogItem['action'],
  targetLabel: string,
  details: string
) {
  if (typeof window === 'undefined') return;
  try {
    const next: SecurityLogItem[] = [
      {
        id: makeId('log'),
        actorUid: actor.uid,
        actorName: actor.displayName,
        action,
        targetLabel,
        details,
        createdAtMs: Date.now(),
      },
      ...loadLocalSecurityLogs(),
    ].slice(0, 120);
    localStorage.setItem(LOCAL_LOGS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

function serializeAppSettingsFromDoc(data?: Record<string, unknown>): AppSettings {
  if (!data) return { ...DEFAULT_APP_SETTINGS };
  return {
    appTagline: String(data.appTagline ?? DEFAULT_APP_SETTINGS.appTagline),
    welcomeTitle: String(data.welcomeTitle ?? DEFAULT_APP_SETTINGS.welcomeTitle),
    announcementEnabled:
      typeof data.announcementEnabled === 'boolean'
        ? data.announcementEnabled
        : DEFAULT_APP_SETTINGS.announcementEnabled,
    announcementText: String(data.announcementText ?? DEFAULT_APP_SETTINGS.announcementText),
    backgroundPreset: (data.backgroundPreset as AppSettings['backgroundPreset']) || DEFAULT_APP_SETTINGS.backgroundPreset,
    customBackgroundUrl: String(data.customBackgroundUrl ?? ''),
    backgroundBlur: Number(data.backgroundBlur ?? DEFAULT_APP_SETTINGS.backgroundBlur),
    backgroundOverlayOpacity: Number(
      data.backgroundOverlayOpacity ?? DEFAULT_APP_SETTINGS.backgroundOverlayOpacity
    ),
    accentColor: String(data.accentColor ?? DEFAULT_APP_SETTINGS.accentColor),
    maintenanceMode: Boolean(data.maintenanceMode),
    maintenanceMessage: String(data.maintenanceMessage ?? DEFAULT_APP_SETTINGS.maintenanceMessage),
    allowRegistrations:
      typeof data.allowRegistrations === 'boolean' ? data.allowRegistrations : true,
    requirePostApproval:
      typeof data.requirePostApproval === 'boolean'
        ? data.requirePostApproval
        : DEFAULT_APP_SETTINGS.requirePostApproval,
    allowMemberDownloads:
      typeof data.allowMemberDownloads === 'boolean' ? data.allowMemberDownloads : true,
    showCulturalMeter:
      typeof data.showCulturalMeter === 'boolean' ? data.showCulturalMeter : true,
    culturalMeterGoal: Number(data.culturalMeterGoal ?? DEFAULT_APP_SETTINGS.culturalMeterGoal),
    hideBundledSeeds: Boolean(data.hideBundledSeeds),
    updatedAtMs: tsToMs(data.updatedAt, 0),
    updatedBy: String(data.updatedBy ?? ''),
  };
}

function buildFirestoreAppSettingsPayload(settings: AppSettings, updatedBy: string) {
  return {
    appTagline: settings.appTagline.slice(0, 200),
    welcomeTitle: settings.welcomeTitle.slice(0, 200),
    announcementEnabled: Boolean(settings.announcementEnabled),
    announcementText: settings.announcementText.slice(0, 600),
    backgroundPreset: settings.backgroundPreset.slice(0, 60),
    customBackgroundUrl: settings.customBackgroundUrl.slice(0, 1000),
    backgroundBlur: Math.min(32, Math.max(0, Math.round(settings.backgroundBlur))),
    backgroundOverlayOpacity: Math.min(95, Math.max(10, Math.round(settings.backgroundOverlayOpacity))),
    accentColor: settings.accentColor.slice(0, 24),
    maintenanceMode: Boolean(settings.maintenanceMode),
    maintenanceMessage: settings.maintenanceMessage.slice(0, 400),
    allowRegistrations: Boolean(settings.allowRegistrations),
    requirePostApproval: Boolean(settings.requirePostApproval),
    allowMemberDownloads: Boolean(settings.allowMemberDownloads),
    showCulturalMeter: Boolean(settings.showCulturalMeter),
    culturalMeterGoal: Math.min(10000, Math.max(10, Math.round(settings.culturalMeterGoal))),
    hideBundledSeeds: Boolean(settings.hideBundledSeeds),
    updatedAt: serverTimestamp(),
    updatedBy: updatedBy.slice(0, 80),
  };
}

function mapDocToUserPublic(
  data: Record<string, unknown>,
  role: 'admitter' | 'member',
  email?: string
): UserPublic {
  return {
    uid: String(data.uid || ''),
    displayName: String(data.displayName || 'संगवारी सदस्य'),
    username: String(data.username || 'member'),
    mobile: email || '',
    bio: String(data.bio || ''),
    avatarUrl: resolveAssetUrl(String(data.avatarUrl || '')),
    city: String(data.city || 'छत्तीसगढ़'),
    role,
    isArtist: Boolean(data.isArtist),
    artistSpecialty: String(data.artistSpecialty || ''),
    isApproved: role === 'admitter' ? true : Boolean(data.isApproved),
    isBlocked: role === 'admitter' ? false : Boolean(data.isBlocked),
    blockedReason: String(data.blockedReason || ''),
    blockedAt: null,
    permissions: normalizePermissions(
      data.permissions as Partial<UserPermissions> | undefined,
      role === 'admitter' ? DEFAULT_USER_PERMISSIONS : RESTRICTED_USER_PERMISSIONS
    ),
    followersCount: Number(data.followersCount || 0),
    followingCount: Number(data.followingCount || 0),
    postsCount: Number(data.postsCount || 0),
    createdAtMs: tsToMs(data.createdAt),
    updatedAtMs: tsToMs(data.updatedAt),
  };
}

function mapDocToPost(data: Record<string, unknown>, likedByMe = false): PostItem {
  return {
    id: String(data.id || ''),
    authorId: String(data.authorId || ''),
    authorName: String(data.authorName || ''),
    authorUsername: String(data.authorUsername || ''),
    authorAvatar: resolveAssetUrl(String(data.authorAvatar || '')),
    mediaType: (data.mediaType as PostItem['mediaType']) || 'text',
    mediaUrl: resolveAssetUrl(String(data.mediaUrl || '')),
    coverUrl: resolveAssetUrl(String(data.coverUrl || '')),
    caption: String(data.caption || ''),
    album: String(data.album || ''),
    playlist: String(data.playlist || ''),
    chhattisgarhCategory: String(data.chhattisgarhCategory || 'सामान्य'),
    hashtags: Array.isArray(data.hashtags) ? data.hashtags.map((h) => String(h)) : [],
    isCloudGallery: Boolean(data.isCloudGallery),
    isFullSize: Boolean(data.isFullSize),
    fileSizeBytes: Number(data.fileSizeBytes || 0),
    likesCount: Number(data.likesCount || 0),
    commentsCount: Number(data.commentsCount || 0),
    sharesCount: Number(data.sharesCount || 0),
    likedByMe,
    isFeatured: Boolean(data.isFeatured),
    status: (data.status as PostItem['status']) || 'active',
    createdAtMs: tsToMs(data.createdAt),
    updatedAtMs: tsToMs(data.updatedAt),
  };
}

async function fetchAppSettings(): Promise<AppSettings> {
  const path = `app_settings/${SETTINGS_DOC_ID}`;
  try {
    const snap = await getDoc(doc(db, 'app_settings', SETTINGS_DOC_ID));
    if (!snap.exists()) return { ...DEFAULT_APP_SETTINGS };
    return serializeAppSettingsFromDoc(snap.data());
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

async function checkIsAdminUser(firebaseUser: User): Promise<boolean> {
  if ((firebaseUser.email || '').toLowerCase() === ADMIN_EMAIL && firebaseUser.emailVerified) {
    return true;
  }
  try {
    const adminSnap = await getDoc(doc(db, 'admins', firebaseUser.uid));
    return adminSnap.exists();
  } catch {
    return false;
  }
}

async function seedCuratedCloudContentIfEmpty(adminUser: UserPublic) {
  try {
    const settingsSnap = await getDoc(doc(db, 'app_settings', SETTINGS_DOC_ID));
    if (settingsSnap.exists() && Boolean(settingsSnap.data()?.hideBundledSeeds)) {
      return;
    }
    const existingSnap = await getDocs(query(collection(db, 'posts'), limit(1)));
    if (!existingSnap.empty) return;

    const starterPosts: Array<{
      id: string;
      mediaType: PostItem['mediaType'];
      mediaUrl: string;
      caption: string;
      album: string;
      cgCategory: string;
      hashtags: string[];
      isCloudGallery: boolean;
    }> = [
      {
        id: 'cg_seed_1',
        mediaType: 'photo',
        mediaUrl: './src/assets/images/cg_chitrakote_falls_1797066204959.jpg',
        caption:
          'बस्तर के गौरव — चित्रकोट जलप्रपात के संध्या बेला के मनमोहक दृश्य। हमर क्लाउड गैलरी म छत्तीसगढ़ के सुरता ला संजो के रखव! #छत्तीसगढ़ #बस्तर #हमरसुरता #Chitrakote',
        album: 'खास यादें',
        cgCategory: 'संस्कृति',
        hashtags: ['#छत्तीसगढ़', '#बस्तर', '#हमरसुरता', '#Chitrakote'],
        isCloudGallery: true,
      },
      {
        id: 'cg_seed_2',
        mediaType: 'photo',
        mediaUrl: './src/assets/images/cg_folk_dance_1797066204684.jpg',
        caption:
          'राउत नाचा अउ मड़ई मेला के रंग! पारंपरिक दोहा अउ मांदर के थाप म झूमत हमर छत्तीसगढ़ी संस्कृति। #राउतनाचा #लोकनृत्य #छत्तीसगढ़ीसंस्कृति',
        album: 'त्योहार',
        cgCategory: 'त्योहार',
        hashtags: ['#राउतनाचा', '#लोकनृत्य', '#छत्तीसगढ़ीसंस्कृति'],
        isCloudGallery: true,
      },
      {
        id: 'cg_seed_3',
        mediaType: 'photo',
        mediaUrl: './src/assets/images/cg_dhokra_art_1797066204813.jpg',
        caption:
          'बस्तर के विश्व प्रसिद्ध ढोकरा शिल्प अउ कोसा सिल्क कला। स्थानीय कलाकार मन के हाथ के जादू। #ढोकराआर्ट #कोसासिल्क #कलाकार',
        album: 'खास यादें',
        cgCategory: 'कलाकार',
        hashtags: ['#ढोकराआर्ट', '#कोसासिल्क', '#कलाकार'],
        isCloudGallery: true,
      },
      {
        id: 'cg_seed_shlok_1',
        mediaType: 'text',
        mediaUrl: '',
        caption:
          '📜 छत्तीसगढ़ी श्लोक अउ दोहा:\n"अन्नदाता माटी हमर, हरियर धान सिंगार।\nजय जोहार सब संगवारी, छत्तीसगढ़ हमर दुलार।"\n\nभावार्थ: हमर छत्तीसगढ़ की उर्वरा माटी अउ किसान मन के मेहनत से ही जीवन हरियर रहिथे। #छत्तीसगढ़ीश्लोक #संस्कृति #हमरसुरता',
        album: '',
        cgCategory: 'श्लोक अउ दोहा',
        hashtags: ['#छत्तीसगढ़ीश्लोक', '#संस्कृति', '#हमरसुरता'],
        isCloudGallery: false,
      },
      {
        id: 'cg_seed_4',
        mediaType: 'photo',
        mediaUrl: './src/assets/images/cg_hareli_festival_1797066207138.jpg',
        caption:
          'हरेली अउ तीजा तिहार के पावन बधई! धान के हरियाली अउ चीला-ठेठरी के संग हमर छत्तीसगढ़ी अस्मिता। #हरेली #तीजा #छत्तीसगढ़ीबोली',
        album: 'त्योहार',
        cgCategory: 'त्योहार',
        hashtags: ['#हरेली', '#तीजा', '#छत्तीसगढ़ीबोली'],
        isCloudGallery: true,
      },
      {
        id: 'cg_seed_5_music',
        mediaType: 'photo',
        mediaUrl: './src/assets/images/cg_folk_music_1797066206089.jpg',
        caption:
          'मांदर, झांझ अउ बांसुरी के सुमधुर संगम — छत्तीसगढ़ी लोकगीत अउ ददरिया हमर सुरता के प्राण हे। #लोकगीत #मांदर #छत्तीसगढ़ीसंगीत #हमरसुरता',
        album: 'संस्कृति',
        cgCategory: 'लोकगीत',
        hashtags: ['#लोकगीत', '#मांदर', '#छत्तीसगढ़ीसंगीत', '#हमरसुरता'],
        isCloudGallery: true,
      },
    ];

    for (const item of starterPosts) {
      await setDoc(doc(db, 'posts', item.id), {
        id: item.id,
        authorId: adminUser.uid,
        authorName: adminUser.displayName,
        authorUsername: adminUser.username,
        authorAvatar: adminUser.avatarUrl,
        mediaType: item.mediaType,
        mediaUrl: item.mediaUrl,
        coverUrl: '',
        caption: item.caption,
        album: item.album,
        playlist: '',
        chhattisgarhCategory: item.cgCategory,
        hashtags: item.hashtags,
        isCloudGallery: item.isCloudGallery,
        isFullSize: item.isCloudGallery,
        fileSizeBytes: 0,
        likesCount: 0,
        commentsCount: 0,
        sharesCount: 0,
        isFeatured: true,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await setDoc(doc(db, 'playlists', 'pl_sua_dadariya'), {
      id: 'pl_sua_dadariya',
      ownerId: adminUser.uid,
      ownerName: adminUser.displayName,
      title: 'सुआ अउ ददरिया',
      category: 'लोकगीत',
      description: 'छत्तीसगढ़ के पारंपरिक सुआ अउ ददरिया गीत मन के मधुर संकलन।',
      createdAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'link_memories', 'lnk_cg_culture'), {
      id: 'lnk_cg_culture',
      ownerId: adminUser.uid,
      ownerName: adminUser.displayName,
      ownerAvatar: adminUser.avatarUrl,
      title: 'छत्तीसगढ़ पर्यटन व विरासत पोर्टल',
      url: 'https://www.chhattisgarhtourism.in/',
      category: 'संस्कृति व पर्यटन',
      description: 'बस्तर, सिरपुर, भोरमदेव और छत्तीसगढ़ के प्रमुख ऐतिहासिक स्थलों की आधिकारिक जानकारी।',
      status: 'active',
      createdAt: serverTimestamp(),
    });
  } catch {
    // Ignore non-fatal seed failure
  }
}

export async function ensureCloudUserRecord(firebaseUser: User): Promise<UserPublic> {
  const { user } = await ensureCloudUserRecordWithStatus(firebaseUser);
  return user;
}

export async function ensureCloudUserRecordWithStatus(
  firebaseUser: User
): Promise<{ user: UserPublic; isNewUser: boolean }> {
  const uid = firebaseUser.uid;
  const isAdmin = await checkIsAdminUser(firebaseUser);
  const role: 'admitter' | 'member' = isAdmin ? 'admitter' : 'member';

  if (isAdmin) {
    try {
      const adminDocSnap = await getDoc(doc(db, 'admins', uid));
      if (!adminDocSnap.exists()) {
        await setDoc(doc(db, 'admins', uid), {
          uid,
          email: firebaseUser.email || ADMIN_EMAIL,
          createdAt: serverTimestamp(),
        });
      }
      const settingsSnap = await getDoc(doc(db, 'app_settings', SETTINGS_DOC_ID));
      if (!settingsSnap.exists()) {
        await setDoc(
          doc(db, 'app_settings', SETTINGS_DOC_ID),
          buildFirestoreAppSettingsPayload(DEFAULT_APP_SETTINGS, firebaseUser.displayName || 'एडमिटर')
        );
      }
    } catch {
      // Admin may already authenticate via email claim in rules
    }
  }

  const userDocRef = doc(db, 'users_public', uid);
  let snap;
  try {
    snap = await getDoc(userDocRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users_public/${uid}`);
  }

  if (snap.exists()) {
    const mapped = mapDocToUserPublic(snap.data(), role, firebaseUser.email || undefined);
    // Ensure private profile doc and admission request doc exist so Admitter & user never lose cross-device linkage
    try {
      const privRef = doc(db, 'users_private', uid);
      const privSnap = await getDoc(privRef);
      if (!privSnap.exists()) {
        await setDoc(privRef, {
          uid,
          email: (firebaseUser.email || '').slice(0, 150),
          phone: (firebaseUser.phoneNumber || '').slice(0, 30),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      if (!isAdmin && !mapped.isApproved) {
        const reqRef = doc(db, 'admission_requests', uid);
        const reqSnap = await getDoc(reqRef);
        if (!reqSnap.exists()) {
          await setDoc(reqRef, {
            uid,
            displayName: mapped.displayName.slice(0, 80),
            username: mapped.username.slice(0, 40),
            city: mapped.city.slice(0, 80),
            reason: 'Google क्लाउड अकाउंट द्वारा सदस्य एडमिशन अनुरोध।',
            status: 'pending',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
    } catch {
      // Non-fatal backfill
    }
    if (isAdmin) {
      await seedCuratedCloudContentIfEmpty(mapped);
    }
    return { user: mapped, isNewUser: false };
  }

  const settings = await fetchAppSettings();
  if (!isAdmin && !settings.allowRegistrations) {
    throw new Error('एडमिटर द्वारा नए पंजीकरण अभी अस्थायी रूप से बंद किए गए हैं।');
  }

  const pendingMeta = consumePendingSignupMeta(uid);
  const displayName = (
    pendingMeta?.displayName ||
    firebaseUser.displayName ||
    firebaseUser.email?.split('@')[0] ||
    (firebaseUser.phoneNumber ? `सदस्य ${firebaseUser.phoneNumber.slice(-4)}` : 'हमर सुरता सदस्य')
  ).slice(0, 80);

  let username = sanitizeUsername(
    pendingMeta?.username ||
      suggestUsernameFromSeed(displayName, firebaseUser.email || ''),
    uid
  );
  if (firebaseUser.email) {
    try {
      const av = await checkUsernameAvailabilityCloud(username, uid);
      if (!av.available && av.reason === 'taken') {
        const suffix = uid.replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toLowerCase() || 'cg';
        username = `${username.slice(0, 25)}_${suffix}`;
      }
      await claimUsernameCloud(username, uid, firebaseUser.email);
    } catch {
      // Fallback: keep non-conflicting generated username even if /usernames rules are not yet published
    }
  }

  let avatarUrl = (
    firebaseUser.photoURL || './src/assets/images/cg_artist_portrait_1797066206454.jpg'
  ).slice(0, 500);
  const city = (isAdmin ? 'रायपुर, छत्तीसगढ़' : pendingMeta?.city || 'छत्तीसगढ़').slice(0, 80);
  const privatePhone = (pendingMeta?.phone || firebaseUser.phoneNumber || '').trim().slice(0, 30);
  const isArtist = isAdmin ? true : Boolean(pendingMeta?.isArtist);
  const bio = (
    pendingMeta?.bio ||
    (isAdmin
      ? 'हमर सुरता क्लाउड गैलरी, छत्तीसगढ़ी श्लोक अउ समुदाय एडमिटर।'
      : 'छत्तीसगढ़ की माटी अउ सुरता से जुड़े नए संगवारी।')
  )
    .trim()
    .slice(0, 300);
  const admissionReason = (
    pendingMeta?.reason ||
    'Firebase क्लाउड अकाउंट द्वारा नया सदस्य एडमिशन अनुरोध।'
  ).slice(0, 300);

  const permissions = isAdmin ? { ...DEFAULT_USER_PERMISSIONS } : { ...RESTRICTED_USER_PERMISSIONS };

  const publicDocData = {
    uid,
    displayName,
    username,
    bio,
    avatarUrl,
    city,
    isArtist,
    artistSpecialty: isAdmin ? 'सांस्कृतिक संरक्षक एवं एडमिटर' : isArtist ? 'लोक कलाकार' : '',
    isApproved: isAdmin,
    isBlocked: false,
    blockedReason: '',
    permissions,
    followersCount: 0,
    followingCount: 0,
    postsCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(userDocRef, publicDocData);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `users_public/${uid}`);
  }

  try {
    await setDoc(doc(db, 'users_private', uid), {
      uid,
      email: (firebaseUser.email || '').slice(0, 150),
      phone: privatePhone,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `users_private/${uid}`);
  }

  // Upload optional profile photo chosen during signup after user record is created
  if (pendingAvatarBlob) {
    const avatarPayload = pendingAvatarBlob;
    pendingAvatarBlob = null;
    try {
      const uploadedAvatar = await uploadToCloudWithFallback(
        avatarPayload.blob,
        avatarPayload.filename,
        uid,
        { purpose: 'avatar', isPrivate: false }
      );
      if (uploadedAvatar.url && uploadedAvatar.url.length <= 500) {
        avatarUrl = uploadedAvatar.url;
        await updateDoc(userDocRef, {
          avatarUrl,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
    } catch {
      // Non-fatal: signup succeeds even if optional avatar upload fails
    }
  }

  if (!isAdmin) {
    try {
      await setDoc(doc(db, 'admission_requests', uid), {
        uid,
        displayName,
        username,
        city,
        reason: admissionReason,
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `admission_requests/${uid}`);
    }
  }

  const now = Date.now();
  const createdUser: UserPublic = {
    uid,
    displayName,
    username,
    mobile: firebaseUser.email || '',
    bio: publicDocData.bio,
    avatarUrl: resolveAssetUrl(avatarUrl),
    city: publicDocData.city,
    role,
    isArtist: publicDocData.isArtist,
    artistSpecialty: publicDocData.artistSpecialty,
    isApproved: isAdmin,
    isBlocked: false,
    blockedReason: '',
    blockedAt: null,
    permissions,
    followersCount: 0,
    followingCount: 0,
    postsCount: 0,
    createdAtMs: now,
    updatedAtMs: now,
  };

  if (isAdmin) {
    await seedCuratedCloudContentIfEmpty(createdUser);
  }

  return { user: createdUser, isNewUser: true };
}

export async function signInWithGoogleForSignup(
  preferredDisplayName?: string
): Promise<{ user: UserPublic; isNewUser: boolean }> {
  assertBrowserOnline();
  try {
    const cred = await signInWithPopup(auth, googleProvider);
    if (!isCloudUserVerified(cred.user)) {
      await signOut(auth);
      throw new Error('कृपया सत्यापित (Verified) Google ईमेल खाते से रजिस्टर करें।');
    }
    const cleanName = (preferredDisplayName || '').trim().slice(0, 80);
    if (cleanName) {
      savePendingSignupMeta(cred.user.uid, {
        displayName: cleanName,
        city: 'छत्तीसगढ़',
        phone: cred.user.phoneNumber || '',
        isArtist: false,
        reason: 'Google क्लाउड अकाउंट द्वारा नया सदस्य एडमिशन अनुरोध।',
      });
    }
    pendingLinkCredential = null;
    setRedirectPending(false);
    setFirebaseCloudMode(true);
    return ensureCloudUserRecordWithStatus(cred.user);
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/account-exists-with-different-credential') {
      const pendingCred = GoogleAuthProvider.credentialFromError(
        err as Parameters<typeof GoogleAuthProvider.credentialFromError>[0]
      );
      const conflictEmail = String(
        (err as { customData?: { email?: string } })?.customData?.email || ''
      )
        .trim()
        .toLowerCase();
      if (pendingCred && conflictEmail) {
        pendingLinkCredential = { email: conflictEmail, credential: pendingCred };
      }
      throw err;
    }
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
      setRedirectPending(true);
      setFirebaseCloudMode(true);
      try {
        await signInWithRedirect(auth, googleProvider);
      } catch (redirectErr) {
        setRedirectPending(false);
        setFirebaseCloudMode(false);
        throw redirectErr;
      }
      throw Object.assign(new Error('Google लॉगिन पेज पर भेजा जा रहा है...'), {
        code: 'AUTH_REDIRECT_STARTED',
      });
    }
    throw err;
  }
}

export async function updateOnboardingProfileCloud(input: {
  displayName?: string;
  username?: string;
  bio?: string;
  phone?: string;
  city?: string;
  isArtist?: boolean;
  reason?: string;
  avatarFile?: File | null;
}): Promise<UserPublic> {
  await auth.authStateReady();
  const current = auth.currentUser;
  if (!current || !isCloudUserVerified(current)) {
    throw new Error('सत्र समाप्त हो गया है। कृपया पुनः लॉगिन करें।');
  }
  const uid = current.uid;
  const userRef = doc(db, 'users_public', uid);
  const userSnap = await getDoc(userRef);
  if (!userSnap.exists()) {
    return ensureCloudUserRecord(current);
  }

  const existing = userSnap.data();
  const isAdmin = await checkIsAdminUser(current);
  const nextName = (input.displayName || String(existing.displayName || 'हमर सुरता सदस्य'))
    .trim()
    .slice(0, 80);
  const nextCity = (input.city || String(existing.city || 'छत्तीसगढ़')).trim().slice(0, 80);
  const nextBio = (
    typeof input.bio === 'string' && input.bio.trim()
      ? input.bio.trim()
      : String(existing.bio || 'छत्तीसगढ़ की माटी अउ सुरता से जुड़े संगवारी।')
  ).slice(0, 300);
  const nextIsArtist = typeof input.isArtist === 'boolean' ? input.isArtist : Boolean(existing.isArtist);
  const oldUsername = String(existing.username || '').trim().toLowerCase();
  let nextUsername = oldUsername;
  if (input.username && input.username.trim()) {
    nextUsername = await claimUsernameCloud(
      input.username,
      uid,
      current.email || '',
      oldUsername
    );
  }

  let nextAvatarUrl = String(existing.avatarUrl || '');

  if (input.avatarFile) {
    try {
      const uploadedAvatar = await uploadToCloudWithFallback(
        input.avatarFile,
        input.avatarFile.name,
        uid,
        { purpose: 'avatar', isPrivate: false }
      );
      if (uploadedAvatar.url && uploadedAvatar.url.length <= 500) {
        nextAvatarUrl = uploadedAvatar.url;
      }
    } catch {
      // Non-fatal: keep existing avatar if optional upload fails
    }
  }

  try {
    if (nextName && nextName !== current.displayName) {
      await updateProfile(current, { displayName: nextName });
    }
  } catch {
    // Non-fatal Auth profile update
  }

  await updateDoc(userRef, {
    displayName: nextName,
    username: nextUsername || oldUsername,
    bio: nextBio,
    city: nextCity,
    isArtist: nextIsArtist,
    artistSpecialty: isAdmin
      ? 'सांस्कृतिक संरक्षक एवं एडमिटर'
      : nextIsArtist
        ? 'लोक कलाकार'
        : '',
    avatarUrl: nextAvatarUrl.slice(0, 500),
    updatedAt: serverTimestamp(),
  });

  const cleanPhone = (input.phone || '').trim().slice(0, 30);
  if (cleanPhone) {
    try {
      const privRef = doc(db, 'users_private', uid);
      const privSnap = await getDoc(privRef);
      if (privSnap.exists()) {
        await updateDoc(privRef, {
          email: (current.email || String(privSnap.data()?.email || '')).slice(0, 150),
          phone: cleanPhone,
          updatedAt: serverTimestamp(),
        });
      }
    } catch {
      // Non-fatal private phone save
    }
  }

  if (!isAdmin && !Boolean(existing.isApproved)) {
    try {
      const reqRef = doc(db, 'admission_requests', uid);
      const reqSnap = await getDoc(reqRef);
      if (reqSnap.exists()) {
        await updateDoc(reqRef, {
          displayName: nextName,
          username: (nextUsername || oldUsername).slice(0, 40),
          city: nextCity,
          reason: (
            input.reason ||
            String(reqSnap.data()?.reason || 'Google क्लाउड अकाउंट द्वारा नया सदस्य एडमिशन अनुरोध।')
          )
            .trim()
            .slice(0, 300),
          status: 'pending',
          updatedAt: serverTimestamp(),
        });
      }
    } catch {
      // Non-fatal admission metadata update
    }
  }

  return ensureCloudUserRecord(current);
}

export async function signInWithGoogleCloud(): Promise<UserPublic> {
  assertBrowserOnline();
  try {
    const cred = await signInWithPopup(auth, googleProvider);
    if (!isCloudUserVerified(cred.user)) {
      await signOut(auth);
      throw new Error('कृपया सत्यापित (Verified) Google ईमेल खाते से लॉगिन करें।');
    }
    pendingLinkCredential = null;
    setRedirectPending(false);
    setFirebaseCloudMode(true);
    return ensureCloudUserRecord(cred.user);
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    const msg = err instanceof Error ? err.message : '';
    if (code === 'auth/account-exists-with-different-credential') {
      const pendingCred = GoogleAuthProvider.credentialFromError(
        err as Parameters<typeof GoogleAuthProvider.credentialFromError>[0]
      );
      const conflictEmail = String(
        (err as { customData?: { email?: string } })?.customData?.email || ''
      )
        .trim()
        .toLowerCase();
      if (pendingCred && conflictEmail) {
        pendingLinkCredential = { email: conflictEmail, credential: pendingCred };
      }
      throw err;
    }
    if (code === 'auth/unauthorized-domain' || msg.includes('auth/unauthorized-domain')) {
      setRedirectPending(false);
      setFirebaseCloudMode(false);
      throw err;
    }
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
      setRedirectPending(true);
      setFirebaseCloudMode(true);
      try {
        await signInWithRedirect(auth, googleProvider);
      } catch (redirectErr) {
        setRedirectPending(false);
        setFirebaseCloudMode(false);
        throw redirectErr;
      }
      throw Object.assign(new Error('Google लॉगिन पेज पर भेजा जा रहा है...'), {
        code: 'AUTH_REDIRECT_STARTED',
      });
    }
    throw err;
  }
}

export async function signInWithEmailCloud(
  identifier: string,
  password: string
): Promise<UserPublic> {
  assertBrowserOnline();
  const { email: cleanEmail } = await resolveLoginEmailCloud(identifier);
  const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
  if (!cred.user.emailVerified) {
    try {
      await reload(cred.user);
    } catch {
      // Ignore reload failure and fall back to existing flag
    }
  }
  if (!cred.user.emailVerified) {
    setFirebaseCloudMode(false);
    throw Object.assign(
      new Error('कृपया पहले अपने ईमेल इनबॉक्स में भेजे गए लिंक से खाता सत्यापित (Verify) करें।'),
      { code: 'EMAIL_NOT_VERIFIED' }
    );
  }
  // Safe automatic account linking: attach pending Google credential to the SAME existing UID
  if (
    pendingLinkCredential &&
    pendingLinkCredential.email === cleanEmail
  ) {
    const toLink = pendingLinkCredential.credential;
    pendingLinkCredential = null;
    try {
      await linkWithCredential(cred.user, toLink);
    } catch {
      // Non-fatal if already linked or provider rejected; existing account login continues cleanly
    }
  }
  setRedirectPending(false);
  setFirebaseCloudMode(true);
  return ensureCloudUserRecord(cred.user);
}

export async function registerWithEmailCloud(input: {
  displayName: string;
  username?: string;
  email: string;
  password: string;
  phone?: string;
  city?: string;
  bio?: string;
  isArtist?: boolean;
  reason?: string;
  avatarFile?: File | null;
}): Promise<{ email: string; needsVerification: true }> {
  assertBrowserOnline();
  const cleanEmail = input.email.trim().toLowerCase();
  const cleanName = input.displayName.trim().slice(0, 80);

  let cleanUsername = '';
  if (input.username && input.username.trim()) {
    const check = await checkUsernameAvailabilityCloud(input.username);
    if (!check.available) {
      throw Object.assign(new Error(check.error || 'यह Username उपलब्ध नहीं है।'), {
        code: check.reason === 'taken' ? 'USERNAME_TAKEN' : 'INVALID_USERNAME',
      });
    }
    cleanUsername = check.normalized;
  }

  const cred = await createUserWithEmailAndPassword(auth, cleanEmail, input.password);
  try {
    if (cleanName) {
      await updateProfile(cred.user, { displayName: cleanName });
    }
  } catch {
    // Non-fatal profile name update
  }
  pendingAvatarBlob = input.avatarFile
    ? { blob: input.avatarFile, filename: input.avatarFile.name }
    : null;
  savePendingSignupMeta(cred.user.uid, {
    displayName: cleanName || cleanEmail.split('@')[0] || 'हमर सुरता सदस्य',
    username: cleanUsername || undefined,
    bio: (input.bio || '').trim().slice(0, 300),
    city: (input.city || 'छत्तीसगढ़').trim().slice(0, 80),
    phone: (input.phone || '').trim().slice(0, 30),
    isArtist: Boolean(input.isArtist),
    reason: (
      input.reason || 'Firebase क्लाउड अकाउंट द्वारा नया सदस्य एडमिशन अनुरोध।'
    )
      .trim()
      .slice(0, 300),
  });
  await sendEmailVerification(cred.user);
  setFirebaseCloudMode(false);
  return { email: cleanEmail, needsVerification: true };
}

function formatPhoneAuthError(err: unknown): Error {
  const code = (err as { code?: string })?.code || '';
  if (code === 'auth/operation-not-allowed') {
    return new Error(
      'मोबाइल OTP लॉगिन अभी Firebase Console में चालू नहीं है। कृपया Google या ईमेल लॉगिन का उपयोग करें।'
    );
  }
  if (code === 'auth/billing-not-enabled') {
    return new Error(
      'SMS OTP भेजने के लिए Firebase Blaze प्लान आवश्यक है। अभी Google या ईमेल से लॉगिन करें।'
    );
  }
  if (code === 'auth/invalid-phone-number') {
    return new Error('कृपया सही 10 अंकों का मोबाइल नंबर (+91 सहित) दर्ज करें।');
  }
  if (code === 'auth/too-many-requests' || code === 'auth/quota-exceeded') {
    return new Error('बहुत अधिक OTP प्रयास किए गए। कृपया कुछ देर बाद पुनः प्रयास करें या Google लॉगिन करें।');
  }
  if (code === 'auth/invalid-verification-code') {
    return new Error('गलत OTP कोड। कृपया SMS में मिला 6 अंकों का कोड सही से डालें।');
  }
  if (code === 'auth/code-expired') {
    return new Error('OTP की समय-सीमा समाप्त हो गई है। कृपया नया OTP मंगाएं।');
  }
  if (code === 'auth/captcha-check-failed') {
    return new Error('सुरक्षा जांच (reCAPTCHA) असफल रही। कृपया पेज रिफ्रेश करके पुनः प्रयास करें।');
  }
  return new Error(formatFirebaseAuthError(err, window.location.hostname || '').message);
}

export async function sendPhoneOtpCloud(
  rawPhone: string,
  recaptchaContainerId: string
): Promise<ConfirmationResult> {
  assertBrowserOnline();
  const digits = rawPhone.replace(/[^\d+]/g, '');
  const e164 = digits.startsWith('+')
    ? digits
    : digits.length === 10
      ? `+91${digits}`
      : `+${digits}`;
  if (!/^\+\d{10,15}$/.test(e164)) {
    throw new Error('कृपया सही मोबाइल नंबर दर्ज करें (जैसे 9876543210 या +919876543210)।');
  }
  clearRecaptchaVerifier();
  try {
    const verifier = new RecaptchaVerifier(auth, recaptchaContainerId, {
      size: 'normal',
    });
    activeRecaptchaVerifier = verifier;
    const confirmation = await signInWithPhoneNumber(auth, e164, verifier);
    return confirmation;
  } catch (err) {
    clearRecaptchaVerifier();
    throw formatPhoneAuthError(err);
  }
}

export async function verifyPhoneOtpCloud(
  confirmation: ConfirmationResult,
  otpCode: string,
  meta?: { displayName?: string; city?: string }
): Promise<UserPublic> {
  assertBrowserOnline();
  const cleanCode = otpCode.trim();
  if (!/^\d{6}$/.test(cleanCode)) {
    throw new Error('कृपया 6 अंकों का सही OTP दर्ज करें।');
  }
  try {
    const cred = await confirmation.confirm(cleanCode);
    clearRecaptchaVerifier();
    if (meta?.displayName || meta?.city) {
      savePendingSignupMeta(cred.user.uid, {
        displayName: (meta.displayName || '').trim().slice(0, 80),
        city: (meta.city || 'छत्तीसगढ़').trim().slice(0, 80),
        phone: cred.user.phoneNumber || '',
        isArtist: false,
        reason: 'मोबाइल OTP द्वारा नया सदस्य एडमिशन अनुरोध।',
      });
    }
    setRedirectPending(false);
    setFirebaseCloudMode(true);
    return ensureCloudUserRecord(cred.user);
  } catch (err) {
    throw formatPhoneAuthError(err);
  }
}

export async function resendVerificationEmailCloud(): Promise<void> {
  await auth.authStateReady();
  const current = auth.currentUser;
  if (!current) {
    throw new Error('सत्यापन ईमेल भेजने के लिए कृपया अपना ईमेल और पासवर्ड डालकर एक बार लॉगिन दबाएं।');
  }
  await sendEmailVerification(current);
}

export async function checkEmailVerificationCloud(): Promise<UserPublic> {
  await auth.authStateReady();
  const current = auth.currentUser;
  if (!current) {
    throw new Error('कृपया अपना ईमेल और पासवर्ड डालकर लॉगिन करें।');
  }
  await reload(current);
  const refreshed = auth.currentUser;
  if (!refreshed || !refreshed.emailVerified) {
    throw Object.assign(
      new Error('ईमेल अभी सत्यापित नहीं हुआ है। कृपया इनबॉक्स/स्पैम में भेजे गए लिंक पर क्लिक करें।'),
      { code: 'EMAIL_NOT_VERIFIED' }
    );
  }
  setFirebaseCloudMode(true);
  return ensureCloudUserRecord(refreshed);
}

export async function sendPasswordResetCloud(identifier: string): Promise<{ sentToLabel: string }> {
  assertBrowserOnline();
  const { email: cleanEmail, viaUsername } = await resolveLoginEmailCloud(identifier);
  await sendPasswordResetEmail(auth, cleanEmail);
  return {
    sentToLabel: viaUsername ? maskEmailAddress(cleanEmail) : cleanEmail,
  };
}

export async function signOutFirebaseCloud(): Promise<void> {
  setRedirectPending(false);
  setFirebaseCloudMode(false);
  try {
    await signOut(auth);
  } catch {
    // Ignore sign-out errors
  }
}

export async function restoreFirebaseCloudSession(): Promise<UserPublic | null> {
  await auth.authStateReady();
  let redirectUser: User | null = null;
  if (isRedirectPending()) {
    try {
      const redirectRes = await getRedirectResult(auth);
      if (redirectRes?.user) {
        redirectUser = redirectRes.user;
      }
    } catch (err) {
      lastRedirectError = err;
    } finally {
      setRedirectPending(false);
    }
  }

  let user: User | null = redirectUser || auth.currentUser;
  if (!user && hasSavedFirebaseCloudSession()) {
    user = await new Promise<User | null>((resolve) => {
      const timer = setTimeout(() => resolve(auth.currentUser), 2000);
      const unsub = onAuthStateChanged(auth, (u) => {
        clearTimeout(timer);
        unsub();
        resolve(u);
      });
    });
  }

  if (!isCloudUserVerified(user)) {
    setFirebaseCloudMode(false);
    return null;
  }
  setFirebaseCloudMode(true);
  return ensureCloudUserRecord(user as User);
}

async function requireCloudCaller(): Promise<{ firebaseUser: User; profile: UserPublic }> {
  await auth.authStateReady();
  const firebaseUser = auth.currentUser;
  if (!firebaseUser || !isCloudUserVerified(firebaseUser)) {
    throw Object.assign(new Error('सत्र समाप्त हो गया है। कृपया पुनः लॉगिन करें।'), { status: 401 });
  }
  const profile = await ensureCloudUserRecord(firebaseUser);
  if (profile.isBlocked && profile.role !== 'admitter') {
    throw Object.assign(
      new Error(profile.blockedReason || 'आपका खाता एडमिटर द्वारा ब्लॉक किया गया है।'),
      { status: 403, code: 'USER_BLOCKED' }
    );
  }
  return { firebaseUser, profile };
}

async function getCloudUserRoleMap(): Promise<Set<string>> {
  const adminUids = new Set<string>();
  try {
    const snap = await getDocs(query(collection(db, 'admins'), limit(50)));
    snap.forEach((d) => adminUids.add(d.id));
  } catch {
    // Non-admins cannot list /admins
  }
  return adminUids;
}

async function fetchLikedPostIdsForUser(uid: string, postIds: string[]): Promise<Set<string>> {
  const liked = new Set<string>();
  const batch = postIds.slice(0, 40);
  await Promise.all(
    batch.map(async (pid) => {
      try {
        const s = await getDoc(doc(db, 'posts', pid, 'likes', uid));
        if (s.exists()) liked.add(pid);
      } catch {
        // Ignore non-active post like lookups
      }
    })
  );
  return liked;
}

async function createCloudNotification(
  recipientId: string,
  actor: UserPublic,
  type: NotificationItem['type'],
  message: string,
  targetPostId = ''
) {
  if (!recipientId || recipientId === actor.uid) return;
  const notifId = makeId('ntf');
  try {
    await setDoc(doc(db, 'notifications', notifId), {
      id: notifId,
      recipientId,
      actorId: actor.uid,
      actorName: actor.displayName.slice(0, 80),
      actorAvatar: actor.avatarUrl.slice(0, 500),
      type,
      message: message.slice(0, 240),
      targetPostId: targetPostId.slice(0, 128),
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal notification write
  }
}

export async function handleFirebaseCloudFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const parsed = new URL(rawUrl, typeof window !== 'undefined' ? window.location.href : 'http://localhost');
  const apiIdx = parsed.pathname.indexOf('/api/');
  const pathname = apiIdx >= 0 ? parsed.pathname.slice(apiIdx) : parsed.pathname;
  const method = (init?.method || 'GET').toUpperCase();

  try {
    // Public routes
    if (pathname === '/api/health') {
      return jsonResponse({ ok: true, app: 'Hamar Surta', cloud: true });
    }

    if (pathname === '/api/app-settings' && method === 'GET') {
      const appSettings = await fetchAppSettings();
      return jsonResponse({ appSettings });
    }

    if (pathname === '/api/auth/admitter-status' && method === 'GET') {
      return jsonResponse({
        claimed: true,
        admitterName: 'हमर सुरता एडमिटर',
        admitterAvatar: '',
      });
    }

    const qrPhotoMatch = pathname.match(/^\/api\/qr-photo\/([^/]+)$/);
    if (qrPhotoMatch && method === 'GET') {
      const postId = decodeURIComponent(qrPhotoMatch[1]);
      const snap = await getDoc(doc(db, 'posts', postId));
      if (!snap.exists() || snap.data().status !== 'active') {
        return jsonResponse({ error: 'यह फ़ोटो उपलब्ध नहीं है या सक्रिय नहीं है।' }, 404);
      }
      return jsonResponse({ post: mapDocToPost(snap.data(), false) });
    }

    if (pathname === '/api/auth/me' && method === 'GET') {
      const { profile } = await requireCloudCaller();
      return jsonResponse({ user: profile });
    }

    if (pathname === '/api/auth/session' && method === 'GET') {
      try {
        const { profile } = await requireCloudCaller();
        const appSettings = await fetchAppSettings();
        return jsonResponse({ authenticated: true, user: profile, appSettings });
      } catch {
        const appSettings = await fetchAppSettings();
        return jsonResponse({ authenticated: false, user: null, appSettings });
      }
    }

    // Protected routes
    const { profile: caller } = await requireCloudCaller();
    const appSettings = await fetchAppSettings();

    if ((pathname === '/api/admission/status' || pathname === '/api/admission/my-request') && method === 'GET') {
      let reqItem: AdmissionRequestItem | null = null;
      try {
        const snap = await getDoc(doc(db, 'admission_requests', caller.uid));
        if (snap.exists()) {
          const d = snap.data();
          reqItem = {
            uid: String(d.uid),
            displayName: String(d.displayName || caller.displayName),
            username: String(d.username || caller.username),
            mobile: caller.mobile || '',
            city: String(d.city || caller.city),
            reason: String(d.reason || ''),
            status: (d.status as AdmissionRequestItem['status']) || 'pending',
            permissions: caller.permissions,
            createdAtMs: tsToMs(d.createdAt),
            updatedAtMs: tsToMs(d.updatedAt),
          };
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, `admission_requests/${caller.uid}`);
      }
      return jsonResponse({ request: reqItem, user: caller });
    }

    if (pathname === '/api/admission/request' && method === 'POST') {
      const body = await parseRequestJson(init);
      const reason = String(body.reason || '').trim().slice(0, 300);
      if (!reason) return jsonResponse({ error: 'कृपया एडमिशन का कारण लिखें।' }, 400);

      const reqRef = doc(db, 'admission_requests', caller.uid);
      const existingSnap = await getDoc(reqRef);
      const payload = {
        uid: caller.uid,
        displayName: caller.displayName.slice(0, 80),
        username: caller.username.slice(0, 40),
        city: caller.city.slice(0, 80),
        reason,
        status: 'pending',
        createdAt: existingSnap.exists() ? existingSnap.data().createdAt : serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      try {
        await setDoc(reqRef, payload);
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `admission_requests/${caller.uid}`);
      }
      const now = Date.now();
      return jsonResponse({
        request: {
          uid: caller.uid,
          displayName: caller.displayName,
          username: caller.username,
          mobile: caller.mobile || '',
          city: caller.city,
          reason,
          status: 'pending',
          permissions: caller.permissions,
          createdAtMs: now,
          updatedAtMs: now,
        },
      });
    }

    if (pathname === '/api/auth/change-password' && method === 'POST') {
      const body = await parseRequestJson(init);
      const newPassword = String(body.newPassword || '');
      const current = auth.currentUser;
      const usesPasswordProvider = Boolean(
        current?.providerData.some((p) => p.providerId === 'password')
      );
      if (!current || !usesPasswordProvider) {
        return jsonResponse(
          { error: 'Google क्लाउड अकाउंट का पासवर्ड Google Account सेटिंग्स से ही बदला जाता है।' },
          400
        );
      }
      if (newPassword.length < 6) {
        return jsonResponse({ error: 'पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।' }, 400);
      }
      try {
        await updatePassword(current, newPassword);
      } catch (err) {
        return jsonResponse({ error: formatFirebaseAuthError(err).message }, 400);
      }
      return jsonResponse({ ok: true });
    }

    if (pathname === '/api/auth/account' && method === 'DELETE') {
      if (caller.role === 'admitter') {
        return jsonResponse({ error: 'एडमिटर अकाउंट को सीधे डिलीट नहीं किया जा सकता।' }, 400);
      }
      await deleteDoc(doc(db, 'users_private', caller.uid)).catch(() => {});
      await deleteDoc(doc(db, 'users_public', caller.uid));
      await signOutFirebaseCloud();
      return jsonResponse({ ok: true });
    }

    if (pathname === '/api/feed' && method === 'GET') {
      const access = evaluateUserAccess(caller, appSettings);
      let myNotifications: NotificationItem[] = [];
      try {
        const notifSnap = await getDocs(
          query(collection(db, 'notifications'), where('recipientId', '==', caller.uid), limit(60))
        );
        myNotifications = notifSnap.docs
          .map((d) => {
            const v = d.data();
            return {
              id: String(v.id || d.id),
              recipientId: String(v.recipientId || ''),
              actorId: String(v.actorId || ''),
              actorName: String(v.actorName || ''),
              actorAvatar: resolveAssetUrl(String(v.actorAvatar || '')),
              type: (v.type as NotificationItem['type']) || 'system',
              message: String(v.message || ''),
              targetPostId: String(v.targetPostId || ''),
              read: Boolean(v.read),
              createdAtMs: tsToMs(v.createdAt),
            };
          })
          .sort((a, b) => b.createdAtMs - a.createdAtMs);
      } catch {
        myNotifications = [];
      }

      if (!access.canViewGallery) {
        return jsonResponse({
          approved: false,
          maintenanceMode: access.status === 'maintenance',
          appSettings,
          user: caller,
          posts: [],
          stories: [],
          users: [],
          playlists: [],
          links: [],
          following: [],
          followers: [],
          friendRequests: [],
          notifications: myNotifications,
        });
      }

      const isAdmin = caller.role === 'admitter';
      const adminUids = isAdmin ? await getCloudUserRoleMap() : new Set<string>();
      if (isAdmin) adminUids.add(caller.uid);

      // Users (resilient query)
      const usersList: UserPublic[] = [];
      try {
        const usersQuery = isAdmin
          ? query(collection(db, 'users_public'), limit(250))
          : query(collection(db, 'users_public'), where('isBlocked', '==', false), limit(250));
        const usersSnap = await getDocs(usersQuery);
        usersSnap.docs.forEach((d) => {
          const uid = d.id;
          const r: 'admitter' | 'member' =
            uid === caller.uid ? caller.role : adminUids.has(uid) ? 'admitter' : 'member';
          usersList.push(mapDocToUserPublic(d.data(), r));
        });
      } catch (err) {
        console.warn('Cloud users fetch warning:', err);
      }
      if (!usersList.some((u) => u.uid === caller.uid)) {
        usersList.unshift(caller);
      }

      // Posts (paginate active posts up to 300 + always merge caller's own posts so posts never vanish)
      const postMap = new Map<string, Record<string, unknown>>();
      try {
        if (isAdmin) {
          let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
          for (let page = 0; page < 3; page++) {
            const q: Query<DocumentData> = cursor
              ? query(collection(db, 'posts'), startAfter(cursor), limit(150))
              : query(collection(db, 'posts'), limit(150));
            const snap: QuerySnapshot<DocumentData> = await getDocs(q);
            snap.forEach((d) => postMap.set(d.id, d.data()));
            if (snap.size < 150) break;
            cursor = snap.docs[snap.docs.length - 1];
          }
        } else {
          const ownPromise = getDocs(
            query(collection(db, 'posts'), where('authorId', '==', caller.uid), limit(150))
          );
          const activePromise = (async () => {
            let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
            for (let page = 0; page < 3; page++) {
              const q: Query<DocumentData> = cursor
                ? query(collection(db, 'posts'), where('status', '==', 'active'), startAfter(cursor), limit(100))
                : query(collection(db, 'posts'), where('status', '==', 'active'), limit(100));
              const snap: QuerySnapshot<DocumentData> = await getDocs(q);
              snap.forEach((d) => postMap.set(d.id, d.data()));
              if (snap.size < 100) break;
              cursor = snap.docs[snap.docs.length - 1];
            }
          })();
          const [ownSnap] = await Promise.all([ownPromise, activePromise]);
          ownSnap.forEach((d) => postMap.set(d.id, d.data()));
        }
      } catch (err) {
        console.warn('Cloud posts fetch warning:', err);
      }

      const rawPosts = Array.from(postMap.values())
        .filter(
          (p) =>
            p.status === 'active' ||
            (p.status === 'pending_approval' && (isAdmin || p.authorId === caller.uid))
        )
        .sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt));

      const likedSet = await fetchLikedPostIdsForUser(
        caller.uid,
        rawPosts.map((p) => String(p.id))
      );
      const posts = rawPosts.map((p) => mapDocToPost(p, likedSet.has(String(p.id))));

      // Stories (clock-skew tolerant: try current time, then +30m offset if device clock lags)
      const now = Date.now();
      let stories: StoryItem[] = [];
      try {
        let storiesSnap;
        if (isAdmin) {
          storiesSnap = await getDocs(query(collection(db, 'stories'), limit(80)));
        } else {
          try {
            storiesSnap = await getDocs(
              query(collection(db, 'stories'), where('expiresAt', '>', Timestamp.fromMillis(now)), limit(60))
            );
          } catch {
            storiesSnap = await getDocs(
              query(
                collection(db, 'stories'),
                where('expiresAt', '>', Timestamp.fromMillis(now + 30 * 60 * 1000)),
                limit(60)
              )
            );
          }
        }
        stories = storiesSnap.docs
          .map((d) => {
            const v = d.data();
            return {
              id: String(v.id || d.id),
              authorId: String(v.authorId || ''),
              authorName: String(v.authorName || ''),
              authorAvatar: resolveAssetUrl(String(v.authorAvatar || '')),
              mediaType: (v.mediaType === 'video' ? 'video' : 'photo') as 'photo' | 'video',
              mediaUrl: resolveAssetUrl(String(v.mediaUrl || '')),
              caption: String(v.caption || ''),
              createdAtMs: tsToMs(v.createdAt),
              expiresAtMs: tsToMs(v.expiresAt, now + 86400000),
            };
          })
          .filter((s) => s.expiresAtMs > now)
          .sort((a, b) => b.createdAtMs - a.createdAtMs);
      } catch {
        stories = [];
      }

      // Playlists
      let playlists: PlaylistItem[] = [];
      try {
        const playlistsSnap = await getDocs(
          query(collection(db, 'playlists'), where('category', '>=', ''), limit(60))
        );
        playlists = playlistsSnap.docs.map((d) => {
          const v = d.data();
          return {
            id: String(v.id || d.id),
            ownerId: String(v.ownerId || ''),
            ownerName: String(v.ownerName || ''),
            title: String(v.title || ''),
            category: String(v.category || 'छत्तीसगढ़ी संगीत'),
            description: String(v.description || ''),
            createdAtMs: tsToMs(v.createdAt),
          };
        });
      } catch {
        playlists = [];
      }

      // Links
      let links: LinkMemoryItem[] = [];
      try {
        const linkMap = new Map<string, Record<string, unknown>>();
        if (isAdmin) {
          const lSnap = await getDocs(query(collection(db, 'link_memories'), limit(120)));
          lSnap.forEach((d) => linkMap.set(d.id, d.data()));
        } else {
          const [activeLinks, ownLinks] = await Promise.all([
            getDocs(query(collection(db, 'link_memories'), where('status', '==', 'active'), limit(100))),
            getDocs(query(collection(db, 'link_memories'), where('ownerId', '==', caller.uid), limit(50))),
          ]);
          activeLinks.forEach((d) => linkMap.set(d.id, d.data()));
          ownLinks.forEach((d) => linkMap.set(d.id, d.data()));
        }
        links = Array.from(linkMap.values())
          .filter((l) => l.status === 'active' || isAdmin || l.ownerId === caller.uid)
          .map((v) => ({
            id: String(v.id || ''),
            ownerId: String(v.ownerId || ''),
            ownerName: String(v.ownerName || ''),
            ownerAvatar: resolveAssetUrl(String(v.ownerAvatar || '')),
            title: String(v.title || ''),
            url: String(v.url || ''),
            category: String(v.category || 'यादगार लिंक'),
            description: String(v.description || ''),
            status: (v.status === 'pending_approval' ? 'pending_approval' : 'active') as 'active' | 'pending_approval',
            createdAtMs: tsToMs(v.createdAt),
          }))
          .sort((a, b) => b.createdAtMs - a.createdAtMs);
      } catch {
        links = [];
      }

      // Follows & Friend Requests
      const mapFollow = (v: Record<string, unknown>): FollowItem => ({
        followerId: String(v.followerId || ''),
        targetId: String(v.targetId || ''),
        followerName: String(v.followerName || ''),
        followerAvatar: resolveAssetUrl(String(v.followerAvatar || '')),
        targetName: String(v.targetName || ''),
        targetAvatar: resolveAssetUrl(String(v.targetAvatar || '')),
        createdAtMs: tsToMs(v.createdAt),
      });

      let followingItems: FollowItem[] = [];
      let followerItems: FollowItem[] = [];
      let friendRequestItems: FriendRequestItem[] = [];
      try {
        const [followingSnap, followersSnap, frFromSnap, frToSnap] = await Promise.all([
          getDocs(query(collection(db, 'follows'), where('followerId', '==', caller.uid), limit(200))),
          getDocs(query(collection(db, 'follows'), where('targetId', '==', caller.uid), limit(200))),
          getDocs(query(collection(db, 'friend_requests'), where('fromUid', '==', caller.uid), limit(200))),
          getDocs(query(collection(db, 'friend_requests'), where('toUid', '==', caller.uid), limit(200))),
        ]);
        followingItems = followingSnap.docs.map((d) => mapFollow(d.data()));
        followerItems = followersSnap.docs.map((d) => mapFollow(d.data()));

        const frMap = new Map<string, FriendRequestItem>();
        [...frFromSnap.docs, ...frToSnap.docs].forEach((d) => {
          const v = d.data();
          frMap.set(d.id, {
            fromUid: String(v.fromUid || ''),
            toUid: String(v.toUid || ''),
            fromName: String(v.fromName || ''),
            fromAvatar: resolveAssetUrl(String(v.fromAvatar || '')),
            toName: String(v.toName || ''),
            toAvatar: resolveAssetUrl(String(v.toAvatar || '')),
            status: (v.status as FriendRequestItem['status']) || 'pending',
            createdAtMs: tsToMs(v.createdAt),
            updatedAtMs: tsToMs(v.updatedAt),
          });
        });
        friendRequestItems = Array.from(frMap.values());
      } catch {
        // Keep empty arrays if sub-query fails
      }

      return jsonResponse({
        approved: true,
        maintenanceMode: false,
        appSettings,
        user: caller,
        posts,
        stories,
        users: usersList,
        playlists,
        links,
        following: followingItems,
        followers: followerItems,
        friendRequests: friendRequestItems,
        notifications: myNotifications,
      });
    }

    if (pathname === '/api/profile' && method === 'PATCH') {
      const body = await parseRequestJson(init);
      const displayName = String(body.displayName ?? caller.displayName).trim().slice(0, 80);
      if (!displayName) return jsonResponse({ error: 'मान्य नाम दर्ज करें।' }, 400);

      let nextUsername = caller.username;
      if (typeof body.username === 'string' && body.username.trim()) {
        const requested = body.username.trim().replace(/^@+/, '').toLowerCase();
        if (requested !== caller.username.toLowerCase()) {
          try {
            nextUsername = await claimUsernameCloud(
              requested,
              caller.uid,
              auth.currentUser?.email || '',
              caller.username
            );
          } catch (err) {
            return jsonResponse(
              { error: formatFirebaseAuthError(err).message },
              400
            );
          }
        }
      }

      const nextBio = String(body.bio ?? caller.bio).trim().slice(0, 300);
      const nextCity = String(body.city ?? caller.city).trim().slice(0, 80);
      const nextArtist = typeof body.isArtist === 'boolean' ? body.isArtist : caller.isArtist;
      const nextSpecialty =
        typeof body.artistSpecialty === 'string'
          ? body.artistSpecialty.trim().slice(0, 80)
          : caller.artistSpecialty;
      const rawNextAvatar =
        typeof body.avatarUrl === 'string' && body.avatarUrl
          ? stripInternalMediaSignature(body.avatarUrl)
          : '';
      const nextAvatar =
        rawNextAvatar && rawNextAvatar.length <= 500
          ? rawNextAvatar
          : caller.avatarUrl;

      try {
        await updateDoc(doc(db, 'users_public', caller.uid), {
          displayName,
          username: nextUsername,
          bio: nextBio,
          city: nextCity,
          isArtist: nextArtist,
          artistSpecialty: nextSpecialty,
          avatarUrl: nextAvatar,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `users_public/${caller.uid}`);
      }

      return jsonResponse({
        user: {
          ...caller,
          displayName,
          username: nextUsername,
          bio: nextBio,
          city: nextCity,
          isArtist: nextArtist,
          artistSpecialty: nextSpecialty,
          avatarUrl: resolveAssetUrl(nextAvatar),
          updatedAtMs: Date.now(),
        },
      });
    }

    if (pathname === '/api/posts' && method === 'POST') {
      const access = evaluateUserAccess(caller, appSettings);
      if (!access.canAccessApp || !access.canPostFeed) {
        return jsonResponse({ error: access.reason || 'पोस्ट करने की अनुमति नहीं है।' }, 403);
      }
      const body = await parseRequestJson(init);
      const mediaType = (String(body.mediaType || 'photo') as PostItem['mediaType']);
      if (caller.role !== 'admitter') {
        if (mediaType === 'photo' && !access.canUploadPhotos) {
          return jsonResponse({ error: 'एडमिटर ने आपकी फ़ोटो अपलोड अनुमति बंद रखी है।' }, 403);
        }
        if ((mediaType === 'video' || mediaType === 'audio') && !access.canUploadVideoAudio) {
          return jsonResponse({ error: 'एडमिटर ने आपकी वीडियो/ऑडियो अपलोड अनुमति बंद रखी है।' }, 403);
        }
      }

      const rawMediaUrl = stripInternalMediaSignature(String(body.mediaUrl || ''));
      const rawCoverUrl = stripInternalMediaSignature(String(body.coverUrl || ''));
      if (rawMediaUrl.length > 1000 || rawCoverUrl.length > 1000) {
        return jsonResponse({ error: 'मीडिया लिंक 1000 अक्षरों से अधिक नहीं हो सकता।' }, 400);
      }

      const caption = String(body.caption || '').trim().slice(0, 1500);
      const mediaUrl = rawMediaUrl;
      const coverUrl = rawCoverUrl;
      const cgCat = String(body.chhattisgarhCategory || 'सामान्य').slice(0, 80);
      const hashtags = Array.from(new Set(caption.match(/#[\p{L}\p{N}_]+/gu) || []))
        .map((t) => t.slice(0, 60))
        .slice(0, 10);

      if (mediaType !== 'text') {
        if (!mediaUrl) {
          return jsonResponse({ error: 'कृपया फ़ाइल अपलोड करें या मान्य मीडिया लिंक दर्ज करें।' }, 400);
        }
        if (mediaUrl.startsWith('data:')) {
          return jsonResponse(
            {
              error:
                'क्लाउड मोड में बहुत बड़ी लोकल फ़ाइल सीधे डेटाबेस में नहीं जा सकती। कृपया "मीडिया लिंक (URL) से जोड़ें" उपयोग करें।',
            },
            400
          );
        }
        const mediaCheck = validateMediaUrlForType(mediaType, mediaUrl);
        if (!mediaCheck.ok) {
          return jsonResponse({ error: mediaCheck.error }, 400);
        }
      }
      if (coverUrl) {
        const coverCheck = validateMediaUrlForType('photo', coverUrl);
        if (!coverCheck.ok) {
          return jsonResponse({ error: 'कवर फोटो के लिए केवल मान्य इमेज लिंक चुनें।' }, 400);
        }
      }

      const postId = makeDescendingPostId();
      const status: PostItem['status'] =
        caller.role === 'admitter' || !appSettings.requirePostApproval ? 'active' : 'pending_approval';
      const now = Date.now();
      const safeAuthorName = (caller.displayName || 'संगवारी').slice(0, 80);
      const safeAuthorUsername = (caller.username || 'sangwari').slice(0, 40);
      const postPayload = {
        id: postId,
        authorId: caller.uid,
        authorName: safeAuthorName,
        authorUsername: safeAuthorUsername,
        authorAvatar: caller.avatarUrl.slice(0, 500),
        mediaType,
        mediaUrl,
        coverUrl,
        caption,
        album: mediaType === 'photo' || mediaType === 'video' ? String(body.album || 'खास यादें').slice(0, 80) : '',
        playlist: mediaType === 'audio' ? String(body.playlist || 'सुआ अउ ददरिया').slice(0, 80) : '',
        chhattisgarhCategory: cgCat,
        hashtags,
        isCloudGallery: Boolean(body.isCloudGallery),
        isFullSize: true,
        fileSizeBytes: coerceNonNegativeInt(body.fileSizeBytes),
        likesCount: 0,
        commentsCount: 0,
        sharesCount: 0,
        isFeatured: cgCat !== 'सामान्य' || caller.role === 'admitter',
        status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      try {
        await setDoc(doc(db, 'posts', postId), postPayload);
        await updateDoc(doc(db, 'users_public', caller.uid), {
          postsCount: increment(1),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `posts/${postId}`);
      }

      return jsonResponse({
        post: {
          ...postPayload,
          mediaUrl: resolveAssetUrl(mediaUrl),
          coverUrl: resolveAssetUrl(coverUrl),
          authorAvatar: resolveAssetUrl(caller.avatarUrl),
          likedByMe: false,
          createdAtMs: now,
          updatedAtMs: now,
        },
      });
    }

    const postMatch = pathname.match(/^\/api\/posts\/([^/]+)(?:\/(like|comments|share|qr)(?:\/([^/]+))?)?$/);
    if (postMatch) {
      const postId = decodeURIComponent(postMatch[1]);
      const subRoute = postMatch[2];
      const subId = postMatch[3] ? decodeURIComponent(postMatch[3]) : undefined;
      const postRef = doc(db, 'posts', postId);
      const postSnap = await getDoc(postRef);
      if (!postSnap.exists()) return jsonResponse({ error: 'पोस्ट नहीं मिली।' }, 404);
      const postData = postSnap.data();

      if (!subRoute && method === 'PATCH') {
        const isOwner = String(postData.authorId || '') === caller.uid;
        if (caller.role !== 'admitter' && !isOwner) {
          return jsonResponse({ error: 'केवल एडमिटर या पोस्ट स्वामी ही इसे बदल सकते हैं।' }, 403);
        }
        const body = await parseRequestJson(init);
        const updates: Record<string, unknown> = {
          updatedAt: serverTimestamp(),
        };

        if (typeof body.status === 'string') {
          const nextStatus = body.status === 'active' ? 'active' : body.status === 'removed' ? 'removed' : '';
          if (!nextStatus) {
            return jsonResponse({ error: 'अमान्य स्थिति मान।' }, 400);
          }
          if (caller.role !== 'admitter' && postData.status === 'pending_approval') {
            return jsonResponse({ error: 'स्वीकृति प्रतीक्षारत पोस्ट को स्वयं सक्रिय नहीं किया जा सकता।' }, 403);
          }
          updates.status = nextStatus;
        } else {
          if (typeof body.caption === 'string') {
            updates.caption = body.caption.trim().slice(0, 1500);
            const extractedTags = Array.from(
              new Set(
                ((updates.caption as string).match(/#[\p{L}\p{N}_]+/gu) || []).map((t) =>
                  t.slice(0, 60)
                )
              )
            ).slice(0, 12);
            updates.hashtags = extractedTags;
          }
          if (typeof body.album === 'string') {
            updates.album = body.album.trim().slice(0, 80) || 'सामान्य';
          }
          if (typeof body.playlist === 'string') {
            updates.playlist = body.playlist.trim().slice(0, 80);
          }
          if (typeof body.chhattisgarhCategory === 'string') {
            updates.chhattisgarhCategory = body.chhattisgarhCategory.trim().slice(0, 60) || 'सामान्य';
          }
        }

        try {
          await updateDoc(postRef, updates);
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, `posts/${postId}`);
        }
        const refreshed = await getDoc(postRef);
        const merged = (refreshed.data() || { ...postData, ...updates }) as Record<string, unknown>;
        const nowMs = Date.now();
        return jsonResponse({
          ok: true,
          post: {
            ...merged,
            id: refreshed.id,
            mediaUrl: resolveAssetUrl(String(merged.mediaUrl || '')),
            coverUrl: resolveAssetUrl(String(merged.coverUrl || '')),
            authorAvatar: resolveAssetUrl(String(merged.authorAvatar || '')),
            likedByMe: Boolean(body.likedByMe),
            createdAtMs:
              typeof (merged.createdAt as { toMillis?: () => number } | undefined)?.toMillis === 'function'
                ? (merged.createdAt as { toMillis: () => number }).toMillis()
                : Number(merged.createdAtMs || nowMs),
            updatedAtMs: nowMs,
          },
        });
      }

      if (!subRoute && method === 'DELETE') {
        const isOwner = String(postData.authorId || '') === caller.uid;
        if (caller.role !== 'admitter' && !isOwner) {
          return jsonResponse({ error: 'केवल एडमिटर या पोस्ट स्वामी (Owner) ही इसे डिलीट कर सकते हैं।' }, 403);
        }
        try {
          await deleteDoc(postRef);
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, `posts/${postId}`);
        }
        await deleteCloudMediaByUrl(String(postData.mediaUrl || ''));
        await deleteCloudMediaByUrl(String(postData.coverUrl || ''));
        return jsonResponse({ ok: true });
      }

      if (subRoute === 'like' && method === 'POST') {
        const likeRef = doc(db, 'posts', postId, 'likes', caller.uid);
        const likeSnap = await getDoc(likeRef);
        const currentLikes = coerceNonNegativeInt(postData.likesCount);
        if (likeSnap.exists()) {
          await deleteDoc(likeRef);
          const nextLikes = Math.max(0, currentLikes - 1);
          if (currentLikes > 0) {
            await updateDoc(postRef, {
              likesCount: nextLikes,
              updatedAt: serverTimestamp(),
            });
          }
          return jsonResponse({ liked: false, likesCount: nextLikes });
        } else {
          await setDoc(likeRef, {
            uid: caller.uid,
            createdAt: serverTimestamp(),
          });
          const nextLikes = currentLikes + 1;
          await updateDoc(postRef, {
            likesCount: nextLikes,
            updatedAt: serverTimestamp(),
          });
          await createCloudNotification(
            String(postData.authorId),
            caller,
            'like',
            `${caller.displayName} ने आपकी पोस्ट पसंद की।`,
            postId
          );
          return jsonResponse({ liked: true, likesCount: nextLikes });
        }
      }

      if (subRoute === 'comments' && method === 'GET') {
        const cmtsSnap = await getDocs(query(collection(db, 'posts', postId, 'comments'), limit(100)));
        const comments: PostComment[] = cmtsSnap.docs
          .map((d) => {
            const v = d.data();
            return {
              id: String(v.id || d.id),
              postId,
              authorId: String(v.authorId || ''),
              authorName: String(v.authorName || ''),
              authorAvatar: resolveAssetUrl(String(v.authorAvatar || '')),
              text: String(v.text || ''),
              createdAtMs: tsToMs(v.createdAt),
            };
          })
          .sort((a, b) => b.createdAtMs - a.createdAtMs);
        return jsonResponse({ comments });
      }

      if (subRoute === 'comments' && method === 'POST') {
        const body = await parseRequestJson(init);
        const text = String(body.text || '').trim().slice(0, 500);
        if (!text) return jsonResponse({ error: 'कमेंट खाली नहीं हो सकता।' }, 400);
        const commentId = makeId('cmt');
        await setDoc(doc(db, 'posts', postId, 'comments', commentId), {
          id: commentId,
          postId,
          authorId: caller.uid,
          authorName: caller.displayName.slice(0, 80),
          authorAvatar: caller.avatarUrl.slice(0, 500),
          text,
          createdAt: serverTimestamp(),
        });
        const nextCount = coerceNonNegativeInt(postData.commentsCount) + 1;
        await updateDoc(postRef, {
          commentsCount: nextCount,
          updatedAt: serverTimestamp(),
        });
        await createCloudNotification(
          String(postData.authorId),
          caller,
          'comment',
          `${caller.displayName} ने कमेंट किया: "${text.slice(0, 60)}"`,
          postId
        );
        return jsonResponse({
          comment: {
            id: commentId,
            postId,
            authorId: caller.uid,
            authorName: caller.displayName,
            authorAvatar: caller.avatarUrl,
            text,
            createdAtMs: Date.now(),
          },
          commentsCount: nextCount,
        });
      }

      if (subRoute === 'comments' && subId && method === 'DELETE') {
        const commentRef = doc(db, 'posts', postId, 'comments', subId);
        const commentSnap = await getDoc(commentRef);
        if (!commentSnap.exists()) {
          return jsonResponse({ error: 'कमेंट नहीं मिला।' }, 404);
        }
        const commentAuthorId = String(commentSnap.data()?.authorId || '');
        if (
          caller.role !== 'admitter' &&
          commentAuthorId !== caller.uid &&
          String(postData.authorId || '') !== caller.uid
        ) {
          return jsonResponse({ error: 'कमेंट हटाने की अनुमति नहीं है।' }, 403);
        }
        await deleteDoc(commentRef);
        const currentComments = coerceNonNegativeInt(postData.commentsCount);
        const nextCount = Math.max(0, currentComments - 1);
        if (currentComments > 0) {
          await updateDoc(postRef, {
            commentsCount: nextCount,
            updatedAt: serverTimestamp(),
          });
        }
        return jsonResponse({ ok: true, commentsCount: nextCount });
      }

      if (subRoute === 'share' && method === 'POST') {
        const nextShares = Number(postData.sharesCount || 0) + 1;
        await updateDoc(postRef, {
          sharesCount: nextShares,
          updatedAt: serverTimestamp(),
        });
        return jsonResponse({ sharesCount: nextShares });
      }

      if (subRoute === 'qr' && method === 'GET') {
        const shareUrl = `${window.location.origin}${window.location.pathname}?photo=${encodeURIComponent(postId)}&qrSig=cloud`;
        const qrDataUrl = await QRCode.toDataURL(shareUrl, { width: 320, margin: 2 });
        return jsonResponse({ shareUrl, qrDataUrl, post: mapDocToPost(postData, false) });
      }
    }

    if (pathname === '/api/stories' && method === 'POST') {
      const body = await parseRequestJson(init);
      const rawMediaUrl = stripInternalMediaSignature(String(body.mediaUrl || ''));
      if (rawMediaUrl.length > 1000) {
        return jsonResponse({ error: 'स्टोरी मीडिया लिंक 1000 अक्षरों से अधिक नहीं हो सकता।' }, 400);
      }
      if (!rawMediaUrl || rawMediaUrl.startsWith('data:')) {
        return jsonResponse({ error: 'स्टोरी के लिए मान्य मीडिया लिंक या क्लाउड फ़ाइल चुनें।' }, 400);
      }
      const storyMediaType = (body.mediaType === 'video' ? 'video' : 'photo') as 'photo' | 'video';
      const storyCheck = validateMediaUrlForType(storyMediaType, rawMediaUrl);
      if (!storyCheck.ok) {
        return jsonResponse({ error: storyCheck.error }, 400);
      }
      const storyId = makeId('st');
      const now = Date.now();
      const expiresAtMs = now + 24 * 60 * 60 * 1000;
      const storyPayload = {
        id: storyId,
        authorId: caller.uid,
        authorName: (caller.displayName || 'संगवारी').slice(0, 80),
        authorAvatar: caller.avatarUrl.slice(0, 500),
        mediaType: storyMediaType,
        mediaUrl: rawMediaUrl,
        caption: String(body.caption || '').slice(0, 250),
        createdAt: serverTimestamp(),
        expiresAt: Timestamp.fromMillis(expiresAtMs),
      };
      try {
        await setDoc(doc(db, 'stories', storyId), storyPayload);
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `stories/${storyId}`);
      }
      return jsonResponse({
        story: {
          ...storyPayload,
          mediaUrl: resolveAssetUrl(rawMediaUrl),
          authorAvatar: resolveAssetUrl(caller.avatarUrl),
          createdAtMs: now,
          expiresAtMs,
        },
      });
    }

    const storyMatch = pathname.match(/^\/api\/stories\/([^/]+)(?:\/(view|react))?$/);
    if (storyMatch) {
      const storyId = decodeURIComponent(storyMatch[1]);
      const action = storyMatch[2];
      const storyRef = doc(db, 'stories', storyId);
      const storySnap = await getDoc(storyRef);
      if (!storySnap.exists()) return jsonResponse({ error: 'स्टोरी नहीं मिली।' }, 404);
      const storyData = storySnap.data();

      if (!action && method === 'DELETE') {
        if (caller.role !== 'admitter' && storyData.authorId !== caller.uid) {
          return jsonResponse({ error: 'यह स्टोरी हटाने का अधिकार नहीं है।' }, 403);
        }
        await deleteDoc(storyRef);
        return jsonResponse({ ok: true });
      }

      if (action === 'view') {
        const viewRef = doc(db, 'stories', storyId, 'views', caller.uid);
        const existingView = await getDoc(viewRef).catch(() => null);
        if (!existingView || !existingView.exists()) {
          await setDoc(viewRef, {
            uid: caller.uid,
            viewerName: caller.displayName.slice(0, 80),
            viewerAvatar: caller.avatarUrl.slice(0, 500),
            viewedAt: serverTimestamp(),
          });
        }
        const canSeeStats = caller.role === 'admitter' || storyData.authorId === caller.uid;
        if (!canSeeStats) {
          return jsonResponse({ views: [], reactions: [] });
        }
        const [viewsSnap, reactSnap] = await Promise.all([
          getDocs(query(collection(db, 'stories', storyId, 'views'), limit(50))),
          getDocs(query(collection(db, 'stories', storyId, 'reactions'), limit(50))),
        ]);
        return jsonResponse({
          views: viewsSnap.docs.map((d) => ({
            uid: String(d.data().uid),
            viewerName: String(d.data().viewerName),
            viewerAvatar: resolveAssetUrl(String(d.data().viewerAvatar || '')),
            viewedAtMs: tsToMs(d.data().viewedAt),
          })),
          reactions: reactSnap.docs.map((d) => ({
            uid: String(d.data().uid),
            reactorName: String(d.data().reactorName),
            reactorAvatar: resolveAssetUrl(String(d.data().reactorAvatar || '')),
            emoji: String(d.data().emoji || '❤️'),
            createdAtMs: tsToMs(d.data().createdAt),
          })),
        });
      }

      if (action === 'react') {
        const body = await parseRequestJson(init);
        const emoji = String(body.emoji || '❤️').slice(0, 16);
        await setDoc(doc(db, 'stories', storyId, 'reactions', caller.uid), {
          uid: caller.uid,
          reactorName: caller.displayName.slice(0, 80),
          reactorAvatar: caller.avatarUrl.slice(0, 500),
          emoji,
          createdAt: serverTimestamp(),
        });
        await createCloudNotification(
          String(storyData.authorId),
          caller,
          'story_reaction',
          `${caller.displayName} ने आपकी स्टोरी पर ${emoji} प्रतिक्रिया दी।`
        );
        return jsonResponse({ ok: true });
      }
    }

    if (pathname === '/api/playlists' && method === 'POST') {
      const body = await parseRequestJson(init);
      const title = String(body.title || '').trim().slice(0, 80);
      if (!title) return jsonResponse({ error: 'प्लेलिस्ट का नाम आवश्यक है।' }, 400);
      const playlistId = makeId('pl');
      await setDoc(doc(db, 'playlists', playlistId), {
        id: playlistId,
        ownerId: caller.uid,
        ownerName: caller.displayName.slice(0, 80),
        title,
        category: 'छत्तीसगढ़ी संगीत',
        description: String(body.description || '').trim().slice(0, 300),
        createdAt: serverTimestamp(),
      });
      return jsonResponse({
        playlist: {
          id: playlistId,
          ownerId: caller.uid,
          ownerName: caller.displayName,
          title,
          category: 'छत्तीसगढ़ी संगीत',
          description: String(body.description || '').trim().slice(0, 300),
          createdAtMs: Date.now(),
        },
      });
    }

    if (pathname === '/api/links' && method === 'POST') {
      const body = await parseRequestJson(init);
      const title = String(body.title || '').trim().slice(0, 120);
      const url = String(body.url || '').trim().slice(0, 1000);
      let isSafeHttpUrl = false;
      try {
        const parsed = new URL(url);
        isSafeHttpUrl = parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        isSafeHttpUrl = false;
      }
      if (!title || !isSafeHttpUrl) {
        return jsonResponse({ error: 'कृपया मान्य शीर्षक और http/https लिंक दर्ज करें।' }, 400);
      }
      const linkId = makeId('lnk');
      const status: LinkMemoryItem['status'] = caller.role === 'admitter' ? 'active' : 'pending_approval';
      await setDoc(doc(db, 'link_memories', linkId), {
        id: linkId,
        ownerId: caller.uid,
        ownerName: caller.displayName.slice(0, 80),
        ownerAvatar: caller.avatarUrl.slice(0, 500),
        title,
        url,
        category: String(body.category || 'यादगार लिंक').trim().slice(0, 60),
        description: String(body.description || '').trim().slice(0, 400),
        status,
        createdAt: serverTimestamp(),
      });
      return jsonResponse({
        link: {
          id: linkId,
          ownerId: caller.uid,
          ownerName: caller.displayName,
          ownerAvatar: caller.avatarUrl,
          title,
          url,
          category: String(body.category || 'यादगार लिंक').trim().slice(0, 60),
          description: String(body.description || '').trim().slice(0, 400),
          status,
          createdAtMs: Date.now(),
        },
      });
    }

    const linkDelMatch = pathname.match(/^\/api\/links\/([^/]+)$/);
    if (linkDelMatch && method === 'DELETE') {
      const linkId = decodeURIComponent(linkDelMatch[1]);
      const linkRef = doc(db, 'link_memories', linkId);
      const linkSnap = await getDoc(linkRef);
      if (!linkSnap.exists()) return jsonResponse({ error: 'लिंक नहीं मिला।' }, 404);
      if (caller.role !== 'admitter' && linkSnap.data().ownerId !== caller.uid) {
        return jsonResponse({ error: 'यह लिंक हटाने का अधिकार नहीं है।' }, 403);
      }
      await deleteDoc(linkRef);
      return jsonResponse({ ok: true });
    }

    if (pathname === '/api/private-media' && method === 'GET') {
      const [mySnap, sharedSnap] = await Promise.all([
        getDocs(query(collection(db, 'private_media'), where('ownerId', '==', caller.uid), limit(80))),
        getDocs(
          query(
            collection(db, 'private_media'),
            where('allowedViewerUids', 'array-contains', caller.uid),
            limit(80)
          )
        ),
      ]);
      const mapPriv = (v: Record<string, unknown>): PrivateMediaItem => ({
        id: String(v.id || ''),
        ownerId: String(v.ownerId || ''),
        ownerName: String(v.ownerName || ''),
        mediaType: (v.mediaType === 'video' ? 'video' : 'photo') as 'photo' | 'video',
        mediaUrl: resolveAssetUrl(String(v.mediaUrl || '')),
        title: String(v.title || ''),
        caption: String(v.caption || ''),
        allowedViewerUids: Array.isArray(v.allowedViewerUids)
          ? v.allowedViewerUids.map((x) => String(x))
          : [],
        createdAtMs: tsToMs(v.createdAt),
        updatedAtMs: tsToMs(v.updatedAt),
      });
      return jsonResponse({
        myItems: mySnap.docs.map((d) => mapPriv(d.data())),
        sharedItems: sharedSnap.docs
          .map((d) => mapPriv(d.data()))
          .filter((item) => item.ownerId !== caller.uid),
      });
    }

    const privPermMatch = pathname.match(/^\/api\/private-media\/([^/]+)\/permissions$/);
    if (privPermMatch && method === 'PATCH') {
      const mediaId = decodeURIComponent(privPermMatch[1]);
      const itemRef = doc(db, 'private_media', mediaId);
      const snap = await getDoc(itemRef);
      if (!snap.exists()) return jsonResponse({ error: 'नहीं मिला।' }, 404);
      if (snap.data().ownerId !== caller.uid && caller.role !== 'admitter') {
        return jsonResponse({ error: 'केवल स्वामी या एडमिटर अनुमति बदल सकते हैं।' }, 403);
      }
      const body = await parseRequestJson(init);
      const allowedViewerUids = Array.isArray(body.allowedViewerUids)
        ? body.allowedViewerUids.filter((x): x is string => typeof x === 'string').slice(0, 25)
        : [];
      await updateDoc(itemRef, {
        allowedViewerUids,
        updatedAt: serverTimestamp(),
      });
      const cloudRef = parseVirtualMediaRef(String(snap.data().mediaUrl || ''));
      if (cloudRef?.scheme === 'hs-cloud') {
        await updateDoc(doc(db, 'cloud_media', cloudRef.mediaId), {
          allowedViewerUids,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
      return jsonResponse({ ok: true });
    }

    const privDelMatch = pathname.match(/^\/api\/private-media\/([^/]+)$/);
    if (privDelMatch && method === 'DELETE') {
      const mediaId = decodeURIComponent(privDelMatch[1]);
      const itemRef = doc(db, 'private_media', mediaId);
      const snap = await getDoc(itemRef);
      if (!snap.exists()) return jsonResponse({ error: 'नहीं मिला।' }, 404);
      if (snap.data().ownerId !== caller.uid && caller.role !== 'admitter') {
        return jsonResponse({ error: 'हटाने का अधिकार नहीं है।' }, 403);
      }
      const rawUrl = String(snap.data().mediaUrl || '');
      await deleteDoc(itemRef);
      await deleteCloudMediaByUrl(rawUrl);
      return jsonResponse({ ok: true });
    }

    const followMatch = pathname.match(/^\/api\/social\/follow\/([^/]+)$/);
    if (followMatch && method === 'POST') {
      const targetUid = decodeURIComponent(followMatch[1]);
      if (targetUid === caller.uid) return jsonResponse({ error: 'अमान्य अनुरोध।' }, 400);
      const callerRef = doc(db, 'users_public', caller.uid);
      const targetRef = doc(db, 'users_public', targetUid);
      const followId = `${caller.uid}__${targetUid}`;
      const followRef = doc(db, 'follows', followId);

      const [callerSnap, targetSnap, followSnap] = await Promise.all([
        getDoc(callerRef),
        getDoc(targetRef),
        getDoc(followRef),
      ]);
      if (!targetSnap.exists()) return jsonResponse({ error: 'यूजर नहीं मिला।' }, 404);

      const callerData = callerSnap.exists() ? callerSnap.data() : {};
      const targetData = targetSnap.data();
      const currentFollowing = coerceNonNegativeInt(callerData.followingCount ?? caller.followingCount);
      const currentTargetFollowers = coerceNonNegativeInt(targetData.followersCount);

      const batch = writeBatch(db);
      if (followSnap.exists()) {
        batch.delete(followRef);
        if (currentFollowing > 0) {
          batch.update(callerRef, {
            followingCount: currentFollowing - 1,
            updatedAt: serverTimestamp(),
          });
        }
        if (currentTargetFollowers > 0) {
          batch.update(targetRef, {
            followersCount: currentTargetFollowers - 1,
            updatedAt: serverTimestamp(),
          });
        }
        try {
          await batch.commit();
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, `follows/${followId}`);
        }
        return jsonResponse({ following: false });
      } else {
        batch.set(followRef, {
          followerId: caller.uid,
          targetId: targetUid,
          followerName: (String(callerData.displayName || caller.displayName || '') || 'संगवारी').slice(0, 80),
          followerAvatar: String(callerData.avatarUrl || caller.avatarUrl || '').slice(0, 500),
          targetName: (String(targetData.displayName || '') || 'संगवारी').slice(0, 80),
          targetAvatar: String(targetData.avatarUrl || '').slice(0, 500),
          createdAt: serverTimestamp(),
        });
        batch.update(callerRef, {
          followingCount: currentFollowing + 1,
          updatedAt: serverTimestamp(),
        });
        batch.update(targetRef, {
          followersCount: currentTargetFollowers + 1,
          updatedAt: serverTimestamp(),
        });
        try {
          await batch.commit();
        } catch (error) {
          handleFirestoreError(error, OperationType.CREATE, `follows/${followId}`);
        }
        await createCloudNotification(
          targetUid,
          caller,
          'follow',
          `${caller.displayName} ने आपको फॉलो किया।`
        );
        return jsonResponse({ following: true });
      }
    }

    const frMatch = pathname.match(/^\/api\/social\/friend-request\/([^/]+)(?:\/(respond))?$/);
    if (frMatch && method === 'POST') {
      const otherUid = decodeURIComponent(frMatch[1]);
      const respond = frMatch[2];
      if (respond) {
        const body = await parseRequestJson(init);
        const reqId = `${otherUid}__${caller.uid}`;
        const reqRef = doc(db, 'friend_requests', reqId);
        const snap = await getDoc(reqRef);
        if (snap.exists()) {
          const accepted = body.status === 'accepted' || Boolean(body.accept);
          await updateDoc(reqRef, {
            status: accepted ? 'accepted' : 'rejected',
            updatedAt: serverTimestamp(),
          });
          if (accepted) {
            await createCloudNotification(
              otherUid,
              caller,
              'friend_accept',
              `${caller.displayName} ने आपका संगवारी अनुरोध स्वीकार किया।`
            );
          }
        }
        return jsonResponse({ ok: true });
      }

      if (otherUid === caller.uid) return jsonResponse({ error: 'अमान्य अनुरोध।' }, 400);
      const targetSnap = await getDoc(doc(db, 'users_public', otherUid));
      if (!targetSnap.exists()) return jsonResponse({ error: 'यूजर नहीं मिला।' }, 404);
      const targetData = targetSnap.data();
      const reqId = `${caller.uid}__${otherUid}`;
      const reqRef = doc(db, 'friend_requests', reqId);
      const existingReq = await getDoc(reqRef);
      if (existingReq.exists()) {
        const existingStatus = String(existingReq.data().status || 'pending');
        if (existingStatus === 'pending' || existingStatus === 'accepted') {
          return jsonResponse({ ok: true, status: existingStatus });
        }
        await deleteDoc(reqRef);
      }
      await setDoc(reqRef, {
        fromUid: caller.uid,
        toUid: otherUid,
        fromName: (caller.displayName || 'संगवारी').slice(0, 80),
        fromAvatar: caller.avatarUrl.slice(0, 500),
        toName: (String(targetData.displayName || '') || 'संगवारी').slice(0, 80),
        toAvatar: String(targetData.avatarUrl || '').slice(0, 500),
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await createCloudNotification(
        otherUid,
        caller,
        'friend_request',
        `${caller.displayName} ने संगवारी बनने का अनुरोध भेजा है।`
      );
      return jsonResponse({ ok: true });
    }

    if (pathname === '/api/notifications/read-all' && method === 'POST') {
      const notifSnap = await getDocs(
        query(collection(db, 'notifications'), where('recipientId', '==', caller.uid), limit(50))
      );
      await Promise.all(
        notifSnap.docs
          .filter((d) => !d.data().read)
          .map((d) => updateDoc(d.ref, { read: true }))
      );
      return jsonResponse({ ok: true });
    }

    if (pathname === '/api/reports' && method === 'POST') {
      const body = await parseRequestJson(init);
      const targetId = String(body.targetId || '').trim().slice(0, 128);
      const reason = String(body.reason || '').trim().slice(0, 300);
      if (!targetId || !/^[a-zA-Z0-9_-]+$/.test(targetId) || !reason) {
        return jsonResponse({ error: 'कृपया मान्य रिपोर्ट कारण दर्ज करें।' }, 400);
      }
      const reportId = makeId('rep');
      await setDoc(doc(db, 'reports', reportId), {
        id: reportId,
        reporterId: caller.uid,
        reporterName: caller.displayName.slice(0, 80),
        targetType: body.targetType === 'user' ? 'user' : 'post',
        targetId,
        reason,
        status: 'open',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return jsonResponse({ ok: true });
    }

    // ===== ADMITTER ENDPOINTS =====
    if (pathname.startsWith('/api/admitter/')) {
      if (caller.role !== 'admitter') {
        return jsonResponse({ error: 'यह अधिकार केवल एडमिटर के पास है।' }, 403);
      }

      if (pathname === '/api/admitter/dashboard' && method === 'GET') {
        const [adminUids, usersSnap, reqsSnap, postsSnap, linksSnap, reportsSnap] = await Promise.all([
          getCloudUserRoleMap(),
          getDocs(query(collection(db, 'users_public'), limit(200))),
          getDocs(query(collection(db, 'admission_requests'), limit(200))),
          getDocs(query(collection(db, 'posts'), limit(200))),
          getDocs(query(collection(db, 'link_memories'), limit(150))),
          getDocs(query(collection(db, 'reports'), limit(150))),
        ]);
        adminUids.add(caller.uid);

        const usersList = usersSnap.docs.map((d) =>
          mapDocToUserPublic(d.data(), adminUids.has(d.id) ? 'admitter' : 'member')
        );
        const userMap = new Map(usersList.map((u) => [u.uid, u]));

        const admissionRequests: AdmissionRequestItem[] = reqsSnap.docs
          .map((d) => {
            const v = d.data();
            const uid = String(v.uid || d.id);
            const u = userMap.get(uid);
            return {
              uid,
              displayName: String(v.displayName || u?.displayName || 'नया सदस्य'),
              username: String(v.username || u?.username || uid.slice(0, 12)),
              mobile: u?.mobile || '',
              city: String(v.city || u?.city || 'छत्तीसगढ़'),
              reason: String(v.reason || 'सदस्य एडमिशन अनुरोध।'),
              status: (v.status as AdmissionRequestItem['status']) || 'pending',
              permissions: u?.permissions || { ...DEFAULT_USER_PERMISSIONS },
              createdAtMs: tsToMs(v.createdAt),
              updatedAtMs: tsToMs(v.updatedAt),
            };
          })
          .sort((a, b) => b.updatedAtMs - a.updatedAtMs);

        const allPosts = postsSnap.docs
          .map((d) => mapDocToPost(d.data(), false))
          .sort((a, b) => b.createdAtMs - a.createdAtMs);

        const pendingLinks: LinkMemoryItem[] = linksSnap.docs
          .map((d) => {
            const v = d.data();
            return {
              id: String(v.id || d.id),
              ownerId: String(v.ownerId || ''),
              ownerName: String(v.ownerName || ''),
              ownerAvatar: resolveAssetUrl(String(v.ownerAvatar || '')),
              title: String(v.title || ''),
              url: String(v.url || ''),
              category: String(v.category || ''),
              description: String(v.description || ''),
              status: (v.status === 'pending_approval' ? 'pending_approval' : 'active') as 'active' | 'pending_approval',
              createdAtMs: tsToMs(v.createdAt),
            };
          })
          .filter((l) => l.status === 'pending_approval');

        const reports: ReportItem[] = reportsSnap.docs.map((d) => {
          const v = d.data();
          return {
            id: String(v.id || d.id),
            reporterId: String(v.reporterId || ''),
            reporterName: String(v.reporterName || ''),
            targetType: v.targetType === 'user' ? 'user' : 'post',
            targetId: String(v.targetId || ''),
            reason: String(v.reason || ''),
            status: (v.status as ReportItem['status']) || 'open',
            createdAtMs: tsToMs(v.createdAt),
            updatedAtMs: tsToMs(v.updatedAt),
          };
        });

        return jsonResponse({
          admitter: caller,
          appSettings,
          securityLogs: loadLocalSecurityLogs(),
          admissionRequests,
          users: usersList,
          pendingPosts: allPosts.filter((p) => p.status === 'pending_approval'),
          posts: allPosts,
          pendingLinks,
          reports,
        });
      }

      if (pathname === '/api/admitter/settings' && method === 'PATCH') {
        const body = await parseRequestJson(init);
        const nextSettings = sanitizeAppSettingsPatch({ ...body, updatedBy: caller.displayName }, appSettings);
        try {
          await setDoc(
            doc(db, 'app_settings', SETTINGS_DOC_ID),
            buildFirestoreAppSettingsPayload(nextSettings, caller.displayName)
          );
        } catch (error) {
          handleFirestoreError(error, OperationType.WRITE, `app_settings/${SETTINGS_DOC_ID}`);
        }
        recordLocalSecurityLog(caller, 'settings_update', 'ऐप सेटिंग्स व बैकग्राउंड', `बैकग्राउंड: ${nextSettings.backgroundPreset}`);
        return jsonResponse({ appSettings: nextSettings });
      }

      if (pathname === '/api/admitter/clear-gallery' && method === 'POST') {
        const body = await parseRequestJson(init);
        const includeTextPosts = Boolean(body.includeTextPosts);
        const includeStories = body.includeStories !== false;
        const nextSettings = sanitizeAppSettingsPatch(
          { hideBundledSeeds: true, updatedBy: caller.displayName },
          appSettings
        );
        try {
          await setDoc(
            doc(db, 'app_settings', SETTINGS_DOC_ID),
            buildFirestoreAppSettingsPayload(nextSettings, caller.displayName)
          );
        } catch (error) {
          handleFirestoreError(error, OperationType.WRITE, `app_settings/${SETTINGS_DOC_ID}`);
        }

        let deletedPostsCount = 0;
        let deletedStoriesCount = 0;
        try {
          const allPostsSnap = await getDocs(collection(db, 'posts'));
          for (const pDoc of allPostsSnap.docs) {
            const pData = pDoc.data();
            const mType = String(pData.mediaType || '');
            const shouldDelete =
              includeTextPosts || mType === 'photo' || mType === 'video' || mType === 'audio';
            if (!shouldDelete) continue;
            await deleteDoc(pDoc.ref).catch(() => {});
            await deleteCloudMediaByUrl(String(pData.mediaUrl || ''));
            await deleteCloudMediaByUrl(String(pData.coverUrl || ''));
            deletedPostsCount += 1;
          }
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, 'posts');
        }

        if (includeStories) {
          try {
            const storiesSnap = await getDocs(collection(db, 'stories'));
            for (const sDoc of storiesSnap.docs) {
              const sData = sDoc.data();
              await deleteDoc(sDoc.ref).catch(() => {});
              await deleteCloudMediaByUrl(String(sData.mediaUrl || ''));
              deletedStoriesCount += 1;
            }
          } catch {
            // Non-fatal story cleanup
          }
        }

        recordLocalSecurityLog(
          caller,
          'post_moderate',
          'गैलरी खाली की गई',
          `${deletedPostsCount} पोस्ट व ${deletedStoriesCount} स्टोरी हटाई गईं`
        );
        return jsonResponse({
          ok: true,
          deletedPostsCount,
          deletedStoriesCount,
          appSettings: nextSettings,
        });
      }

      if (pathname === '/api/admitter/approve-user' && method === 'POST') {
        const body = await parseRequestJson(init);
        const targetUid = String(body.uid || '');
        const approve = Boolean(body.approve);
        const nextPerms = normalizePermissions(
          body.permissions as Partial<UserPermissions> | undefined,
          approve ? DEFAULT_USER_PERMISSIONS : RESTRICTED_USER_PERMISSIONS
        );

        const targetRef = doc(db, 'users_public', targetUid);
        const targetSnap = await getDoc(targetRef);
        if (!targetSnap.exists()) return jsonResponse({ error: 'यूजर नहीं मिला।' }, 404);

        try {
          await updateDoc(targetRef, {
            isApproved: approve,
            permissions: nextPerms,
            updatedAt: serverTimestamp(),
          });
          const reqRef = doc(db, 'admission_requests', targetUid);
          const reqSnap = await getDoc(reqRef);
          const targetData = targetSnap.data();
          if (reqSnap.exists()) {
            await updateDoc(reqRef, {
              status: approve ? 'approved' : 'rejected',
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(reqRef, {
              uid: targetUid,
              displayName: String(targetData.displayName || 'सदस्य').slice(0, 80),
              username: String(targetData.username || sanitizeUsername('member', targetUid)).slice(0, 40),
              city: String(targetData.city || 'छत्तीसगढ़').slice(0, 80),
              reason: approve ? 'एडमिटर द्वारा स्वीकृत सदस्य।' : 'एडमिटर द्वारा अस्वीकृत अनुरोध।',
              status: approve ? 'approved' : 'rejected',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, `users_public/${targetUid}`);
        }

        const updatedTarget = mapDocToUserPublic(
          { ...targetSnap.data(), isApproved: approve, permissions: nextPerms },
          'member'
        );
        await createCloudNotification(
          targetUid,
          caller,
          'system',
          approve
            ? 'आपका एडमिशन स्वीकृत हो गया है! अब आप हमर सुरता के सभी फीचर्स उपयोग कर सकते हैं।'
            : 'आपका एडमिशन अभी एडमिटर द्वारा रोका गया है।'
        );
        recordLocalSecurityLog(caller, approve ? 'admit' : 'revoke', updatedTarget.displayName, approve ? 'एडमिशन स्वीकृत' : 'एडमिशन रोका गया');
        return jsonResponse({ user: updatedTarget });
      }

      if (pathname === '/api/admitter/block-user' && method === 'POST') {
        const body = await parseRequestJson(init);
        const targetUid = String(body.uid || '');
        const nextBlocked = Boolean(body.isBlocked);
        const blockedReason = nextBlocked
          ? String(body.reason || '').trim().slice(0, 300) || 'आपका खाता एडमिटर द्वारा ब्लॉक किया गया है।'
          : '';

        const targetRef = doc(db, 'users_public', targetUid);
        const targetSnap = await getDoc(targetRef);
        if (!targetSnap.exists()) return jsonResponse({ error: 'यूजर नहीं मिला।' }, 404);

        try {
          await updateDoc(targetRef, {
            isBlocked: nextBlocked,
            blockedReason,
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, `users_public/${targetUid}`);
        }

        const updatedTarget = mapDocToUserPublic(
          { ...targetSnap.data(), isBlocked: nextBlocked, blockedReason },
          'member'
        );
        recordLocalSecurityLog(caller, nextBlocked ? 'block' : 'unblock', updatedTarget.displayName, nextBlocked ? 'सदस्य ब्लॉक' : 'सदस्य अनब्लॉक');
        return jsonResponse({ user: updatedTarget });
      }

      if (pathname === '/api/admitter/credentials' && method === 'POST') {
        const body = await parseRequestJson(init);
        const displayName = String(body.displayName || '').trim().slice(0, 80);
        if (displayName) {
          await updateDoc(doc(db, 'users_public', caller.uid), {
            displayName,
            updatedAt: serverTimestamp(),
          });
        }
        return jsonResponse({ ok: true, user: { ...caller, displayName: displayName || caller.displayName } });
      }

      const delUserMatch = pathname.match(/^\/api\/admitter\/users\/([^/]+)$/);
      if (delUserMatch && method === 'DELETE') {
        const targetUid = decodeURIComponent(delUserMatch[1]);
        if (targetUid === caller.uid) return jsonResponse({ error: 'स्वयं को नहीं हटा सकते।' }, 400);
        await deleteDoc(doc(db, 'users_public', targetUid));
        await deleteDoc(doc(db, 'admission_requests', targetUid)).catch(() => {});
        return jsonResponse({ ok: true });
      }

      if (pathname === '/api/admitter/approve-post' && method === 'POST') {
        const body = await parseRequestJson(init);
        const postId = String(body.postId || '');
        const postRef = doc(db, 'posts', postId);
        const snap = await getDoc(postRef);
        if (!snap.exists()) return jsonResponse({ error: 'पोस्ट नहीं मिली।' }, 404);
        const existingData = snap.data();
        const nextStatus = body.status
          ? body.status === 'active'
            ? 'active'
            : 'removed'
          : (existingData.status as PostItem['status']) || 'active';
        const nextFeatured =
          typeof body.isFeatured === 'boolean' ? body.isFeatured : Boolean(existingData.isFeatured);
        await updateDoc(postRef, {
          status: nextStatus,
          isFeatured: nextFeatured,
          updatedAt: serverTimestamp(),
        });
        return jsonResponse({
          post: mapDocToPost({ ...existingData, status: nextStatus, isFeatured: nextFeatured }, false),
        });
      }

      if (pathname === '/api/admitter/reset-user-password' && method === 'POST') {
        return jsonResponse(
          {
            error:
              'Firebase क्लाउड खातों का पासवर्ड Google Account या लॉगिन स्क्रीन के "पासवर्ड रीसेट" लिंक से ही बदला जाता है।',
          },
          400
        );
      }

      if (pathname === '/api/admitter/approve-link' && method === 'POST') {
        const body = await parseRequestJson(init);
        const linkId = String(body.linkId || '');
        const linkRef = doc(db, 'link_memories', linkId);
        if (body.approve) {
          await updateDoc(linkRef, { status: 'active' });
        } else {
          await deleteDoc(linkRef);
        }
        return jsonResponse({ ok: true });
      }

      if (pathname === '/api/admitter/resolve-report' && method === 'POST') {
        const body = await parseRequestJson(init);
        const reportId = String(body.reportId || '');
        const repRef = doc(db, 'reports', reportId);
        const repSnap = await getDoc(repRef);
        if (repSnap.exists()) {
          await updateDoc(repRef, {
            status: body.status === 'resolved' ? 'resolved' : 'dismissed',
            updatedAt: serverTimestamp(),
          });
          if (body.removeTarget && repSnap.data().targetType === 'post') {
            await updateDoc(doc(db, 'posts', String(repSnap.data().targetId)), {
              status: 'removed',
              updatedAt: serverTimestamp(),
            }).catch(() => {});
          }
        }
        return jsonResponse({ ok: true });
      }
    }

    return jsonResponse({ error: 'क्लाउड API मार्ग उपलब्ध नहीं है।' }, 404);
  } catch (err) {
    const e = err as { message?: string; status?: number; code?: string };
    return jsonResponse(
      { error: formatCloudErrorMessage(err), ...(e?.code ? { code: e.code } : {}) },
      e?.status || 500
    );
  }
}

function isFirebaseStorageDownloadUrl(rawUrl: string): boolean {
  return rawUrl.includes('firebasestorage.googleapis.com') || rawUrl.startsWith('gs://');
}

function shouldFallbackFromStorageError(err: unknown): boolean {
  const code = String((err as { code?: string })?.code || '').toLowerCase();
  const message = String((err as { message?: string })?.message || '').toLowerCase();
  if (
    code === 'storage/bucket-not-found' ||
    code === 'storage/project-not-found' ||
    code === 'storage/unauthorized' ||
    code === 'storage/unauthenticated' ||
    code === 'storage/unknown' ||
    code === 'storage/retry-limit-exceeded'
  ) {
    return true;
  }
  return (
    message.includes('cors') ||
    message.includes('not found') ||
    message.includes('bucket') ||
    message.includes('failed to fetch') ||
    message.includes('network error')
  );
}

async function deleteCloudMediaByUrl(rawUrl: string): Promise<void> {
  if (!rawUrl) return;
  if (isFirebaseStorageDownloadUrl(rawUrl)) {
    try {
      await deleteObject(storageRef(storage, rawUrl));
    } catch {
      // Best-effort Storage cleanup
    }
    return;
  }
  const refInfo = parseVirtualMediaRef(rawUrl);
  if (!refInfo || refInfo.scheme !== 'hs-cloud') return;
  try {
    const chunksSnap = await getDocs(collection(db, 'cloud_media', refInfo.mediaId, 'chunks'));
    await Promise.all(
      chunksSnap.docs.map((chunkDoc) => deleteDoc(chunkDoc.ref).catch(() => {}))
    );
    await deleteDoc(doc(db, 'cloud_media', refInfo.mediaId)).catch(() => {});
  } catch {
    // Best-effort cleanup for legacy/orphaned media docs
  }
}

export interface ResumableUploadHooks {
  onTaskCreated?: (controller: UploadTaskController) => void;
  onStateChange?: (state: 'running' | 'paused' | 'canceled') => void;
}

async function uploadToFirebaseStorageResumable(
  blob: Blob,
  storagePath: string,
  mimeType: string,
  onProgress?: (percent: number, loadedBytes: number, totalBytes: number) => void,
  hooks?: ResumableUploadHooks
): Promise<string> {
  assertBrowserOnline();
  const fileRef = storageRef(storage, storagePath);
  const task = uploadBytesResumable(fileRef, blob, {
    contentType: mimeType || 'application/octet-stream',
    cacheControl: 'public, max-age=31536000',
  });

  const isLargeFile = blob.size > MAX_CLOUD_MEDIA_BYTES;
  const initialStallMs = isLargeFile ? 25000 : 15000;

  return new Promise<string>((resolve, reject) => {
    let settled = false;
    let isPaused = false;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    const clearStallTimer = () => {
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
    };

    const armStallTimer = () => {
      clearStallTimer();
      timeoutId = setTimeout(() => {
        if (settled || isPaused) return;
        settled = true;
        try {
          task.cancel();
        } catch {
          // Ignore cancel errors
        }
        reject(
          Object.assign(new Error('Storage upload timeout'), {
            code: 'storage/retry-limit-exceeded',
          })
        );
      }, initialStallMs);
    };

    hooks?.onTaskCreated?.({
      pause: () => {
        const ok = task.pause();
        if (ok) {
          isPaused = true;
          clearStallTimer();
          hooks.onStateChange?.('paused');
        }
        return ok;
      },
      resume: () => {
        const ok = task.resume();
        if (ok) {
          isPaused = false;
          hooks.onStateChange?.('running');
        }
        return ok;
      },
      cancel: () => {
        clearStallTimer();
        const ok = task.cancel();
        if (ok) {
          hooks.onStateChange?.('canceled');
        }
        return ok;
      },
    });

    armStallTimer();

    task.on(
      'state_changed',
      (snapshot) => {
        if (snapshot.state === 'paused') {
          isPaused = true;
          clearStallTimer();
          hooks?.onStateChange?.('paused');
        } else if (snapshot.state === 'running') {
          isPaused = false;
          hooks?.onStateChange?.('running');
        }
        if (snapshot.bytesTransferred > 0) {
          clearStallTimer();
        }
        const total = snapshot.totalBytes || blob.size || 1;
        const pct = Math.min(99, Math.max(1, Math.round((snapshot.bytesTransferred / total) * 100)));
        onProgress?.(pct, snapshot.bytesTransferred, total);
      },
      (error) => {
        if (settled) return;
        settled = true;
        clearStallTimer();
        reject(error);
      },
      async () => {
        if (settled) return;
        settled = true;
        clearStallTimer();
        try {
          const url = await getDownloadURL(task.snapshot.ref);
          onProgress?.(100, blob.size, blob.size);
          resolve(url);
        } catch (dlErr) {
          reject(dlErr);
        }
      }
    );
  });
}

async function uploadToCloudWithFallback(
  file: File | Blob,
  filename: string,
  ownerId: string,
  options: {
    purpose: 'media' | 'avatar' | 'background';
    isPrivate: boolean;
    privateMediaId?: string;
    onProgress?: (percent: number, loadedBytes: number, totalBytes: number) => void;
    onTaskCreated?: (controller: UploadTaskController) => void;
    onStateChange?: (state: 'running' | 'paused' | 'canceled') => void;
  }
): Promise<{ url: string; signedUrl: string; size: number; mimeType: string; storageBackend: 'firebase_storage' | 'firestore_cloud' }> {
  assertBrowserOnline();
  const maxDim =
    options.purpose === 'avatar' ? 600 : options.purpose === 'background' ? 1440 : 1600;
  // optimizeImageFileForUpload skips non-image blobs immediately without reading videos into RAM
  const optimized = await optimizeImageFileForUpload(file, filename, {
    maxDimension: maxDim,
    quality: 0.85,
  });

  const normalizedMime = normalizeVideoMimeType(optimized.filename, optimized.mimeType);
  const sizeCheck = validateLargeUploadSize(
    optimized.blob.size,
    normalizedMime,
    optimized.filename
  );
  if (!sizeCheck.ok) {
    throw new Error(sizeCheck.error);
  }

  const ext = inferSafeExtension(optimized.filename, normalizedMime);
  const folder = options.isPrivate
    ? 'private'
    : options.purpose === 'avatar'
      ? 'avatars'
      : options.purpose === 'background'
        ? 'backgrounds'
        : 'media';
  const safeName = `${makeId('f')}${ext}`;
  const storagePath = `${folder}/${ownerId}/${safeName}`;
  const mimeType = normalizedMime.slice(0, 100);
  const mustUseStorage = sizeCheck.requiresFirebaseStorage;

  // Large videos (>50 MB) ALWAYS attempt Firebase Storage directly (never Firestore RAM chunks)
  if (mustUseStorage || !isStorageTemporarilyUnavailable()) {
    try {
      const downloadUrl = await uploadToFirebaseStorageResumable(
        optimized.blob,
        storagePath,
        mimeType,
        options.onProgress,
        {
          onTaskCreated: options.onTaskCreated,
          onStateChange: options.onStateChange,
        }
      );
      if (downloadUrl.length <= (options.purpose === 'avatar' ? 500 : 1000)) {
        return {
          url: downloadUrl,
          signedUrl: downloadUrl,
          size: optimized.blob.size,
          mimeType,
          storageBackend: 'firebase_storage',
        };
      }
      if (mustUseStorage) {
        throw new Error('Firebase Storage से प्राप्त डाउनलोड लिंक अत्यधिक लंबा है।');
      }
    } catch (storageErr) {
      const errCode = String((storageErr as { code?: string })?.code || '').toLowerCase();
      if (errCode === 'storage/canceled') {
        throw new Error('अपलोड रद्द कर दिया गया।');
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw new Error('इंटरनेट कनेक्शन बंद हो गया है। नेटवर्क जुड़ते ही पुनः प्रयास करें।');
      }
      if (mustUseStorage) {
        if (shouldFallbackFromStorageError(storageErr)) {
          throw new Error(
            '50 MB से बड़े वीडियो (100 MB–1 GB) के लिए Firebase Storage सक्रिय होना जरूरी है। कृपया Firebase Console → Storage → Get Started चालू करें और अपडेटेड storage.rules लागू करें।'
          );
        }
        throw new Error(formatCloudErrorMessage(storageErr));
      }
      if (shouldFallbackFromStorageError(storageErr)) {
        markStorageTemporarilyUnavailable();
      } else {
        throw new Error(formatCloudErrorMessage(storageErr));
      }
    }
  }

  // Shared Firestore cloud storage fallback strictly for <=50 MB files
  const fallbackRes = await uploadChunkedCloudMediaInternal(optimized.blob, optimized.filename, {
    purpose: options.purpose,
    isPrivate: options.isPrivate,
    privateMediaId: options.privateMediaId,
    onProgress: options.onProgress,
    skipOptimize: true,
  });
  return { ...fallbackRes, storageBackend: 'firestore_cloud' };
}

async function uploadChunkedCloudMediaInternal(
  file: File | Blob,
  filename: string,
  options: {
    purpose: 'media' | 'avatar' | 'background';
    isPrivate: boolean;
    privateMediaId?: string;
    onProgress?: (percent: number, loadedBytes: number, totalBytes: number) => void;
    skipOptimize?: boolean;
  }
): Promise<{ url: string; signedUrl: string; size: number; mimeType: string }> {
  const { profile } = await requireCloudCaller();

  const maxDim =
    options.purpose === 'avatar' ? 600 : options.purpose === 'background' ? 1440 : 1600;
  const optimized = options.skipOptimize
    ? {
        blob: file,
        filename,
        mimeType: (file.type || '').toLowerCase() || 'application/octet-stream',
      }
    : await optimizeImageFileForUpload(file, filename, {
        maxDimension: maxDim,
        quality: 0.85,
      });

  if (optimized.blob.size > MAX_CLOUD_MEDIA_BYTES) {
    throw new Error(
      'क्लाउड डेटाबेस अपलोड की अधिकतम सीमा 50 MB है। कृपया 50 MB से छोटी फ़ाइल चुनें या बड़ी फ़िल्म/ऑडियो के लिए पब्लिक URL लिंक जोड़ें।'
    );
  }

  const buffer = await optimized.blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const chunks = splitBytesIntoBase64Chunks(bytes);
  if (chunks.length > MAX_CLOUD_CHUNKS) {
    throw new Error(
      'फ़ाइल आकार क्लाउड डेटाबेस सीमा से अधिक है। कृपया छोटी फ़ाइल चुनें या URL लिंक जोड़ें।'
    );
  }

  const cloudMediaId = makeId('cm');
  const ext = inferSafeExtension(optimized.filename, optimized.mimeType);
  const safeFilename = (optimized.filename || `upload${ext}`).slice(0, 140);
  const mimeType = (optimized.mimeType || 'application/octet-stream').slice(0, 100);
  const totalBytes = bytes.byteLength;

  options.onProgress?.(5, Math.round(totalBytes * 0.05), totalBytes);

  try {
    await setDoc(doc(db, 'cloud_media', cloudMediaId), {
      id: cloudMediaId,
      ownerId: profile.uid,
      mimeType,
      filename: safeFilename,
      fileSizeBytes: totalBytes,
      chunkCount: chunks.length,
      isPrivate: Boolean(options.isPrivate),
      privateMediaId: String(options.privateMediaId || '').slice(0, 128),
      allowedViewerUids: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.CREATE, `cloud_media/${cloudMediaId}`);
    } catch (wrappedErr) {
      throw new Error(formatCloudErrorMessage(wrappedErr));
    }
  }

  let uploadedChunks = 0;
  const concurrency = 3;
  for (let i = 0; i < chunks.length; i += concurrency) {
    const slice = chunks.slice(i, i + concurrency);
    try {
      await Promise.all(
        slice.map((chunkData, offset) => {
          const chunkIdx = i + offset;
          return setDoc(doc(db, 'cloud_media', cloudMediaId, 'chunks', String(chunkIdx)), {
            index: chunkIdx,
            data: chunkData,
            ownerId: profile.uid,
            createdAt: serverTimestamp(),
          });
        })
      );
    } catch (error) {
      await deleteCloudMediaByUrl(
        makeCloudMediaUrl(options.isPrivate ? 'private' : 'media', cloudMediaId, ext)
      );
      try {
        handleFirestoreError(error, OperationType.CREATE, `cloud_media/${cloudMediaId}/chunks`);
      } catch (wrappedErr) {
        throw new Error(formatCloudErrorMessage(wrappedErr));
      }
    }
    uploadedChunks += slice.length;
    const pct = Math.min(99, Math.max(8, Math.round((uploadedChunks / chunks.length) * 95)));
    const loaded = Math.min(totalBytes, Math.round((uploadedChunks / chunks.length) * totalBytes));
    options.onProgress?.(pct, loaded, totalBytes);
  }

  const virtualUrl = makeCloudMediaUrl(options.isPrivate ? 'private' : 'media', cloudMediaId, ext);
  options.onProgress?.(100, totalBytes, totalBytes);
  return {
    url: virtualUrl,
    signedUrl: virtualUrl,
    size: totalBytes,
    mimeType,
  };
}

export async function firebaseCloudUploadMedia(
  file: File | Blob,
  filename: string,
  onProgress?: (percent: number, loadedBytes: number, totalBytes: number) => void,
  purpose: 'media' | 'avatar' | 'background' = 'media',
  hooks?: ResumableUploadHooks
): Promise<{ url: string; signedUrl: string; size: number }> {
  const { profile } = await requireCloudCaller();
  const res = await uploadToCloudWithFallback(file, filename, profile.uid, {
    purpose,
    isPrivate: false,
    onProgress,
    onTaskCreated: hooks?.onTaskCreated,
    onStateChange: hooks?.onStateChange,
  });
  return { url: res.url, signedUrl: res.signedUrl, size: res.size };
}

export async function firebaseCloudUploadPrivateMedia(
  file: File | Blob,
  mediaId: string,
  title: string,
  caption: string,
  filename: string,
  onProgress?: (percent: number) => void
): Promise<{ item: PrivateMediaItem }> {
  const { profile } = await requireCloudCaller();
  const id = mediaId || makeId('prv');
  const uploaded = await uploadToCloudWithFallback(file, filename, profile.uid, {
    purpose: 'media',
    isPrivate: true,
    privateMediaId: id,
    onProgress: (pct) => onProgress?.(pct),
  });
  const now = Date.now();
  const ext = inferSafeExtension(filename, uploaded.mimeType);
  const mediaType: 'photo' | 'video' =
    uploaded.mimeType.startsWith('video/') ||
    ['.mp4', '.webm', '.mov', '.mkv', '.avi', '.m4v'].includes(ext)
      ? 'video'
      : 'photo';

  const itemData = {
    id,
    ownerId: profile.uid,
    ownerName: profile.displayName.slice(0, 80),
    mediaType,
    mediaUrl: uploaded.url.slice(0, 1000),
    title: (title || 'निजी याद').slice(0, 120),
    caption: (caption || '').slice(0, 500),
    allowedViewerUids: [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'private_media', id), itemData);
  } catch (err) {
    await deleteCloudMediaByUrl(uploaded.url);
    throw new Error(formatCloudErrorMessage(err));
  }
  return {
    item: {
      ...itemData,
      createdAtMs: now,
      updatedAtMs: now,
    },
  };
}

export async function firebaseCloudUploadAdmitterBackground(
  file: File
): Promise<{ appSettings: AppSettings; url: string }> {
  const { profile } = await requireCloudCaller();
  if (profile.role !== 'admitter') {
    throw new Error('केवल एडमिटर ही बैकग्राउंड अपलोड कर सकते हैं।');
  }
  const uploaded = await firebaseCloudUploadMedia(file, file.name, undefined, 'background');
  const current = await fetchAppSettings();
  const nextSettings = sanitizeAppSettingsPatch(
    { customBackgroundUrl: uploaded.url, backgroundPreset: 'custom_image', updatedBy: profile.displayName },
    current
  );
  try {
    await setDoc(
      doc(db, 'app_settings', SETTINGS_DOC_ID),
      buildFirestoreAppSettingsPayload(nextSettings, profile.displayName)
    );
  } catch (err) {
    await deleteCloudMediaByUrl(uploaded.url);
    throw new Error(formatCloudErrorMessage(err));
  }
  return { appSettings: nextSettings, url: uploaded.url };
}

export function subscribeFirebaseCloudEvents(handlers: {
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
}): () => void {
  const unsubs: Array<() => void> = [];

  const settingsRef = doc(db, 'app_settings', SETTINGS_DOC_ID);
  let settingsReady = false;
  unsubs.push(
    onSnapshot(
      settingsRef,
      (snap) => {
        if (!settingsReady) {
          settingsReady = true;
          return;
        }
        if (snap.exists()) {
          handlers.onSettingsUpdated?.(serializeAppSettingsFromDoc(snap.data()));
        }
      },
      () => {}
    )
  );

  const uid = auth.currentUser?.uid;
  const isCurrentAdmin = Boolean(
    handlers.isAdmin ||
      (auth.currentUser?.emailVerified &&
        auth.currentUser?.email?.toLowerCase() === ADMIN_EMAIL)
  );

  if (uid) {
    let statusReady = false;
    unsubs.push(
      onSnapshot(
        doc(db, 'users_public', uid),
        (snap) => {
          if (!statusReady) {
            statusReady = true;
            return;
          }
          if (snap.exists()) {
            const d = snap.data();
            handlers.onUserStatusChanged?.({
              uid,
              isApproved: Boolean(d.isApproved),
              isBlocked: Boolean(d.isBlocked),
              blockedReason: String(d.blockedReason || ''),
            });
          }
        },
        () => {}
      )
    );

    // Live listener on caller's own admission request for instant Accept/Reject updates
    let myReqReady = false;
    unsubs.push(
      onSnapshot(
        doc(db, 'admission_requests', uid),
        (snap) => {
          if (!snap.exists()) return;
          const status = String(snap.data().status || 'pending') as 'pending' | 'approved' | 'rejected';
          if (typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent('hs:admission-status-updated', { detail: { uid, status } })
            );
          }
          if (!myReqReady) {
            myReqReady = true;
            return;
          }
          handlers.onAdmissionStatusChanged?.(status);
        },
        () => {}
      )
    );

    // Real-time Admin listener for ALL admission_requests across all devices
    if (isCurrentAdmin) {
      let knownPendingIds = new Set<string>();
      let adminReqsReady = false;
      unsubs.push(
        onSnapshot(
          query(collection(db, 'admission_requests'), limit(200)),
          (snap) => {
            const pendingDocs = snap.docs.filter((d) => String(d.data().status || 'pending') === 'pending');
            const currentPendingIds = new Set(pendingDocs.map((d) => d.id));
            const newPendingNames: string[] = [];
            if (adminReqsReady) {
              for (const d of pendingDocs) {
                if (!knownPendingIds.has(d.id)) {
                  newPendingNames.push(String(d.data().displayName || 'नया सदस्य'));
                }
              }
            }
            knownPendingIds = currentPendingIds;
            const firstEmit = !adminReqsReady;
            adminReqsReady = true;

            const items: AdmissionRequestItem[] = snap.docs
              .map((d) => {
                const v = d.data();
                const reqUid = String(v.uid || d.id);
                return {
                  uid: reqUid,
                  displayName: String(v.displayName || 'नया सदस्य'),
                  username: String(v.username || reqUid.slice(0, 12)),
                  mobile: '',
                  city: String(v.city || 'छत्तीसगढ़'),
                  reason: String(v.reason || ''),
                  status: (v.status as AdmissionRequestItem['status']) || 'pending',
                  permissions: { ...DEFAULT_USER_PERMISSIONS },
                  createdAtMs: tsToMs(v.createdAt),
                  updatedAtMs: tsToMs(v.updatedAt),
                };
              })
              .sort((a, b) => b.updatedAtMs - a.updatedAtMs);

            if (typeof window !== 'undefined') {
              window.dispatchEvent(
                new CustomEvent('hs:admission-sync', {
                  detail: {
                    items,
                    pendingCount: pendingDocs.length,
                    newPendingNames: firstEmit ? [] : newPendingNames,
                  },
                })
              );
            }
            handlers.onAdmissionUpdated?.({
              pendingCount: pendingDocs.length,
              newPendingNames: firstEmit ? [] : newPendingNames,
            });
          },
          () => {}
        )
      );
    }

    let postsReady = false;
    unsubs.push(
      onSnapshot(
        isCurrentAdmin
          ? query(collection(db, 'posts'), limit(200))
          : query(collection(db, 'posts'), where('status', '==', 'active'), limit(200)),
        () => {
          if (!postsReady) {
            postsReady = true;
            return;
          }
          handlers.onFeedUpdated?.({ reason: 'posts_sync' });
        },
        () => {}
      )
    );

    let storiesReady = false;
    unsubs.push(
      onSnapshot(
        query(collection(db, 'stories'), where('expiresAt', '>', Timestamp.fromMillis(Date.now() + 2 * 60 * 1000)), limit(50)),
        () => {
          if (!storiesReady) {
            storiesReady = true;
            return;
          }
          handlers.onFeedUpdated?.({ reason: 'stories_sync' });
        },
        () => {}
      )
    );

    let followsOutReady = false;
    unsubs.push(
      onSnapshot(
        query(collection(db, 'follows'), where('followerId', '==', uid), limit(200)),
        () => {
          if (!followsOutReady) {
            followsOutReady = true;
            return;
          }
          handlers.onFeedUpdated?.({ reason: 'social_sync' });
        },
        () => {}
      )
    );

    let followsInReady = false;
    unsubs.push(
      onSnapshot(
        query(collection(db, 'follows'), where('targetId', '==', uid), limit(200)),
        () => {
          if (!followsInReady) {
            followsInReady = true;
            return;
          }
          handlers.onFeedUpdated?.({ reason: 'social_sync' });
        },
        () => {}
      )
    );

    let reqOutReady = false;
    unsubs.push(
      onSnapshot(
        query(collection(db, 'friend_requests'), where('fromUid', '==', uid), limit(200)),
        () => {
          if (!reqOutReady) {
            reqOutReady = true;
            return;
          }
          handlers.onFeedUpdated?.({ reason: 'social_sync' });
        },
        () => {}
      )
    );

    let reqInReady = false;
    unsubs.push(
      onSnapshot(
        query(collection(db, 'friend_requests'), where('toUid', '==', uid), limit(200)),
        () => {
          if (!reqInReady) {
            reqInReady = true;
            return;
          }
          handlers.onFeedUpdated?.({ reason: 'social_sync' });
        },
        () => {}
      )
    );

    let notifReady = false;
    unsubs.push(
      onSnapshot(
        query(collection(db, 'notifications'), where('recipientId', '==', uid), limit(40)),
        () => {
          if (!notifReady) {
            notifReady = true;
            return;
          }
          handlers.onFeedUpdated?.({ reason: 'notifications_sync' });
        },
        () => {}
      )
    );
  }

  fetchAppSettings()
    .then((appSettings) => handlers.onConnected?.({ appSettings }))
    .catch(() => {});

  return () => {
    for (const unsub of unsubs) {
      try {
        unsub();
      } catch {
        // Ignore cleanup errors
      }
    }
  };
}
