import QRCode from 'qrcode';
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
  MAX_CLOUD_MEDIA_BYTES,
  inferSafeExtension,
  makeLocalMediaUrl,
  optimizeImageFileForUpload,
  parseVirtualMediaRef,
} from '../utils/cloudMedia';
import { deleteLocalMediaBlob, saveLocalMediaBlob } from '../utils/cloudMediaCache';
import { coerceNonNegativeInt, validateMediaUrlForType } from '../utils/mediaValidation';
import { isEmailIdentifier, mobilesMatch } from '../utils/authHelpers';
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

const STATIC_STORE_KEY = 'hamar_surta_static_store_v1';
const STATIC_SESSION_KEY = 'hamar_surta_static_session_v1';
const STATIC_CHANNEL_NAME = 'hamar_surta_static_events_v1';
const ADMITTER_UID = 'admitter_primary';

function saveStaticSessionToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(STATIC_SESSION_KEY, token);
    } else {
      localStorage.removeItem(STATIC_SESSION_KEY);
    }
  } catch {
    // Ignore storage quota or sandbox restrictions
  }
}

function loadStaticSessionToken(): string {
  try {
    return localStorage.getItem(STATIC_SESSION_KEY) || '';
  } catch {
    return '';
  }
}

let staticHostActive = false;
let probePromise: Promise<boolean> | null = null;

interface StoredStaticUser extends UserPublic {
  sessionVersion: number;
  passwordSalt: string;
  passwordHash: string;
}

interface StoredStaticPost extends PostItem {
  likes: string[];
  comments: PostComment[];
}

interface StaticStore {
  admitterAuth: {
    mobile: string;
    passwordSalt: string;
    passwordHash: string;
    claimedAtMs: number;
  } | null;
  appSettings: AppSettings;
  securityLogs: SecurityLogItem[];
  users: StoredStaticUser[];
  posts: StoredStaticPost[];
  stories: Array<
    StoryItem & {
      views: Array<{ uid: string; viewerName: string; viewerAvatar: string; viewedAtMs: number }>;
      reactions: Array<{
        uid: string;
        reactorName: string;
        reactorAvatar: string;
        emoji: string;
        createdAtMs: number;
      }>;
    }
  >;
  privateMedia: PrivateMediaItem[];
  follows: FollowItem[];
  friendRequests: FriendRequestItem[];
  notifications: NotificationItem[];
  reports: ReportItem[];
  playlists: PlaylistItem[];
  admissionRequests: AdmissionRequestItem[];
  linkMemories: LinkMemoryItem[];
}

interface StaticSessionPayload {
  uid: string;
  role: 'admitter' | 'member';
  sv: number;
  exp: number;
}

const localSubscribers = new Set<(event: string, data: unknown, targetUid?: string) => void>();
let broadcastChannel: BroadcastChannel | null = null;

function ensureBroadcastChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null;
  if (!broadcastChannel) {
    broadcastChannel = new BroadcastChannel(STATIC_CHANNEL_NAME);
    broadcastChannel.onmessage = (ev) => {
      const msg = ev.data as { event?: string; payload?: unknown; targetUid?: string } | null;
      if (msg?.event) {
        for (const fn of localSubscribers) {
          fn(msg.event, msg.payload, msg.targetUid);
        }
      }
    };
  }
  return broadcastChannel;
}

function emitStaticEvent(event: string, payload: unknown, targetUid?: string) {
  for (const fn of localSubscribers) {
    fn(event, payload, targetUid);
  }
  try {
    ensureBroadcastChannel()?.postMessage({ event, payload, targetUid });
  } catch {
    // Ignore broadcast serialization errors
  }
}

function makeId(prefix = 'hs'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function normalizeMobile(raw: string): string {
  return raw.replace(/[^0-9]/g, '').slice(-15);
}

async function sha256Hex(text: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoded = new TextEncoder().encode(text);
    const buf = await crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

async function hashPassword(password: string, existingSalt?: string): Promise<{ salt: string; hash: string }> {
  const salt = existingSalt || makeId('salt');
  const hash = await sha256Hex(`${salt}:${password}:hamar_surta`);
  return { salt, hash };
}

async function verifyPassword(password: string, salt: string, expectedHash: string): Promise<boolean> {
  if (!salt || !expectedHash) return false;
  const { hash } = await hashPassword(password, salt);
  return hash === expectedHash;
}

function encodeToken(payload: StaticSessionPayload): string {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

function decodeToken(token: string): StaticSessionPayload | null {
  try {
    const binary = atob(token);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const raw = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(raw) as Partial<StaticSessionPayload>;
    if (!parsed.uid || !parsed.role || !parsed.exp || Date.now() > parsed.exp) return null;
    return {
      uid: parsed.uid,
      role: parsed.role,
      sv: typeof parsed.sv === 'number' ? parsed.sv : 1,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

function createSeedStore(): StaticStore {
  const now = Date.now();
  const admitterUser: StoredStaticUser = {
    uid: ADMITTER_UID,
    displayName: 'हमर सुरता एडमिटर',
    username: 'admitter',
    mobile: '',
    bio: 'हमर सुरता क्लाउड गैलरी, छत्तीसगढ़ी श्लोक अउ समुदाय एडमिटर।',
    avatarUrl: './src/assets/images/cg_artist_portrait_1797066206454.jpg',
    city: 'रायपुर, छत्तीसगढ़',
    role: 'admitter',
    isArtist: true,
    artistSpecialty: 'सांस्कृतिक संरक्षक एवं एडमिटर',
    isApproved: true,
    isBlocked: false,
    blockedReason: '',
    blockedAt: null,
    sessionVersion: 1,
    permissions: { ...DEFAULT_USER_PERMISSIONS },
    admissionNote: 'मुख्य एडमिटर',
    approvedBy: ADMITTER_UID,
    approvedAt: now,
    passwordSalt: '',
    passwordHash: '',
    followersCount: 0,
    followingCount: 0,
    postsCount: 6,
    createdAtMs: now,
    updatedAtMs: now,
  };

  const seedPosts: StoredStaticPost[] = [
    {
      id: 'cg_seed_1',
      authorId: ADMITTER_UID,
      authorName: admitterUser.displayName,
      authorUsername: admitterUser.username,
      authorAvatar: admitterUser.avatarUrl,
      mediaType: 'photo',
      mediaUrl: './src/assets/images/cg_chitrakote_falls_1797066204959.jpg',
      coverUrl: '',
      caption:
        'बस्तर के गौरव — चित्रकोट जलप्रपात के मनमोहक सांझ! छत्तीसगढ़ के सुंदर यादों ला क्लाउड गैलरी म संजो के रखव। #चित्रकोट #बस्तर #छत्तीसगढ़ #हमरसुरता',
      album: 'छत्तीसगढ़ दर्शन',
      playlist: '',
      chhattisgarhCategory: 'पर्यटन स्थल',
      hashtags: ['#चित्रकोट', '#बस्तर', '#छत्तीसगढ़', '#हमरसुरता'],
      isCloudGallery: true,
      isFullSize: true,
      fileSizeBytes: 0,
      likes: [],
      likesCount: 0,
      comments: [],
      commentsCount: 0,
      sharesCount: 0,
      isFeatured: true,
      status: 'active',
      createdAtMs: now - 120000,
      updatedAtMs: now - 120000,
    },
    {
      id: 'cg_seed_2',
      authorId: ADMITTER_UID,
      authorName: admitterUser.displayName,
      authorUsername: admitterUser.username,
      authorAvatar: admitterUser.avatarUrl,
      mediaType: 'photo',
      mediaUrl: './src/assets/images/cg_folk_dance_1797066204684.jpg',
      coverUrl: '',
      caption:
        'राउत नाचा अउ पंथी के रंग — हमर छत्तीसगढ़ी लोकनृत्य अउ संस्कृति के अद्भुत झलक। #राउतनाचा #लोकनृत्य #छत्तीसगढ़ीसंस्कृति #हमरसुरता',
      album: 'संस्कृति',
      playlist: '',
      chhattisgarhCategory: 'लोकनृत्य',
      hashtags: ['#राउतनाचा', '#लोकनृत्य', '#छत्तीसगढ़ीसंस्कृति', '#हमरसुरता'],
      isCloudGallery: true,
      isFullSize: true,
      fileSizeBytes: 0,
      likes: [],
      likesCount: 0,
      comments: [],
      commentsCount: 0,
      sharesCount: 0,
      isFeatured: true,
      status: 'active',
      createdAtMs: now - 95000,
      updatedAtMs: now - 95000,
    },
    {
      id: 'cg_seed_3',
      authorId: ADMITTER_UID,
      authorName: admitterUser.displayName,
      authorUsername: admitterUser.username,
      authorAvatar: admitterUser.avatarUrl,
      mediaType: 'photo',
      mediaUrl: './src/assets/images/cg_dhokra_art_1797066204813.jpg',
      coverUrl: '',
      caption:
        'बस्तर के पारंपरिक बेल मेटल (ढोकरा) शिल्पकला — स्थानीय कारीगर मन के अनमोल विरासत। #ढोकराकाला #बस्तरशिल्प #स्थानीयकलाकार',
      album: 'स्थानीय कलाकार',
      playlist: '',
      chhattisgarhCategory: 'स्थानीय कलाकार',
      hashtags: ['#ढोकराकाला', '#बस्तरशिल्प', '#स्थानीयकलाकार'],
      isCloudGallery: true,
      isFullSize: true,
      fileSizeBytes: 0,
      likes: [],
      likesCount: 0,
      comments: [],
      commentsCount: 0,
      sharesCount: 0,
      isFeatured: true,
      status: 'active',
      createdAtMs: now - 70000,
      updatedAtMs: now - 70000,
    },
    {
      id: 'cg_seed_4',
      authorId: ADMITTER_UID,
      authorName: admitterUser.displayName,
      authorUsername: admitterUser.username,
      authorAvatar: admitterUser.avatarUrl,
      mediaType: 'photo',
      mediaUrl: './src/assets/images/cg_hareli_festival_1797066207138.jpg',
      coverUrl: '',
      caption:
        'हरेली तिहार के पावन सुरता — ठेठरी-खुरमी, गेड़ी अउ किसानी संस्कृति के मंगल उत्सव। #हरेली #तिहार #छत्तीसगढ़ीव्यंजन',
      album: 'तिहार अउ परंपरा',
      playlist: '',
      chhattisgarhCategory: 'तिहार',
      hashtags: ['#हरेली', '#तिहार', '#छत्तीसगढ़ीव्यंजन'],
      isCloudGallery: true,
      isFullSize: true,
      fileSizeBytes: 0,
      likes: [],
      likesCount: 0,
      comments: [],
      commentsCount: 0,
      sharesCount: 0,
      isFeatured: true,
      status: 'active',
      createdAtMs: now - 50000,
      updatedAtMs: now - 50000,
    },
    {
      id: 'cg_seed_5_music',
      authorId: ADMITTER_UID,
      authorName: admitterUser.displayName,
      authorUsername: admitterUser.username,
      authorAvatar: admitterUser.avatarUrl,
      mediaType: 'photo',
      mediaUrl: './src/assets/images/cg_folk_music_1797066206089.jpg',
      coverUrl: '',
      caption:
        'मांदर, झांझ अउ बांसुरी के सुमधुर संगम — छत्तीसगढ़ी लोकगीत अउ ददरिया हमर सुरता के प्राण हे। सादगी अउ संस्कार के संग अपन परंपरा ला संजोए रखव। #लोकगीत #मांदर #छत्तीसगढ़ीसंगीत #हमरसुरता',
      album: 'संस्कृति',
      playlist: '',
      chhattisgarhCategory: 'लोकगीत',
      hashtags: ['#लोकगीत', '#मांदर', '#छत्तीसगढ़ीसंगीत', '#हमरसुरता'],
      isCloudGallery: true,
      isFullSize: true,
      fileSizeBytes: 0,
      likes: [],
      likesCount: 0,
      comments: [],
      commentsCount: 0,
      sharesCount: 0,
      isFeatured: true,
      status: 'active',
      createdAtMs: now - 35000,
      updatedAtMs: now - 35000,
    },
    {
      id: 'cg_seed_shlok_3',
      authorId: ADMITTER_UID,
      authorName: admitterUser.displayName,
      authorUsername: admitterUser.username,
      authorAvatar: admitterUser.avatarUrl,
      mediaType: 'text',
      mediaUrl: '',
      coverUrl: '',
      caption:
        '🌾 छत्तीसगढ़ी संस्कार व सिरपुर-भोरमदेव वंदना:\n"सिरपुर के पावन माटी, भोरमदेव के मान।\nगंगा-महानदी गोद म, बसथे हमर प्रान॥"\n\nसभै संगवारी मन ला सादर जय जोहार। यहाँ केवल परिवार अउ संस्कृति के श्रेष्ठ व सकारात्मक विचार ही साझा करव। #सिरपुर #भोरमदेव #छत्तीसगढ़ीश्लोक #संस्कृति',
      album: '',
      playlist: '',
      chhattisgarhCategory: 'श्लोक अउ दोहा',
      hashtags: ['#सिरपुर', '#भोरमदेव', '#छत्तीसगढ़ीश्लोक', '#संस्कृति'],
      isCloudGallery: false,
      isFullSize: false,
      fileSizeBytes: 0,
      likes: [],
      likesCount: 0,
      comments: [],
      commentsCount: 0,
      sharesCount: 0,
      isFeatured: true,
      status: 'active',
      createdAtMs: now - 15000,
      updatedAtMs: now - 15000,
    },
  ];

  return {
    admitterAuth: null,
    appSettings: { ...DEFAULT_APP_SETTINGS, updatedAtMs: now, updatedBy: admitterUser.displayName },
    securityLogs: [],
    users: [admitterUser],
    posts: seedPosts,
    stories: [],
    privateMedia: [],
    follows: [],
    friendRequests: [],
    notifications: [],
    reports: [],
    playlists: [
      {
        id: 'pl_sua_dadariya',
        ownerId: ADMITTER_UID,
        ownerName: admitterUser.displayName,
        title: 'सुआ अउ ददरिया',
        category: 'लोकगीत',
        description: 'छत्तीसगढ़ के पारंपरिक सुआ अउ ददरिया गीत मन के मधुर संकलन।',
        createdAtMs: now,
      },
      {
        id: 'pl_karma_panthi',
        ownerId: ADMITTER_UID,
        ownerName: admitterUser.displayName,
        title: 'करमा अउ पंथी',
        category: 'लोकनृत्य गीत',
        description: 'मांदर अउ झांझ के ताल म करमा अउ पंथी गीत।',
        createdAtMs: now,
      },
    ],
    admissionRequests: [],
    linkMemories: [
      {
        id: 'lnk_cg_culture',
        ownerId: ADMITTER_UID,
        ownerName: admitterUser.displayName,
        ownerAvatar: admitterUser.avatarUrl,
        title: 'छत्तीसगढ़ पर्यटन व विरासत पोर्टल',
        url: 'https://www.chhattisgarhtourism.in/',
        category: 'संस्कृति व पर्यटन',
        description: 'बस्तर, सिरपुर, भोरमदेव और छत्तीसगढ़ के प्रमुख ऐतिहासिक स्थलों की आधिकारिक जानकारी।',
        status: 'active',
        createdAtMs: now,
      },
    ],
  };
}

function loadStore(): StaticStore {
  try {
    const raw = localStorage.getItem(STATIC_STORE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as StaticStore;
      if (Array.isArray(parsed.users) && Array.isArray(parsed.posts)) {
        parsed.appSettings = sanitizeAppSettingsPatch(parsed.appSettings || {}, DEFAULT_APP_SETTINGS);
        return parsed;
      }
    }
  } catch {
    // Corrupted or unavailable storage
  }
  const fresh = createSeedStore();
  saveStore(fresh);
  return fresh;
}

function saveStore(store: StaticStore) {
  try {
    localStorage.setItem(STATIC_STORE_KEY, JSON.stringify(store));
  } catch (err) {
    throw new Error(
      err instanceof Error && err.name === 'QuotaExceededError'
        ? 'ब्राउज़र की लोकल मेमोरी भर गई है। कृपया कुछ पुरानी पोस्ट हटाएं या बड़ी फ़ाइल के लिए पब्लिक URL लिंक जोड़ें।'
        : 'डेटा लोकल स्टोरेज में सहेजा नहीं जा सका।'
    );
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function serializeUser(u: StoredStaticUser, includeMobile: boolean): UserPublic {
  return {
    uid: u.uid,
    displayName: u.displayName,
    username: u.username,
    ...(includeMobile ? { mobile: u.mobile } : {}),
    bio: u.bio,
    avatarUrl: resolveAssetUrl(u.avatarUrl),
    city: u.city,
    role: u.role,
    isArtist: u.isArtist,
    artistSpecialty: u.artistSpecialty,
    isApproved: u.isApproved,
    isBlocked: u.isBlocked,
    blockedReason: u.blockedReason || '',
    blockedAt: u.blockedAt || null,
    permissions: normalizePermissions(
      u.permissions,
      u.role === 'admitter' ? DEFAULT_USER_PERMISSIONS : RESTRICTED_USER_PERMISSIONS
    ),
    admissionNote: u.admissionNote,
    approvedBy: u.approvedBy,
    approvedAt: u.approvedAt,
    followersCount: u.followersCount,
    followingCount: u.followingCount,
    postsCount: u.postsCount,
    createdAtMs: u.createdAtMs,
    updatedAtMs: u.updatedAtMs,
  };
}

function serializePost(p: StoredStaticPost, viewerUid: string): PostItem {
  return {
    id: p.id,
    authorId: p.authorId,
    authorName: p.authorName,
    authorUsername: p.authorUsername,
    authorAvatar: resolveAssetUrl(p.authorAvatar),
    mediaType: p.mediaType,
    mediaUrl: resolveAssetUrl(p.mediaUrl),
    coverUrl: resolveAssetUrl(p.coverUrl),
    caption: p.caption,
    album: p.album,
    playlist: p.playlist,
    chhattisgarhCategory: p.chhattisgarhCategory,
    hashtags: p.hashtags,
    isCloudGallery: p.isCloudGallery,
    isFullSize: p.isFullSize,
    fileSizeBytes: p.fileSizeBytes,
    likesCount: p.likes.length,
    commentsCount: p.comments.length,
    sharesCount: p.sharesCount,
    likedByMe: p.likes.includes(viewerUid),
    isFeatured: p.isFeatured,
    status: p.status,
    createdAtMs: p.createdAtMs,
    updatedAtMs: p.updatedAtMs,
  };
}

function addSecurityLog(
  store: StaticStore,
  actor: StoredStaticUser,
  action: SecurityLogItem['action'],
  targetLabel: string,
  details: string
) {
  store.securityLogs.unshift({
    id: makeId('sec'),
    actorUid: actor.uid,
    actorName: actor.displayName,
    action,
    targetLabel: targetLabel.slice(0, 120),
    details: details.slice(0, 240),
    createdAtMs: Date.now(),
  });
  store.securityLogs = store.securityLogs.slice(0, 100);
}

function addNotification(
  store: StaticStore,
  recipientId: string,
  actor: StoredStaticUser,
  type: NotificationItem['type'],
  message: string,
  targetPostId = ''
) {
  if (!recipientId || recipientId === actor.uid) return;
  store.notifications.unshift({
    id: makeId('ntf'),
    recipientId,
    actorId: actor.uid,
    actorName: actor.displayName,
    actorAvatar: resolveAssetUrl(actor.avatarUrl),
    type,
    message: message.slice(0, 240),
    targetPostId,
    read: false,
    createdAtMs: Date.now(),
  });
  store.notifications = store.notifications.slice(0, 200);
}

function getCallerFromHeaders(store: StaticStore, headers?: HeadersInit): StoredStaticUser | null {
  const h = new Headers(headers || {});
  const authHeader = h.get('Authorization') || '';
  const hasBearer = authHeader.startsWith('Bearer ');
  const token = hasBearer ? authHeader.slice(7).trim() : loadStaticSessionToken();
  if (!token) return null;
  const decoded = decodeToken(token);
  if (!decoded) {
    if (!hasBearer) saveStaticSessionToken(null);
    return null;
  }
  const user = store.users.find((u) => u.uid === decoded.uid) || null;
  if (!user || (user.sessionVersion || 1) !== decoded.sv) {
    if (!hasBearer) saveStaticSessionToken(null);
    return null;
  }
  return user;
}

function readFileAsDataUrl(file: File | Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    if (file.size > 2.5 * 1024 * 1024) {
      reject(new Error('ऑनलाइन स्टैटिक पेज मोड में फ़ाइल अधिकतम 2.5 MB तक की ही अपलोड की जा सकती है।'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('फ़ाइल पढ़ने में त्रुटि हुई।'));
    reader.readAsDataURL(file);
  });
}

function extractApiPathname(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl, window.location.href);
    const idx = parsed.pathname.indexOf('/api/');
    return idx >= 0 ? parsed.pathname.slice(idx) : parsed.pathname;
  } catch {
    return rawUrl.split('?')[0];
  }
}

async function parseRequestJson(init?: RequestInit): Promise<Record<string, unknown>> {
  if (!init?.body) return {};
  if (typeof init.body === 'string') {
    try {
      return JSON.parse(init.body) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return {};
}

async function handleStaticFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const pathname = extractApiPathname(rawUrl);
  const method = (init?.method || 'GET').toUpperCase();
  const store = loadStore();

  const requireCaller = (): { user?: StoredStaticUser; err?: Response } => {
    const user = getCallerFromHeaders(store, init?.headers);
    if (!user) {
      return { err: jsonResponse({ error: 'कृपया पहले लॉगिन करें।', code: 'UNAUTHENTICATED' }, 401) };
    }
    if (user.isBlocked && user.role !== 'admitter') {
      return {
        err: jsonResponse(
          {
            error: user.blockedReason || 'आपका खाता एडमिटर द्वारा प्रतिबंधित (Block) किया गया है।',
            code: 'USER_BLOCKED',
          },
          403
        ),
      };
    }
    return { user };
  };

  if (pathname === '/api/health') {
    return jsonResponse({ ok: true, app: 'Hamar Surta', mode: 'static-pages' });
  }

  if (pathname === '/api/app-settings' && method === 'GET') {
    return jsonResponse({ appSettings: store.appSettings });
  }

  if (pathname === '/api/auth/admitter-status' && method === 'GET') {
    const admitter = store.users.find((u) => u.uid === ADMITTER_UID);
    return jsonResponse({
      claimed: Boolean(store.admitterAuth?.passwordHash),
      admitterName: admitter?.displayName || 'हमर सुरता एडमिटर',
      admitterAvatar: admitter ? resolveAssetUrl(admitter.avatarUrl) : '',
    });
  }

  if (pathname === '/api/auth/admitter-claim' && method === 'POST') {
    if (store.admitterAuth?.passwordHash) {
      return jsonResponse({ error: 'एडमिटर पासवर्ड पहले से सेट है। कृपया लॉगिन करें।' }, 409);
    }
    const body = await parseRequestJson(init);
    const mobile = normalizeMobile(String(body.mobile || ''));
    const password = String(body.password || '');
    const displayName = String(body.displayName || '').trim();
    if (mobile.length < 8) return jsonResponse({ error: 'कृपया मान्य मोबाइल नंबर दर्ज करें।' }, 400);
    if (password.length < 6) return jsonResponse({ error: 'पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।' }, 400);

    const { salt, hash } = await hashPassword(password);
    const now = Date.now();
    store.admitterAuth = { mobile, passwordSalt: salt, passwordHash: hash, claimedAtMs: now };
    const admitter = store.users.find((u) => u.uid === ADMITTER_UID);
    if (admitter) {
      admitter.mobile = mobile;
      if (displayName) admitter.displayName = displayName.slice(0, 80);
      admitter.updatedAtMs = now;
    }
    saveStore(store);
    const token = encodeToken({
      uid: ADMITTER_UID,
      role: 'admitter',
      sv: admitter?.sessionVersion || 1,
      exp: now + 7 * 24 * 60 * 60 * 1000,
    });
    saveStaticSessionToken(token);
    return jsonResponse({ token, user: admitter ? serializeUser(admitter, true) : null });
  }

  if (pathname === '/api/auth/admitter-login' && method === 'POST') {
    const body = await parseRequestJson(init);
    const rawMobile = String(body.mobile || '').trim();
    if (isEmailIdentifier(rawMobile)) {
      return jsonResponse(
        { error: 'एडमिटर ईमेल से लॉगिन करने के लिए ऊपर "Google से एडमिटर लॉगिन करें" या Firebase क्लाउड लॉगिन का उपयोग करें।' },
        400
      );
    }
    const mobile = normalizeMobile(rawMobile);
    const password = String(body.password || '');
    if (!store.admitterAuth?.passwordHash) {
      return jsonResponse({ error: 'कृपया पहले एडमिटर पासवर्ड सेट (Claim) करें।' }, 400);
    }
    const mobileOk = !store.admitterAuth.mobile || mobilesMatch(store.admitterAuth.mobile, mobile);
    const valid = mobileOk && (await verifyPassword(password, store.admitterAuth.passwordSalt, store.admitterAuth.passwordHash));
    if (!valid) {
      return jsonResponse(
        {
          error:
            'लोकल मोबाइल नंबर या पासवर्ड गलत है। AI Studio Preview का पासवर्ड GitHub Pages के लोकल ब्राउज़र में नहीं आता — GitHub Pages पर एडमिटर पैनल खोलने के लिए ऊपर "Google से एडमिटर लॉगिन करें" दबाएं।',
        },
        401
      );
    }
    const admitter = store.users.find((u) => u.uid === ADMITTER_UID)!;
    admitter.mobile = mobile;
    admitter.updatedAtMs = Date.now();
    saveStore(store);
    const token = encodeToken({
      uid: ADMITTER_UID,
      role: 'admitter',
      sv: admitter.sessionVersion || 1,
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    });
    saveStaticSessionToken(token);
    return jsonResponse({ token, user: serializeUser(admitter, true) });
  }

  if (pathname === '/api/auth/register' && method === 'POST') {
    if (!store.appSettings.allowRegistrations) {
      return jsonResponse({ error: 'एडमिटर द्वारा नए पंजीकरण अभी बंद किए गए हैं।' }, 403);
    }
    const body = await parseRequestJson(init);
    const displayName = String(body.displayName || '').trim();
    const username = String(body.username || '').trim().toLowerCase();
    const mobile = normalizeMobile(String(body.mobile || ''));
    const city = String(body.city || 'छत्तीसगढ़').trim();
    const password = String(body.password || '');
    const isArtist = Boolean(body.isArtist);
    const reason = String(body.reason || 'छत्तीसगढ़ी संस्कृति व यादों के लिए एडमिशन अनुरोध।').trim();

    if (!displayName || displayName.length > 80) return jsonResponse({ error: 'कृपया अपना पूरा नाम लिखें।' }, 400);
    if (username.length < 2 || username.length > 40 || !/^[a-zA-Z0-9_.]+$/.test(username)) {
      return jsonResponse({ error: 'अमान्य यूजर आईडी।' }, 400);
    }
    if (mobile.length < 8) return jsonResponse({ error: 'कृपया मान्य मोबाइल नंबर दर्ज करें।' }, 400);
    if (password.length < 6) return jsonResponse({ error: 'पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।' }, 400);
    if (store.users.some((u) => u.username === username)) {
      return jsonResponse({ error: 'यह यूजर आईडी पहले से उपयोग में है।' }, 409);
    }
    if (store.users.some((u) => u.mobile && mobilesMatch(u.mobile, mobile))) {
      return jsonResponse({ error: 'यह मोबाइल नंबर पहले से पंजीकृत है।' }, 409);
    }

    const uid = makeId('usr');
    const now = Date.now();
    const { salt, hash } = await hashPassword(password);
    const newUser: StoredStaticUser = {
      uid,
      displayName: displayName.slice(0, 80),
      username,
      mobile,
      bio: 'हमर सुरता संगवारी · छत्तीसगढ़',
      avatarUrl: '',
      city: (city || 'छत्तीसगढ़').slice(0, 80),
      role: 'member',
      isArtist,
      artistSpecialty: isArtist ? 'लोक कलाकार' : '',
      isApproved: false,
      isBlocked: false,
      blockedReason: '',
      blockedAt: null,
      sessionVersion: 1,
      permissions: { ...RESTRICTED_USER_PERMISSIONS },
      admissionNote: reason.slice(0, 300),
      approvedBy: '',
      approvedAt: null,
      passwordSalt: salt,
      passwordHash: hash,
      followersCount: 0,
      followingCount: 0,
      postsCount: 0,
      createdAtMs: now,
      updatedAtMs: now,
    };

    store.users.push(newUser);
    store.admissionRequests.unshift({
      uid,
      displayName: newUser.displayName,
      username: newUser.username,
      mobile,
      city: newUser.city,
      reason: reason.slice(0, 300),
      status: 'pending',
      permissions: { ...newUser.permissions },
      createdAtMs: now,
      updatedAtMs: now,
    });
    addNotification(store, ADMITTER_UID, newUser, 'system', `${newUser.displayName} ने एडमिशन अनुरोध भेजा है।`);
    saveStore(store);
    emitStaticEvent('feed_updated', { reason: 'admission_request' }, ADMITTER_UID);

    const token = encodeToken({ uid, role: 'member', sv: 1, exp: now + 7 * 24 * 60 * 60 * 1000 });
    saveStaticSessionToken(token);
    return jsonResponse({ token, user: serializeUser(newUser, true) });
  }

  if (pathname === '/api/auth/login' && method === 'POST') {
    const body = await parseRequestJson(init);
    const identifier = String(body.identifier || '').trim().toLowerCase();
    const password = String(body.password || '');
    const asMobile = normalizeMobile(identifier);
    if (isEmailIdentifier(identifier)) {
      return jsonResponse(
        { error: 'ईमेल और पासवर्ड से लॉगिन करने के लिए ऊपर Firebase क्लाउड लॉगिन (Email / Google) का उपयोग करें।' },
        400
      );
    }
    const members = store.users.filter((u) => u.role === 'member');
    const user = members.find(
      (u) =>
        u.username.toLowerCase() === identifier ||
        (asMobile.length >= 8 && Boolean(u.mobile) && mobilesMatch(u.mobile || '', asMobile))
    );
    if (!user) {
      if (members.length === 0) {
        return jsonResponse(
          {
            error:
              'इस ब्राउज़र की लोकल मेमोरी में कोई सदस्य खाता नहीं है। AI Studio Preview और GitHub Pages दोनों में एक साथ लॉगिन करने के लिए ऊपर Firebase क्लाउड लॉगिन (Email या Google) का उपयोग करें।',
          },
          401
        );
      }
      return jsonResponse({ error: 'यूजरनेम/मोबाइल नंबर या पासवर्ड गलत है।' }, 401);
    }
    if (!(await verifyPassword(password, user.passwordSalt, user.passwordHash))) {
      return jsonResponse({ error: 'यूजरनेम/मोबाइल नंबर या पासवर्ड गलत है।' }, 401);
    }
    if (user.isBlocked) {
      return jsonResponse(
        { error: user.blockedReason || 'आपका खाता एडमिटर द्वारा ब्लॉक किया गया है।', code: 'USER_BLOCKED' },
        403
      );
    }
    const token = encodeToken({
      uid: user.uid,
      role: user.role,
      sv: user.sessionVersion || 1,
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    });
    saveStaticSessionToken(token);
    return jsonResponse({ token, user: serializeUser(user, true) });
  }

  if (pathname === '/api/auth/me' && method === 'GET') {
    const { user, err } = requireCaller();
    if (err || !user) return err!;
    const token = encodeToken({
      uid: user.uid,
      role: user.role,
      sv: user.sessionVersion || 1,
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    });
    saveStaticSessionToken(token);
    return jsonResponse({
      token,
      user: serializeUser(user, true),
      appSettings: store.appSettings,
      access: evaluateUserAccess(user, store.appSettings),
    });
  }

  if (pathname === '/api/auth/logout' && method === 'POST') {
    saveStaticSessionToken(null);
    return jsonResponse({ ok: true });
  }

  if (pathname === '/api/auth/session' && method === 'GET') {
    const user = getCallerFromHeaders(store, init?.headers);
    if (!user || (user.isBlocked && user.role !== 'admitter')) {
      return jsonResponse({ authenticated: false, user: null, appSettings: store.appSettings });
    }
    const token = encodeToken({
      uid: user.uid,
      role: user.role,
      sv: user.sessionVersion || 1,
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    });
    saveStaticSessionToken(token);
    return jsonResponse({
      authenticated: true,
      token,
      user: serializeUser(user, true),
      appSettings: store.appSettings,
      access: evaluateUserAccess(user, store.appSettings),
    });
  }

  if (pathname === '/api/auth/change-password' && method === 'POST') {
    const { user, err } = requireCaller();
    if (err || !user) return err!;
    const body = await parseRequestJson(init);
    const newPassword = String(body.newPassword || '');
    if (newPassword.length < 6) return jsonResponse({ error: 'पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।' }, 400);
    const { salt, hash } = await hashPassword(newPassword);
    user.passwordSalt = salt;
    user.passwordHash = hash;
    user.updatedAtMs = Date.now();
    saveStore(store);
    return jsonResponse({ ok: true });
  }

  if (pathname === '/api/auth/account' && method === 'DELETE') {
    const { user, err } = requireCaller();
    if (err || !user) return err!;
    if (user.role === 'admitter') return jsonResponse({ error: 'एडमिटर खाता नहीं हटाया जा सकता।' }, 403);
    store.users = store.users.filter((u) => u.uid !== user.uid);
    store.admissionRequests = store.admissionRequests.filter((r) => r.uid !== user.uid);
    saveStore(store);
    saveStaticSessionToken(null);
    return jsonResponse({ ok: true });
  }

  if (pathname === '/api/admission/my-request' && method === 'GET') {
    const { user, err } = requireCaller();
    if (err || !user) return err!;
    return jsonResponse({
      request: store.admissionRequests.find((r) => r.uid === user.uid) || null,
      user: serializeUser(user, true),
    });
  }

  if (pathname === '/api/admission/request' && method === 'POST') {
    const { user, err } = requireCaller();
    if (err || !user) return err!;
    const body = await parseRequestJson(init);
    const reason = String(body.reason || '').trim();
    if (!reason) return jsonResponse({ error: 'कृपया एडमिशन का कारण लिखें।' }, 400);
    const now = Date.now();
    let reqItem = store.admissionRequests.find((r) => r.uid === user.uid);
    if (reqItem) {
      reqItem.reason = reason.slice(0, 300);
      reqItem.status = 'pending';
      reqItem.updatedAtMs = now;
    } else {
      reqItem = {
        uid: user.uid,
        displayName: user.displayName,
        username: user.username,
        mobile: user.mobile || '',
        city: user.city,
        reason: reason.slice(0, 300),
        status: 'pending',
        permissions: { ...user.permissions },
        createdAtMs: now,
        updatedAtMs: now,
      };
      store.admissionRequests.unshift(reqItem);
    }
    saveStore(store);
    return jsonResponse({ request: reqItem });
  }

  if (pathname === '/api/feed' && method === 'GET') {
    const { user, err } = requireCaller();
    if (err || !user) return err!;
    const access = evaluateUserAccess(user, store.appSettings);
    const myNotifications = store.notifications.filter((n) => n.recipientId === user.uid).slice(0, 50);

    if (!access.canViewGallery) {
      return jsonResponse({
        approved: false,
        maintenanceMode: access.status === 'maintenance',
        appSettings: store.appSettings,
        user: serializeUser(user, true),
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

    const now = Date.now();
    return jsonResponse({
      approved: true,
      maintenanceMode: false,
      appSettings: store.appSettings,
      user: serializeUser(user, true),
      posts: store.posts
        .filter((p) => p.status === 'active' || (p.status === 'pending_approval' && (user.role === 'admitter' || p.authorId === user.uid)))
        .sort((a, b) => b.createdAtMs - a.createdAtMs)
        .map((p) => serializePost(p, user.uid)),
      stories: store.stories.filter((s) => s.expiresAtMs > now),
      users: store.users
        .filter((u) => !u.isBlocked || user.role === 'admitter')
        .map((u) => serializeUser(u, user.role === 'admitter' || u.uid === user.uid)),
      playlists: store.playlists,
      links: store.linkMemories.filter((l) => l.status === 'active' || user.role === 'admitter' || l.ownerId === user.uid),
      following: store.follows.filter((f) => f.followerId === user.uid),
      followers: store.follows.filter((f) => f.targetId === user.uid),
      friendRequests: store.friendRequests.filter((r) => r.fromUid === user.uid || r.toUid === user.uid),
      notifications: myNotifications,
    });
  }

  if (pathname === '/api/profile' && method === 'PATCH') {
    const { user, err } = requireCaller();
    if (err || !user) return err!;
    const body = await parseRequestJson(init);
    const displayName = String(body.displayName ?? user.displayName).trim();
    if (!displayName) return jsonResponse({ error: 'मान्य नाम दर्ज करें।' }, 400);
    user.displayName = displayName.slice(0, 80);
    user.bio = String(body.bio ?? user.bio).trim().slice(0, 300);
    user.city = String(body.city ?? user.city).trim().slice(0, 80);
    if (typeof body.isArtist === 'boolean') user.isArtist = body.isArtist;
    if (typeof body.artistSpecialty === 'string') user.artistSpecialty = body.artistSpecialty.trim().slice(0, 80);
    if (typeof body.avatarUrl === 'string' && body.avatarUrl) {
      user.avatarUrl = stripInternalMediaSignature(body.avatarUrl).slice(0, 500);
    }
    user.updatedAtMs = Date.now();
    saveStore(store);
    return jsonResponse({ user: serializeUser(user, true) });
  }

  if (pathname === '/api/posts' && method === 'POST') {
    const { user, err } = requireCaller();
    if (err || !user) return err!;
    const access = evaluateUserAccess(user, store.appSettings);
    if (!access.canAccessApp || !access.canPostFeed) {
      return jsonResponse({ error: access.reason || 'पोस्ट करने की अनुमति नहीं है।' }, 403);
    }
    const body = await parseRequestJson(init);
    const mediaType = (String(body.mediaType || 'photo') as PostItem['mediaType']);
    if (user.role !== 'admitter') {
      if (mediaType === 'photo' && !access.canUploadPhotos) {
        return jsonResponse({ error: 'एडमिटर ने आपकी फ़ोटो अपलोड अनुमति बंद रखी है।' }, 403);
      }
      if ((mediaType === 'video' || mediaType === 'audio') && !access.canUploadVideoAudio) {
        return jsonResponse({ error: 'एडमिटर ने आपकी वीडियो/ऑडियो अपलोड अनुमति बंद रखी है।' }, 403);
      }
    }
    const caption = String(body.caption || '').trim().slice(0, 2000);
    const mediaUrl = stripInternalMediaSignature(String(body.mediaUrl || ''));
    const coverUrl = stripInternalMediaSignature(String(body.coverUrl || ''));
    if (mediaType !== 'text') {
      if (!mediaUrl) {
        return jsonResponse({ error: 'मीडिया फ़ाइल या लिंक आवश्यक है।' }, 400);
      }
      const mediaCheck = validateMediaUrlForType(mediaType, mediaUrl);
      if (!mediaCheck.ok) {
        return jsonResponse({ error: mediaCheck.error }, 400);
      }
    }
    if (coverUrl) {
      const coverCheck = validateMediaUrlForType('photo', coverUrl);
      if (!coverCheck.ok) {
        return jsonResponse({ error: 'कवर फोटो के लिए केवल इमेज फ़ाइल या लिंक चुनें।' }, 400);
      }
    }
    const cgCat = String(body.chhattisgarhCategory || 'सामान्य').slice(0, 80);
    const hashtags = Array.from(new Set(caption.match(/#[\p{L}\p{N}_]+/gu) || [])).slice(0, 12);
    const now = Date.now();
    const status: PostItem['status'] =
      user.role === 'admitter' || !store.appSettings.requirePostApproval ? 'active' : 'pending_approval';

    const newPost: StoredStaticPost = {
      id: makeId('post'),
      authorId: user.uid,
      authorName: user.displayName,
      authorUsername: user.username,
      authorAvatar: user.avatarUrl,
      mediaType,
      mediaUrl,
      coverUrl,
      caption,
      album: mediaType === 'photo' || mediaType === 'video' ? String(body.album || 'खास यादें') : '',
      playlist: mediaType === 'audio' ? String(body.playlist || 'सुआ अउ ददरिया') : '',
      chhattisgarhCategory: cgCat,
      hashtags,
      isCloudGallery: Boolean(body.isCloudGallery),
      isFullSize: true,
      fileSizeBytes: coerceNonNegativeInt(body.fileSizeBytes),
      likes: [],
      likesCount: 0,
      comments: [],
      commentsCount: 0,
      sharesCount: 0,
      isFeatured: cgCat !== 'सामान्य' || user.role === 'admitter',
      status,
      createdAtMs: now,
      updatedAtMs: now,
    };
    store.posts.unshift(newPost);
    user.postsCount += 1;
    saveStore(store);
    emitStaticEvent('feed_updated', { reason: 'new_post', postId: newPost.id });
    return jsonResponse({ post: serializePost(newPost, user.uid) });
  }

  const postMatch = pathname.match(/^\/api\/posts\/([^/]+)(?:\/(like|comments|share|qr)(?:\/([^/]+))?)?$/);
  if (postMatch) {
    const [, postId, subRoute, subId] = postMatch;
    const { user, err } = requireCaller();
    if (err || !user) return err!;
    const post = store.posts.find((p) => p.id === postId);
    if (!post) return jsonResponse({ error: 'पोस्ट नहीं मिली।' }, 404);

    if (!subRoute && method === 'PATCH') {
      const isOwner = post.authorId === user.uid;
      if (user.role !== 'admitter' && !isOwner) {
        return jsonResponse({ error: 'केवल एडमिटर या पोस्ट स्वामी ही इसे बदल सकते हैं।' }, 403);
      }
      const body = await parseRequestJson(init);
      if (typeof body.status === 'string') {
        if (body.status !== 'active' && body.status !== 'removed') {
          return jsonResponse({ error: 'अमान्य स्थिति मान।' }, 400);
        }
        if (user.role !== 'admitter' && post.status === 'pending_approval') {
          return jsonResponse({ error: 'स्वीकृति प्रतीक्षारत पोस्ट को स्वयं सक्रिय नहीं किया जा सकता।' }, 403);
        }
        post.status = body.status;
      }
      if (typeof body.caption === 'string') {
        post.caption = body.caption.trim().slice(0, 2000);
        post.hashtags = Array.from(
          new Set((post.caption.match(/#[\p{L}\p{N}_]+/gu) || []).map((t) => t.slice(0, 60)))
        ).slice(0, 12);
      }
      if (typeof body.album === 'string') {
        post.album = body.album.trim().slice(0, 60) || 'सामान्य';
      }
      if (typeof body.playlist === 'string') {
        post.playlist = body.playlist.trim().slice(0, 80);
      }
      if (typeof body.chhattisgarhCategory === 'string') {
        post.chhattisgarhCategory = body.chhattisgarhCategory.trim().slice(0, 60) || 'सामान्य';
      }
      post.updatedAtMs = Date.now();
      saveStore(store);
      emitStaticEvent('feed_updated', { reason: 'post_updated', postId });
      return jsonResponse({ ok: true, post: serializePost(post, user.uid) });
    }

    if (!subRoute && method === 'DELETE') {
      if (user.role !== 'admitter' && post.authorId !== user.uid) {
        return jsonResponse({ error: 'केवल एडमिटर या पोस्ट स्वामी (Owner) ही इसे डिलीट कर सकते हैं।' }, 403);
      }
      store.posts = store.posts.filter((p) => p.id !== postId);
      saveStore(store);
      const mRef = parseVirtualMediaRef(post.mediaUrl);
      if (mRef?.scheme === 'hs-local') void deleteLocalMediaBlob(mRef.mediaId);
      const cRef = parseVirtualMediaRef(post.coverUrl);
      if (cRef?.scheme === 'hs-local') void deleteLocalMediaBlob(cRef.mediaId);
      emitStaticEvent('feed_updated', { reason: 'post_deleted', postId });
      return jsonResponse({ ok: true });
    }

    if (subRoute === 'like' && method === 'POST') {
      const idx = post.likes.indexOf(user.uid);
      if (idx === -1) post.likes.push(user.uid);
      else post.likes.splice(idx, 1);
      saveStore(store);
      return jsonResponse({ liked: idx === -1, likesCount: post.likes.length });
    }

    if (subRoute === 'comments' && method === 'GET') {
      return jsonResponse({ comments: post.comments.slice().sort((a, b) => b.createdAtMs - a.createdAtMs) });
    }

    if (subRoute === 'comments' && method === 'POST') {
      const body = await parseRequestJson(init);
      const text = String(body.text || '').trim().slice(0, 500);
      if (!text) return jsonResponse({ error: 'कमेंट खाली नहीं हो सकता।' }, 400);
      const cmt: PostComment = {
        id: makeId('cmt'),
        postId: post.id,
        authorId: user.uid,
        authorName: user.displayName,
        authorAvatar: resolveAssetUrl(user.avatarUrl),
        text,
        createdAtMs: Date.now(),
      };
      post.comments.push(cmt);
      saveStore(store);
      return jsonResponse({ comment: cmt, commentsCount: post.comments.length });
    }

    if (subRoute === 'comments' && subId && method === 'DELETE') {
      const targetComment = post.comments.find((c) => c.id === subId);
      if (!targetComment) {
        return jsonResponse({ error: 'कमेंट नहीं मिला।' }, 404);
      }
      if (user.role !== 'admitter' && targetComment.authorId !== user.uid && post.authorId !== user.uid) {
        return jsonResponse({ error: 'कमेंट हटाने की अनुमति नहीं है।' }, 403);
      }
      post.comments = post.comments.filter((c) => c.id !== subId);
      saveStore(store);
      return jsonResponse({ ok: true, commentsCount: post.comments.length });
    }

    if (subRoute === 'share' && method === 'POST') {
      post.sharesCount += 1;
      saveStore(store);
      return jsonResponse({ sharesCount: post.sharesCount });
    }

    if (subRoute === 'qr' && method === 'GET') {
      const shareUrl = `${window.location.origin}${window.location.pathname}?photo=${encodeURIComponent(post.id)}&qrSig=static`;
      const qrDataUrl = await QRCode.toDataURL(shareUrl, { width: 320, margin: 2 });
      return jsonResponse({ shareUrl, qrDataUrl, post: serializePost(post, user.uid) });
    }
  }

  const qrPhotoMatch = pathname.match(/^\/api\/qr-photo\/([^/]+)$/);
  if (qrPhotoMatch && method === 'GET') {
    const post = store.posts.find((p) => p.id === qrPhotoMatch[1] && p.status === 'active');
    if (!post) return jsonResponse({ error: 'यह फ़ोटो उपलब्ध नहीं है।' }, 404);
    return jsonResponse({ post: serializePost(post, '') });
  }

  if (pathname === '/api/stories' && method === 'POST') {
    const { user, err } = requireCaller();
    if (err || !user) return err!;
    const body = await parseRequestJson(init);
    const storyMediaType = (body.mediaType === 'video' ? 'video' : 'photo') as 'photo' | 'video';
    const mediaUrl = stripInternalMediaSignature(String(body.mediaUrl || ''));
    if (!mediaUrl) {
      return jsonResponse({ error: 'स्टोरी मीडिया आवश्यक है।' }, 400);
    }
    const check = validateMediaUrlForType(storyMediaType, mediaUrl);
    if (!check.ok) {
      return jsonResponse({ error: check.error }, 400);
    }
    const now = Date.now();
    const story = {
      id: makeId('st'),
      authorId: user.uid,
      authorName: user.displayName,
      authorAvatar: user.avatarUrl,
      mediaType: storyMediaType,
      mediaUrl,
      caption: String(body.caption || '').slice(0, 250),
      views: [],
      reactions: [],
      createdAtMs: now,
      expiresAtMs: now + 24 * 60 * 60 * 1000,
    };
    store.stories.unshift(story);
    saveStore(store);
    return jsonResponse({ story });
  }

  const storyMatch = pathname.match(/^\/api\/stories\/([^/]+)(?:\/(view|react))?$/);
  if (storyMatch) {
    const [, storyId, action] = storyMatch;
    const { user, err } = requireCaller();
    if (err || !user) return err!;
    if (!action && method === 'DELETE') {
      const targetStory = store.stories.find((s) => s.id === storyId);
      if (!targetStory) return jsonResponse({ error: 'स्टोरी नहीं मिली।' }, 404);
      if (user.role !== 'admitter' && targetStory.authorId !== user.uid) {
        return jsonResponse({ error: 'यह स्टोरी हटाने का अधिकार नहीं है।' }, 403);
      }
      store.stories = store.stories.filter((s) => s.id !== storyId);
      saveStore(store);
      const sRef = parseVirtualMediaRef(targetStory.mediaUrl);
      if (sRef?.scheme === 'hs-local') void deleteLocalMediaBlob(sRef.mediaId);
      return jsonResponse({ ok: true });
    }
    const story = store.stories.find((s) => s.id === storyId);
    if (!story) return jsonResponse({ error: 'स्टोरी नहीं मिली।' }, 404);
    if (action === 'view') {
      if (!story.views.some((v) => v.uid === user.uid)) {
        story.views.push({
          uid: user.uid,
          viewerName: user.displayName,
          viewerAvatar: user.avatarUrl,
          viewedAtMs: Date.now(),
        });
        saveStore(store);
      }
      return jsonResponse({ views: story.views, reactions: story.reactions });
    }
    if (action === 'react') {
      const body = await parseRequestJson(init);
      story.reactions.push({
        uid: user.uid,
        reactorName: user.displayName,
        reactorAvatar: user.avatarUrl,
        emoji: String(body.emoji || '❤️'),
        createdAtMs: Date.now(),
      });
      saveStore(store);
      return jsonResponse({ ok: true });
    }
  }

  if (pathname === '/api/playlists' && method === 'POST') {
    const { user, err } = requireCaller();
    if (err || !user) return err!;
    const body = await parseRequestJson(init);
    const title = String(body.title || '').trim().slice(0, 80);
    if (!title) {
      return jsonResponse({ error: 'प्लेलिस्ट का नाम आवश्यक है।' }, 400);
    }
    const playlist: PlaylistItem = {
      id: makeId('pl'),
      ownerId: user.uid,
      ownerName: user.displayName,
      title,
      category: 'छत्तीसगढ़ी संगीत',
      description: String(body.description || '').trim().slice(0, 300),
      createdAtMs: Date.now(),
    };
    store.playlists.push(playlist);
    saveStore(store);
    return jsonResponse({ playlist });
  }

  if (pathname === '/api/links' && method === 'POST') {
    const { user, err } = requireCaller();
    if (err || !user) return err!;
    const body = await parseRequestJson(init);
    const title = String(body.title || '').trim().slice(0, 120);
    const url = String(body.url || '').trim().slice(0, 1000);
    let isSafeUrl = false;
    try {
      const parsed = new URL(url);
      isSafeUrl = parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      isSafeUrl = false;
    }
    if (!title || !isSafeUrl) {
      return jsonResponse({ error: 'कृपया मान्य शीर्षक और http/https लिंक दर्ज करें।' }, 400);
    }
    const link: LinkMemoryItem = {
      id: makeId('lnk'),
      ownerId: user.uid,
      ownerName: user.displayName,
      ownerAvatar: user.avatarUrl,
      title,
      url,
      category: String(body.category || 'यादगार लिंक').trim().slice(0, 60),
      description: String(body.description || '').trim().slice(0, 400),
      status: user.role === 'admitter' ? 'active' : 'pending_approval',
      createdAtMs: Date.now(),
    };
    store.linkMemories.unshift(link);
    saveStore(store);
    return jsonResponse({ link });
  }

  const linkDelMatch = pathname.match(/^\/api\/links\/([^/]+)$/);
  if (linkDelMatch && method === 'DELETE') {
    const { user, err } = requireCaller();
    if (err || !user) return err!;
    const targetLink = store.linkMemories.find((l) => l.id === linkDelMatch[1]);
    if (!targetLink) return jsonResponse({ error: 'लिंक नहीं मिला।' }, 404);
    if (user.role !== 'admitter' && targetLink.ownerId !== user.uid) {
      return jsonResponse({ error: 'यह लिंक हटाने का अधिकार नहीं है।' }, 403);
    }
    store.linkMemories = store.linkMemories.filter((l) => l.id !== linkDelMatch[1]);
    saveStore(store);
    return jsonResponse({ ok: true });
  }

  if (pathname === '/api/private-media' && method === 'GET') {
    const { user, err } = requireCaller();
    if (err || !user) return err!;
    return jsonResponse({
      myItems: store.privateMedia.filter((m) => m.ownerId === user.uid),
      sharedItems: store.privateMedia.filter((m) => m.ownerId !== user.uid && m.allowedViewerUids.includes(user.uid)),
    });
  }

  const privPermMatch = pathname.match(/^\/api\/private-media\/([^/]+)\/permissions$/);
  if (privPermMatch && method === 'PATCH') {
    const { user, err } = requireCaller();
    if (err || !user) return err!;
    const item = store.privateMedia.find((m) => m.id === privPermMatch[1]);
    if (!item) return jsonResponse({ error: 'नहीं मिला।' }, 404);
    if (item.ownerId !== user.uid && user.role !== 'admitter') {
      return jsonResponse({ error: 'केवल स्वामी या एडमिटर अनुमति बदल सकते हैं।' }, 403);
    }
    const body = await parseRequestJson(init);
    item.allowedViewerUids = Array.isArray(body.allowedViewerUids)
      ? body.allowedViewerUids.filter((x): x is string => typeof x === 'string')
      : [];
    item.updatedAtMs = Date.now();
    saveStore(store);
    return jsonResponse({ ok: true });
  }

  const privDelMatch = pathname.match(/^\/api\/private-media\/([^/]+)$/);
  if (privDelMatch && method === 'DELETE') {
    const { user, err } = requireCaller();
    if (err || !user) return err!;
    const item = store.privateMedia.find((m) => m.id === privDelMatch[1]);
    if (!item) return jsonResponse({ error: 'नहीं मिला।' }, 404);
    if (user.role !== 'admitter' && item.ownerId !== user.uid) {
      return jsonResponse({ error: 'हटाने का अधिकार नहीं है।' }, 403);
    }
    store.privateMedia = store.privateMedia.filter((m) => m.id !== privDelMatch[1]);
    saveStore(store);
    const pRef = parseVirtualMediaRef(item.mediaUrl);
    if (pRef?.scheme === 'hs-local') void deleteLocalMediaBlob(pRef.mediaId);
    return jsonResponse({ ok: true });
  }

  const followMatch = pathname.match(/^\/api\/social\/follow\/([^/]+)$/);
  if (followMatch && method === 'POST') {
    const { user, err } = requireCaller();
    if (err || !user) return err!;
    const target = store.users.find((u) => u.uid === followMatch[1]);
    if (!target || target.uid === user.uid) return jsonResponse({ error: 'अमान्य यूजर।' }, 400);
    const idx = store.follows.findIndex((f) => f.followerId === user.uid && f.targetId === target.uid);
    if (idx >= 0) {
      store.follows.splice(idx, 1);
      user.followingCount = Math.max(0, user.followingCount - 1);
      target.followersCount = Math.max(0, target.followersCount - 1);
    } else {
      store.follows.push({
        followerId: user.uid,
        targetId: target.uid,
        followerName: user.displayName,
        followerAvatar: user.avatarUrl,
        targetName: target.displayName,
        targetAvatar: target.avatarUrl,
        createdAtMs: Date.now(),
      });
      user.followingCount += 1;
      target.followersCount += 1;
    }
    saveStore(store);
    return jsonResponse({ following: idx === -1 });
  }

  const frMatch = pathname.match(/^\/api\/social\/friend-request\/([^/]+)(?:\/(respond))?$/);
  if (frMatch && method === 'POST') {
    const { user, err } = requireCaller();
    if (err || !user) return err!;
    const [, otherUid, respond] = frMatch;
    if (respond) {
      const body = await parseRequestJson(init);
      const reqItem = store.friendRequests.find((r) => r.fromUid === otherUid && r.toUid === user.uid);
      if (reqItem) {
        const accepted = body.status === 'accepted' || Boolean(body.accept);
        reqItem.status = accepted ? 'accepted' : 'rejected';
        reqItem.updatedAtMs = Date.now();
        saveStore(store);
      }
      return jsonResponse({ ok: true });
    }
    const target = store.users.find((u) => u.uid === otherUid);
    if (!target || target.uid === user.uid) return jsonResponse({ error: 'अमान्य यूजर।' }, 400);
    const existing = store.friendRequests.find(
      (r) =>
        (r.fromUid === user.uid && r.toUid === target.uid) ||
        (r.fromUid === target.uid && r.toUid === user.uid)
    );
    if (existing) {
      return jsonResponse({ ok: true, request: existing });
    }
    store.friendRequests.push({
      fromUid: user.uid,
      toUid: target.uid,
      fromName: user.displayName,
      fromAvatar: user.avatarUrl,
      toName: target.displayName,
      toAvatar: target.avatarUrl,
      status: 'pending',
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    });
    saveStore(store);
    return jsonResponse({ ok: true });
  }

  if (pathname === '/api/notifications/read-all' && method === 'POST') {
    const { user, err } = requireCaller();
    if (err || !user) return err!;
    for (const n of store.notifications) {
      if (n.recipientId === user.uid) n.read = true;
    }
    saveStore(store);
    return jsonResponse({ ok: true });
  }

  if (pathname === '/api/reports' && method === 'POST') {
    const { user, err } = requireCaller();
    if (err || !user) return err!;
    const body = await parseRequestJson(init);
    const targetId = String(body.targetId || '').trim().slice(0, 128);
    const reason = String(body.reason || '').trim().slice(0, 300);
    if (!targetId || !reason) {
      return jsonResponse({ error: 'रिपोर्ट का कारण लिखें।' }, 400);
    }
    store.reports.unshift({
      id: makeId('rep'),
      reporterId: user.uid,
      reporterName: user.displayName,
      targetType: body.targetType === 'user' ? 'user' : 'post',
      targetId,
      reason,
      status: 'open',
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    });
    saveStore(store);
    return jsonResponse({ ok: true });
  }

  // ===== ADMITTER ENDPOINTS =====
  if (pathname.startsWith('/api/admitter/')) {
    const { user: caller, err } = requireCaller();
    if (err || !caller) return err!;
    if (caller.role !== 'admitter') {
      return jsonResponse({ error: 'यह अधिकार केवल एडमिटर के पास है।' }, 403);
    }

    if (pathname === '/api/admitter/dashboard' && method === 'GET') {
      return jsonResponse({
        admitter: serializeUser(caller, true),
        appSettings: store.appSettings,
        securityLogs: store.securityLogs.slice(0, 80),
        admissionRequests: store.admissionRequests,
        users: store.users.map((u) => serializeUser(u, true)),
        pendingPosts: store.posts.filter((p) => p.status === 'pending_approval').map((p) => serializePost(p, caller.uid)),
        posts: store.posts.map((p) => serializePost(p, caller.uid)),
        pendingLinks: store.linkMemories.filter((l) => l.status === 'pending_approval'),
        reports: store.reports,
      });
    }

    if (pathname === '/api/admitter/settings' && method === 'PATCH') {
      const body = await parseRequestJson(init);
      store.appSettings = sanitizeAppSettingsPatch({ ...body, updatedBy: caller.displayName }, store.appSettings);
      addSecurityLog(store, caller, 'settings_update', 'ऐप सेटिंग्स व बैकग्राउंड', `बैकग्राउंड: ${store.appSettings.backgroundPreset}`);
      saveStore(store);
      emitStaticEvent('settings_updated', { appSettings: store.appSettings });
      emitStaticEvent('feed_updated', { reason: 'settings_updated' });
      return jsonResponse({ appSettings: store.appSettings });
    }

    if (pathname === '/api/admitter/clear-gallery' && method === 'POST') {
      const body = await parseRequestJson(init);
      const includeTextPosts = Boolean(body.includeTextPosts);
      const includeStories = body.includeStories !== false;
      const toRemove = store.posts.filter(
        (p) => includeTextPosts || p.mediaType === 'photo' || p.mediaType === 'video' || p.mediaType === 'audio'
      );
      const removeIds = new Set(toRemove.map((p) => p.id));
      for (const p of toRemove) {
        const mRef = parseVirtualMediaRef(p.mediaUrl);
        if (mRef?.scheme === 'hs-local') void deleteLocalMediaBlob(mRef.mediaId);
        const cRef = parseVirtualMediaRef(p.coverUrl);
        if (cRef?.scheme === 'hs-local') void deleteLocalMediaBlob(cRef.mediaId);
      }
      store.posts = store.posts.filter((p) => !removeIds.has(p.id));
      let deletedStoriesCount = 0;
      if (includeStories) {
        deletedStoriesCount = store.stories.length;
        for (const s of store.stories) {
          const sRef = parseVirtualMediaRef(s.mediaUrl);
          if (sRef?.scheme === 'hs-local') void deleteLocalMediaBlob(sRef.mediaId);
        }
        store.stories = [];
      }
      store.appSettings = sanitizeAppSettingsPatch(
        { hideBundledSeeds: true, updatedBy: caller.displayName },
        store.appSettings
      );
      addSecurityLog(
        store,
        caller,
        'post_moderate',
        'गैलरी खाली की गई',
        `${toRemove.length} पोस्ट व ${deletedStoriesCount} स्टोरी हटाई गईं`
      );
      saveStore(store);
      emitStaticEvent('settings_updated', { appSettings: store.appSettings });
      emitStaticEvent('feed_updated', { reason: 'gallery_cleared' });
      return jsonResponse({
        ok: true,
        deletedPostsCount: toRemove.length,
        deletedStoriesCount,
        appSettings: store.appSettings,
      });
    }

    if (pathname === '/api/admitter/background-upload' && method === 'POST') {
      const form = init?.body as FormData | undefined;
      const file = form?.get('file');
      if (!(file instanceof Blob)) {
        return jsonResponse({ error: 'कृपया बैकग्राउंड इमेज चुनें।' }, 400);
      }
      const fname = file instanceof File ? file.name : 'background.jpg';
      const uploaded = await staticUploadMedia(file, fname, 'background');
      store.appSettings = sanitizeAppSettingsPatch(
        { customBackgroundUrl: uploaded.url, backgroundPreset: 'custom_image', updatedBy: caller.displayName },
        store.appSettings
      );
      saveStore(store);
      emitStaticEvent('settings_updated', { appSettings: store.appSettings });
      return jsonResponse({ appSettings: store.appSettings, url: uploaded.url });
    }

    if (pathname === '/api/admitter/credentials' && method === 'POST') {
      const body = await parseRequestJson(init);
      const mobile = normalizeMobile(String(body.mobile || caller.mobile || ''));
      const displayName = String(body.displayName || '').trim();
      const newPassword = String(body.newPassword || '');
      if (displayName) caller.displayName = displayName.slice(0, 80);
      if (mobile.length >= 8) caller.mobile = mobile;
      if (newPassword.length >= 6) {
        const { salt, hash } = await hashPassword(newPassword);
        store.admitterAuth = {
          mobile: caller.mobile || mobile,
          passwordSalt: salt,
          passwordHash: hash,
          claimedAtMs: Date.now(),
        };
      }
      saveStore(store);
      return jsonResponse({ ok: true, user: serializeUser(caller, true) });
    }

    if (pathname === '/api/admitter/approve-user' && method === 'POST') {
      const body = await parseRequestJson(init);
      const target = store.users.find((u) => u.uid === body.uid && u.role !== 'admitter');
      if (!target) return jsonResponse({ error: 'यूजर नहीं मिला।' }, 404);
      const approve = Boolean(body.approve);
      const now = Date.now();
      target.isApproved = approve;
      target.approvedBy = approve ? caller.uid : '';
      target.approvedAt = approve ? now : null;
      target.updatedAtMs = now;
      target.permissions = normalizePermissions(
        body.permissions as Partial<UserPermissions> | undefined,
        approve ? DEFAULT_USER_PERMISSIONS : RESTRICTED_USER_PERMISSIONS
      );
      const reqItem = store.admissionRequests.find((r) => r.uid === target.uid);
      if (reqItem) {
        reqItem.status = approve ? 'approved' : 'rejected';
        reqItem.permissions = { ...target.permissions };
        reqItem.updatedAtMs = now;
      }
      addNotification(
        store,
        target.uid,
        caller,
        'system',
        approve ? 'आपका एडमिशन स्वीकृत हो गया है! अब आप ऐप उपयोग कर सकते हैं।' : 'आपका एडमिशन अभी रोका गया है।'
      );
      addSecurityLog(store, caller, approve ? 'admit' : 'revoke', target.displayName, approve ? 'एडमिशन स्वीकृत' : 'एडमिशन रोका गया');
      saveStore(store);
      emitStaticEvent('user_status_changed', { uid: target.uid, isApproved: target.isApproved, isBlocked: target.isBlocked }, target.uid);
      return jsonResponse({ user: serializeUser(target, true) });
    }

    if (pathname === '/api/admitter/block-user' && method === 'POST') {
      const body = await parseRequestJson(init);
      const target = store.users.find((u) => u.uid === body.uid && u.role !== 'admitter');
      if (!target) return jsonResponse({ error: 'यूजर नहीं मिला।' }, 404);
      const nextBlocked = Boolean(body.isBlocked);
      target.isBlocked = nextBlocked;
      target.blockedReason = nextBlocked
        ? String(body.reason || '').trim() || 'आपका खाता एडमिटर द्वारा ब्लॉक किया गया है।'
        : '';
      target.blockedAt = nextBlocked ? Date.now() : null;
      if (nextBlocked) target.sessionVersion = (target.sessionVersion || 1) + 1;
      addSecurityLog(store, caller, nextBlocked ? 'block' : 'unblock', target.displayName, nextBlocked ? 'सदस्य ब्लॉक' : 'सदस्य अनब्लॉक');
      saveStore(store);
      emitStaticEvent(
        'user_status_changed',
        { uid: target.uid, isApproved: target.isApproved, isBlocked: target.isBlocked, blockedReason: target.blockedReason },
        target.uid
      );
      return jsonResponse({ user: serializeUser(target, true) });
    }

    if (pathname === '/api/admitter/reset-user-password' && method === 'POST') {
      const body = await parseRequestJson(init);
      const target = store.users.find((u) => u.uid === body.uid && u.role !== 'admitter');
      if (!target) return jsonResponse({ error: 'यूजर नहीं मिला।' }, 404);
      const newPassword = String(body.newPassword || '');
      if (newPassword.length < 6) return jsonResponse({ error: 'पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।' }, 400);
      const { salt, hash } = await hashPassword(newPassword);
      target.passwordSalt = salt;
      target.passwordHash = hash;
      target.sessionVersion = (target.sessionVersion || 1) + 1;
      saveStore(store);
      return jsonResponse({ ok: true });
    }

    const delUserMatch = pathname.match(/^\/api\/admitter\/users\/([^/]+)$/);
    if (delUserMatch && method === 'DELETE') {
      const uid = delUserMatch[1];
      store.users = store.users.filter((u) => u.uid !== uid || u.role === 'admitter');
      store.admissionRequests = store.admissionRequests.filter((r) => r.uid !== uid);
      saveStore(store);
      return jsonResponse({ ok: true });
    }

    if (pathname === '/api/admitter/approve-post' && method === 'POST') {
      const body = await parseRequestJson(init);
      const post = store.posts.find((p) => p.id === body.postId);
      if (!post) return jsonResponse({ error: 'पोस्ट नहीं मिली।' }, 404);
      post.status = body.status === 'active' ? 'active' : 'removed';
      saveStore(store);
      emitStaticEvent('feed_updated', { reason: 'post_moderated', postId: post.id });
      return jsonResponse({ post: serializePost(post, caller.uid) });
    }

    if (pathname === '/api/admitter/approve-link' && method === 'POST') {
      const body = await parseRequestJson(init);
      if (body.approve) {
        const l = store.linkMemories.find((x) => x.id === body.linkId);
        if (l) l.status = 'active';
      } else {
        store.linkMemories = store.linkMemories.filter((x) => x.id !== body.linkId);
      }
      saveStore(store);
      return jsonResponse({ ok: true });
    }

    if (pathname === '/api/admitter/resolve-report' && method === 'POST') {
      const body = await parseRequestJson(init);
      const rep = store.reports.find((r) => r.id === body.reportId);
      if (rep) {
        rep.status = body.status === 'resolved' ? 'resolved' : 'dismissed';
        if (body.removeTarget && rep.targetType === 'post') {
          const p = store.posts.find((x) => x.id === rep.targetId);
          if (p) p.status = 'removed';
        }
        saveStore(store);
      }
      return jsonResponse({ ok: true });
    }
  }

  return jsonResponse({ error: 'API मार्ग उपलब्ध नहीं है।' }, 404);
}

export async function staticUploadMedia(
  file: File | Blob,
  filename: string,
  purpose: 'media' | 'avatar' | 'background' = 'media'
): Promise<{ url: string; signedUrl: string; size: number }> {
  const maxDim = purpose === 'avatar' ? 600 : purpose === 'background' ? 1440 : 1600;
  const optimized = await optimizeImageFileForUpload(file, filename, {
    maxDimension: maxDim,
    quality: 0.85,
  });

  if (optimized.blob.size > MAX_CLOUD_MEDIA_BYTES) {
    throw new Error(
      'ऑफलाइन/स्टैटिक मोड में अधिकतम 50 MB तक की फ़ाइल सहेजी जा सकती है। बड़ी फ़ाइलों के लिए पब्लिक URL लिंक का उपयोग करें।'
    );
  }

  const localId = makeId('lm');
  const ext = inferSafeExtension(optimized.filename, optimized.mimeType);
  try {
    await saveLocalMediaBlob(localId, optimized.blob, optimized.filename, optimized.mimeType);
    const virtualUrl = makeLocalMediaUrl('media', localId, ext);
    return {
      url: virtualUrl,
      signedUrl: virtualUrl,
      size: optimized.blob.size || filename.length,
    };
  } catch {
    if (optimized.blob.size > 220 * 1024) {
      throw new Error(
        'ब्राउज़र के IndexedDB स्टोरेज में त्रुटि हुई (Private Mode या स्टोरेज भरा हो सकता है)। कृपया सामान्य ब्राउज़र मोड में उपयोग करें।'
      );
    }
    const dataUrl = await readFileAsDataUrl(optimized.blob);
    return { url: dataUrl, signedUrl: dataUrl, size: optimized.blob.size || filename.length };
  }
}

export async function staticUploadPrivateMedia(
  file: File | Blob,
  mediaId: string,
  title: string,
  caption: string,
  authToken: string
): Promise<{ item: PrivateMediaItem }> {
  const store = loadStore();
  const caller = getCallerFromHeaders(store, { Authorization: `Bearer ${authToken}` });
  if (!caller) throw new Error('अपलोड करने के लिए लॉगिन आवश्यक है।');

  const rawName = file instanceof File ? file.name : `${mediaId || 'private'}`;
  const optimized = await optimizeImageFileForUpload(file, rawName, {
    maxDimension: 1600,
    quality: 0.86,
  });
  if (optimized.blob.size > MAX_CLOUD_MEDIA_BYTES) {
    throw new Error(
      'ऑफलाइन मोड में 50 MB से बड़ी निजी फ़ाइल सहेजी नहीं जा सकती। कृपया छोटी फ़ाइल चुनें।'
    );
  }

  const id = mediaId || makeId('prv');
  const localId = makeId('lpv');
  const ext = inferSafeExtension(optimized.filename, optimized.mimeType);

  let storedUrl = '';
  try {
    await saveLocalMediaBlob(localId, optimized.blob, optimized.filename, optimized.mimeType);
    storedUrl = makeLocalMediaUrl('private', localId, ext);
  } catch {
    if (optimized.blob.size > 220 * 1024) {
      throw new Error(
        'ब्राउज़र के IndexedDB स्टोरेज में त्रुटि हुई। कृपया सामान्य ब्राउज़र मोड में उपयोग करें।'
      );
    }
    storedUrl = await readFileAsDataUrl(optimized.blob);
  }

  const item: PrivateMediaItem = {
    id,
    ownerId: caller.uid,
    ownerName: caller.displayName,
    mediaType:
      optimized.mimeType.startsWith('video/') ||
      ['.mp4', '.webm', '.mov', '.mkv', '.avi', '.m4v'].includes(ext)
        ? 'video'
        : 'photo',
    mediaUrl: storedUrl,
    title: title || 'निजी याद',
    caption: caption || '',
    allowedViewerUids: [],
    createdAtMs: Date.now(),
    updatedAtMs: Date.now(),
  };
  store.privateMedia.unshift(item);
  saveStore(store);
  return { item };
}

export function subscribeStaticEvents(
  token: string | null,
  handlers: {
    onConnected?: (payload: { appSettings?: AppSettings }) => void;
    onSettingsUpdated?: (appSettings: AppSettings) => void;
    onUserStatusChanged?: (payload: {
      uid: string;
      isApproved: boolean;
      isBlocked: boolean;
      blockedReason?: string;
    }) => void;
    onFeedUpdated?: (payload: { reason?: string; postId?: string }) => void;
  }
): () => void {
  const store = loadStore();
  const callerUid = token ? decodeToken(token)?.uid || null : null;
  ensureBroadcastChannel();

  const listener = (event: string, data: unknown, targetUid?: string) => {
    if (targetUid && targetUid !== callerUid) return;
    if (event === 'settings_updated') {
      const parsed = data as { appSettings?: AppSettings };
      if (parsed?.appSettings) handlers.onSettingsUpdated?.(parsed.appSettings);
    } else if (event === 'user_status_changed') {
      handlers.onUserStatusChanged?.(
        data as { uid: string; isApproved: boolean; isBlocked: boolean; blockedReason?: string }
      );
    } else if (event === 'feed_updated') {
      handlers.onFeedUpdated?.(data as { reason?: string; postId?: string });
    }
  };

  localSubscribers.add(listener);
  queueMicrotask(() => {
    handlers.onConnected?.({ appSettings: store.appSettings });
  });

  return () => {
    localSubscribers.delete(listener);
  };
}

export function isStaticHostMode(): boolean {
  return staticHostActive;
}

export async function ensureStaticHostBridgeIfNeeded(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (staticHostActive) return true;
  if (probePromise) return probePromise;

  probePromise = (async () => {
    const hostname = window.location.hostname.toLowerCase();
    const isKnownStaticHost =
      window.location.protocol === 'file:' ||
      hostname.endsWith('.github.io');

    if (!isKnownStaticHost) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 1600);
        const healthUrl = new URL('api/health', window.location.href).href;
        const resp = await window.fetch(healthUrl, {
          cache: 'no-store',
          signal: controller.signal,
        });
        clearTimeout(timer);
        const contentType = resp.headers.get('content-type') || '';
        if (resp.ok && contentType.includes('application/json')) {
          const data = (await resp.json().catch(() => null)) as { ok?: boolean; app?: string } | null;
          if (data?.ok === true && data?.app === 'Hamar Surta') {
            return false;
          }
        }
      } catch {
        // No live backend reachable (e.g. GitHub Pages static host)
      }
    }

    staticHostActive = true;
    const nativeFetch = window.fetch.bind(window);
    window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (urlStr.includes('/api/') || urlStr.startsWith('api/')) {
        return handleStaticFetch(input, init);
      }
      return nativeFetch(input, init);
    };
    return true;
  })();

  return probePromise;
}
