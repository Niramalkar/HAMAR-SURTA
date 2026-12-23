import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import multer from 'multer';
import QRCode from 'qrcode';
import { fileURLToPath } from 'url';
import type { AppSettings, SecurityLogItem, UserPermissions } from './src/types.ts';
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_USER_PERMISSIONS,
  RESTRICTED_USER_PERMISSIONS,
  evaluateUserAccess,
  normalizePermissions,
  parseCookieValue,
  sanitizeAppSettingsPatch,
  stripInternalMediaSignature,
} from './src/utils/accessControl.ts';
import {
  coerceNonNegativeInt,
  validateMediaFileForType,
  validateMediaUrlForType,
} from './src/utils/mediaValidation.ts';
import { buildNssGalleryPosts } from './src/utils/nssGallerySeed.ts';
import { isEmailIdentifier, mobilesMatch } from './src/utils/authHelpers.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.resolve(__dirname, 'app_data');
const STORE_PATH = path.join(DATA_DIR, 'hamar_surta_store.json');
const SESSION_SECRET_PATH = path.join(DATA_DIR, '.session_secret');
const UPLOAD_ROOT = path.resolve(__dirname, 'uploads');
const PUBLIC_UPLOAD_DIR = path.join(UPLOAD_ROOT, 'public');
const PRIVATE_UPLOAD_DIR = path.join(UPLOAD_ROOT, 'private');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(PUBLIC_UPLOAD_DIR, { recursive: true });
fs.mkdirSync(PRIVATE_UPLOAD_DIR, { recursive: true });

function loadOrCreateSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16) {
    return process.env.SESSION_SECRET.trim();
  }
  try {
    if (fs.existsSync(SESSION_SECRET_PATH)) {
      const existing = fs.readFileSync(SESSION_SECRET_PATH, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(SESSION_SECRET_PATH, generated, { encoding: 'utf8', mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const SESSION_SECRET = loadOrCreateSessionSecret();
const ADMITTER_UID = 'admitter_primary';

const MIME_MAP: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.m4v': 'video/x-m4v',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
};

const ALLOWED_EXTENSIONS = new Set(Object.keys(MIME_MAP));

const SERVER_MIME_TO_EXT: Record<string, string> = {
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

function resolveSafeUploadExtension(originalname: string, mimetype: string): string | null {
  const extFromName = path.extname(originalname || '').toLowerCase();
  if (extFromName && ALLOWED_EXTENSIONS.has(extFromName)) {
    return extFromName;
  }
  const cleanMime = String(mimetype || '').split(';')[0].trim().toLowerCase();
  const extFromMime = SERVER_MIME_TO_EXT[cleanMime];
  if (extFromMime && ALLOWED_EXTENSIONS.has(extFromMime)) {
    return extFromMime;
  }
  if (cleanMime.startsWith('image/')) return '.jpg';
  if (cleanMime.startsWith('video/')) return '.mp4';
  if (cleanMime.startsWith('audio/')) return '.mp3';
  return null;
}

interface StoredUser {
  uid: string;
  displayName: string;
  username: string;
  mobile: string;
  bio: string;
  avatarUrl: string;
  city: string;
  role: 'admitter' | 'member';
  isArtist: boolean;
  artistSpecialty: string;
  isApproved: boolean;
  isBlocked: boolean;
  blockedReason?: string;
  blockedAt?: number | null;
  sessionVersion: number;
  permissions: UserPermissions;
  admissionNote: string;
  approvedBy: string;
  approvedAt: number | null;
  passwordSalt: string;
  passwordHash: string;
  followersCount: number;
  followingCount: number;
  postsCount: number;
  createdAtMs: number;
  updatedAtMs: number;
}

interface StoredPost {
  id: string;
  authorId: string;
  authorName: string;
  authorUsername: string;
  authorAvatar: string;
  mediaType: 'photo' | 'video' | 'audio' | 'text';
  mediaUrl: string;
  coverUrl: string;
  caption: string;
  album: string;
  playlist: string;
  chhattisgarhCategory: string;
  hashtags: string[];
  isCloudGallery: boolean;
  isFullSize: boolean;
  fileSizeBytes: number;
  likes: string[];
  comments: Array<{
    id: string;
    postId: string;
    authorId: string;
    authorName: string;
    authorAvatar: string;
    text: string;
    createdAtMs: number;
  }>;
  sharesCount: number;
  isFeatured: boolean;
  status: 'active' | 'pending_approval' | 'removed';
  createdAtMs: number;
  updatedAtMs: number;
}

interface StoredStory {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatar: string;
  mediaType: 'photo' | 'video';
  mediaUrl: string;
  caption: string;
  views: Array<{ uid: string; viewerName: string; viewerAvatar: string; viewedAtMs: number }>;
  reactions: Array<{ uid: string; reactorName: string; reactorAvatar: string; emoji: string; createdAtMs: number }>;
  createdAtMs: number;
  expiresAtMs: number;
}

interface StoredPrivateMedia {
  id: string;
  ownerId: string;
  ownerName: string;
  mediaType: 'photo' | 'video';
  mediaUrl: string;
  title: string;
  caption: string;
  allowedViewerUids: string[];
  createdAtMs: number;
  updatedAtMs: number;
}

interface StoredFollow {
  followerId: string;
  targetId: string;
  followerName: string;
  followerAvatar: string;
  targetName: string;
  targetAvatar: string;
  createdAtMs: number;
}

interface StoredFriendRequest {
  fromUid: string;
  toUid: string;
  fromName: string;
  fromAvatar: string;
  toName: string;
  toAvatar: string;
  status: 'pending' | 'accepted' | 'rejected';
  createdAtMs: number;
  updatedAtMs: number;
}

interface StoredNotification {
  id: string;
  recipientId: string;
  actorId: string;
  actorName: string;
  actorAvatar: string;
  type: 'like' | 'comment' | 'follow' | 'friend_request' | 'friend_accept' | 'story_reaction' | 'post_update' | 'system';
  message: string;
  targetPostId: string;
  read: boolean;
  createdAtMs: number;
}

interface StoredReport {
  id: string;
  reporterId: string;
  reporterName: string;
  targetType: 'post' | 'user';
  targetId: string;
  reason: string;
  status: 'open' | 'resolved' | 'dismissed';
  createdAtMs: number;
  updatedAtMs: number;
}

interface StoredPlaylist {
  id: string;
  ownerId: string;
  ownerName: string;
  title: string;
  category: string;
  description: string;
  createdAtMs: number;
}

interface StoredAdmissionRequest {
  uid: string;
  displayName: string;
  username: string;
  mobile: string;
  city: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  permissions: UserPermissions;
  createdAtMs: number;
  updatedAtMs: number;
}

interface StoredLinkMemory {
  id: string;
  ownerId: string;
  ownerName: string;
  ownerAvatar: string;
  title: string;
  url: string;
  category: string;
  description: string;
  status: 'active' | 'pending_approval';
  createdAtMs: number;
}

interface StoreSchema {
  admitterAuth: {
    mobile: string;
    passwordSalt: string;
    passwordHash: string;
    claimedAtMs: number;
  } | null;
  appSettings: AppSettings;
  curatedSeedVersion?: number;
  securityLogs: SecurityLogItem[];
  users: StoredUser[];
  posts: StoredPost[];
  stories: StoredStory[];
  privateMedia: StoredPrivateMedia[];
  follows: StoredFollow[];
  friendRequests: StoredFriendRequest[];
  notifications: StoredNotification[];
  reports: StoredReport[];
  playlists: StoredPlaylist[];
  admissionRequests: StoredAdmissionRequest[];
  linkMemories: StoredLinkMemory[];
}

function makeId(prefix = 'hs'): string {
  return `${prefix}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

function normalizeMobile(raw: string): string {
  return raw.replace(/[^0-9]/g, '').slice(-15);
}

function hashPassword(password: string, saltHex?: string): { salt: string; hash: string } {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64);
  return { salt, hash: derived.toString('hex') };
}

function verifyPassword(password: string, salt: string, expectedHex: string): boolean {
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const aHash = crypto.createHash('sha256').update(a).digest();
  const bHash = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(aHash, bHash);
}

function signSessionToken(uid: string, role: 'admitter' | 'member', sessionVersion = 1): string {
  const exp = Date.now() + 7 * 24 * 60 * 60 * 1000;
  const payload = Buffer.from(JSON.stringify({ uid, role, sv: sessionVersion, exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string): { uid: string; role: 'admitter' | 'member'; sv: number } | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [payload, sig] = parts;
    const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
    if (!timingSafeStringEqual(sig, expectedSig)) return null;
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      uid?: string;
      role?: 'admitter' | 'member';
      sv?: number;
      exp?: number;
    };
    if (!parsed.uid || !parsed.role || !parsed.exp || Date.now() > parsed.exp) return null;
    return { uid: parsed.uid, role: parsed.role, sv: typeof parsed.sv === 'number' ? parsed.sv : 1 };
  } catch {
    return null;
  }
}

const SESSION_COOKIE_NAME = 'hs_session';

function isHttpsRequest(req: Request): boolean {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return req.secure || req.protocol === 'https' || forwardedProto === 'https';
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const https = isHttpsRequest(req);
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
    sameSite: https ? 'none' : 'lax',
    secure: https,
  });
}

function clearSessionCookie(req: Request, res: Response): void {
  const https = isHttpsRequest(req);
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    path: '/',
    sameSite: https ? 'none' : 'lax',
    secure: https,
  });
}

function signMediaSig(filename: string, ttlMs = 10 * 365 * 24 * 60 * 60 * 1000): string {
  const exp = Date.now() + ttlMs;
  const msg = `${filename}:${exp}`;
  const mac = crypto.createHmac('sha256', SESSION_SECRET).update(msg).digest('base64url');
  return `${exp}.${mac}`;
}

function verifyMediaSig(filename: string, sigParam: string): boolean {
  try {
    const [expStr, mac] = sigParam.split('.');
    const exp = Number(expStr);
    if (!expStr || !mac || !Number.isFinite(exp) || Date.now() > exp) return false;
    const expected = crypto
      .createHmac('sha256', SESSION_SECRET)
      .update(`${filename}:${exp}`)
      .digest('base64url');
    return timingSafeStringEqual(mac, expected);
  } catch {
    return false;
  }
}

function signQrPostToken(postId: string): string {
  return crypto.createHmac('sha256', SESSION_SECRET).update(`qr:${postId}`).digest('base64url');
}

function verifyQrPostToken(postId: string, token: string): boolean {
  const expected = signQrPostToken(postId);
  return timingSafeStringEqual(token, expected);
}

function signPrivateMediaSig(mediaId: string, uid: string, ttlMs = 60 * 60 * 1000): string {
  const exp = Date.now() + ttlMs;
  const mac = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`prv:${mediaId}:${uid}:${exp}`)
    .digest('base64url');
  return `${uid}.${exp}.${mac}`;
}

function verifyPrivateMediaSig(mediaId: string, sig: string): string | null {
  try {
    const [uid, expStr, mac] = sig.split('.');
    const exp = Number(expStr);
    if (!uid || !expStr || !mac || !Number.isFinite(exp) || Date.now() > exp) return null;
    const expected = crypto
      .createHmac('sha256', SESSION_SECRET)
      .update(`prv:${mediaId}:${uid}:${exp}`)
      .digest('base64url');
    return timingSafeStringEqual(mac, expected) ? uid : null;
  } catch {
    return null;
  }
}

function sanitizeFileName(raw: string): string {
  return path.basename(raw).replace(/[^a-zA-Z0-9._-]/g, '');
}

function resolveConfinedPath(baseDir: string, filename: string): string | null {
  const clean = sanitizeFileName(filename);
  if (!clean) return null;
  const resolved = path.resolve(baseDir, clean);
  if (!resolved.startsWith(baseDir + path.sep)) return null;
  return resolved;
}

function isValidHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

function createInitialStore(): StoreSchema {
  const now = Date.now();
  const admitterUser: StoredUser = {
    uid: ADMITTER_UID,
    displayName: 'हमर सुरता एडमिटर',
    username: 'admitter',
    mobile: normalizeMobile(process.env.ADMITTER_MOBILE || ''),
    bio: 'हमर सुरता क्लाउड गैलरी, छत्तीसगढ़ी श्लोक अउ समुदाय एडमिटर।',
    avatarUrl: '/src/assets/images/cg_artist_portrait_1797066206454.jpg',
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
    postsCount: 8,
    createdAtMs: now,
    updatedAtMs: now,
  };

  const seedPosts: StoredPost[] = [
    {
      id: 'cg_seed_1',
      authorId: ADMITTER_UID,
      authorName: admitterUser.displayName,
      authorUsername: admitterUser.username,
      authorAvatar: admitterUser.avatarUrl,
      mediaType: 'photo',
      mediaUrl: '/src/assets/images/cg_chitrakote_falls_1797066204959.jpg',
      coverUrl: '',
      caption:
        'बस्तर के गौरव — चित्रकोट जलप्रपात के संध्या बेला के मनमोहक दृश्य। हमर क्लाउड गैलरी म छत्तीसगढ़ के सुरता ला संजो के रखव! #छत्तीसगढ़ #बस्तर #हमरसुरता #Chitrakote',
      album: 'खास यादें',
      playlist: '',
      chhattisgarhCategory: 'संस्कृति',
      hashtags: ['#छत्तीसगढ़', '#बस्तर', '#हमरसुरता', '#Chitrakote'],
      isCloudGallery: true,
      isFullSize: true,
      fileSizeBytes: 0,
      likes: [],
      comments: [],
      sharesCount: 0,
      isFeatured: true,
      status: 'active',
      createdAtMs: now - 500000,
      updatedAtMs: now - 500000,
    },
    {
      id: 'cg_seed_2',
      authorId: ADMITTER_UID,
      authorName: admitterUser.displayName,
      authorUsername: admitterUser.username,
      authorAvatar: admitterUser.avatarUrl,
      mediaType: 'photo',
      mediaUrl: '/src/assets/images/cg_folk_dance_1797066204684.jpg',
      coverUrl: '',
      caption:
        'राउत नाचा अउ मड़ई मेला के रंग! पारंपरिक दोहा अउ मांदर के थाप म झूमत हमर छत्तीसगढ़ी संस्कृति। #राउतनाचा #लोकनृत्य #छत्तीसगढ़ीसंस्कृति',
      album: 'त्योहार',
      playlist: '',
      chhattisgarhCategory: 'त्योहार',
      hashtags: ['#राउतनाचा', '#लोकनृत्य', '#छत्तीसगढ़ीसंस्कृति'],
      isCloudGallery: true,
      isFullSize: true,
      fileSizeBytes: 0,
      likes: [],
      comments: [],
      sharesCount: 0,
      isFeatured: true,
      status: 'active',
      createdAtMs: now - 400000,
      updatedAtMs: now - 400000,
    },
    {
      id: 'cg_seed_3',
      authorId: ADMITTER_UID,
      authorName: admitterUser.displayName,
      authorUsername: admitterUser.username,
      authorAvatar: admitterUser.avatarUrl,
      mediaType: 'photo',
      mediaUrl: '/src/assets/images/cg_dhokra_art_1797066204813.jpg',
      coverUrl: '',
      caption:
        'बस्तर के विश्व प्रसिद्ध ढोकरा शिल्प अउ कोसा सिल्क कला। स्थानीय कलाकार मन के हाथ के जादू। #ढोकराआर्ट #कोसासिल्क #कलाकार',
      album: 'खास यादें',
      playlist: '',
      chhattisgarhCategory: 'कलाकार',
      hashtags: ['#ढोकराआर्ट', '#कोसासिल्क', '#कलाकार'],
      isCloudGallery: true,
      isFullSize: true,
      fileSizeBytes: 0,
      likes: [],
      comments: [],
      sharesCount: 0,
      isFeatured: true,
      status: 'active',
      createdAtMs: now - 300000,
      updatedAtMs: now - 300000,
    },
    {
      id: 'cg_seed_4',
      authorId: ADMITTER_UID,
      authorName: admitterUser.displayName,
      authorUsername: admitterUser.username,
      authorAvatar: admitterUser.avatarUrl,
      mediaType: 'photo',
      mediaUrl: '/src/assets/images/cg_hareli_festival_1797066207138.jpg',
      coverUrl: '',
      caption:
        'हरेली अउ तीजा तिहार के पावन बधई! धान के हरियाली अउ चीला-ठेठरी के संग हमर छत्तीसगढ़ी अस्मिता। #हरेली #तीजा #छत्तीसगढ़ीबोली',
      album: 'त्योहार',
      playlist: '',
      chhattisgarhCategory: 'त्योहार',
      hashtags: ['#हरेली', '#तीजा', '#छत्तीसगढ़ीबोली'],
      isCloudGallery: true,
      isFullSize: true,
      fileSizeBytes: 0,
      likes: [],
      comments: [],
      sharesCount: 0,
      isFeatured: true,
      status: 'active',
      createdAtMs: now - 200000,
      updatedAtMs: now - 200000,
    },
    {
      id: 'cg_seed_shlok_1',
      authorId: ADMITTER_UID,
      authorName: admitterUser.displayName,
      authorUsername: admitterUser.username,
      authorAvatar: admitterUser.avatarUrl,
      mediaType: 'text',
      mediaUrl: '',
      coverUrl: '',
      caption:
        '📜 छत्तीसगढ़ी श्लोक अउ दोहा:\n"अन्नदाता माटी हमर, हरियर धान सिंगार।\nजय जोहार सब संगवारी, छत्तीसगढ़ हमर दुलार।"\n\nभावार्थ: हमर छत्तीसगढ़ की उर्वरा माटी अउ किसान मन के मेहनत से ही जीवन हरियर रहिथे। #छत्तीसगढ़ीश्लोक #संस्कृति #हमरसुरता',
      album: '',
      playlist: '',
      chhattisgarhCategory: 'श्लोक अउ दोहा',
      hashtags: ['#छत्तीसगढ़ीश्लोक', '#संस्कृति', '#हमरसुरता'],
      isCloudGallery: false,
      isFullSize: false,
      fileSizeBytes: 0,
      likes: [],
      comments: [],
      sharesCount: 0,
      isFeatured: true,
      status: 'active',
      createdAtMs: now - 100000,
      updatedAtMs: now - 100000,
    },
    {
      id: 'cg_seed_shlok_2',
      authorId: ADMITTER_UID,
      authorName: admitterUser.displayName,
      authorUsername: admitterUser.username,
      authorAvatar: admitterUser.avatarUrl,
      mediaType: 'text',
      mediaUrl: '',
      coverUrl: '',
      caption:
        '📜 संत व लोक दोहा:\n"माटी कहे कुम्हार से, तू क्या रौंदे मोय।\nएक दिन ऐसा आएगा, मैं रौंदूंगी तोय।"\n\nहमर सुरता म बड़का मन के अनमोल सीख अउ संस्कृति के मान। #दोहा #छत्तीसगढ़ीश्लोक #लोकसंस्कृति',
      album: '',
      playlist: '',
      chhattisgarhCategory: 'श्लोक अउ दोहा',
      hashtags: ['#दोहा', '#छत्तीसगढ़ीश्लोक', '#लोकसंस्कृति'],
      isCloudGallery: false,
      isFullSize: false,
      fileSizeBytes: 0,
      likes: [],
      comments: [],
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
      mediaUrl: '/src/assets/images/cg_folk_music_1797066206089.jpg',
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
      comments: [],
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
      comments: [],
      sharesCount: 0,
      isFeatured: true,
      status: 'active',
      createdAtMs: now - 15000,
      updatedAtMs: now - 15000,
    },
  ];

  const seedPlaylists: StoredPlaylist[] = [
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
  ];

  const seedLinks: StoredLinkMemory[] = [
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
  ];

  const nssSeedPosts: StoredPost[] = buildNssGalleryPosts(
    ADMITTER_UID,
    admitterUser.displayName,
    admitterUser.username,
    admitterUser.avatarUrl
  ).map((p) => ({
    id: p.id,
    authorId: p.authorId,
    authorName: p.authorName,
    authorUsername: p.authorUsername,
    authorAvatar: p.authorAvatar,
    mediaType: p.mediaType,
    mediaUrl: p.mediaUrl,
    coverUrl: p.coverUrl,
    caption: p.caption,
    album: p.album,
    playlist: p.playlist,
    chhattisgarhCategory: p.chhattisgarhCategory,
    hashtags: p.hashtags,
    isCloudGallery: Boolean(p.isCloudGallery),
    isFullSize: Boolean(p.isFullSize),
    fileSizeBytes: p.fileSizeBytes || 0,
    likes: [],
    comments: [],
    sharesCount: 0,
    isFeatured: true,
    status: 'active',
    createdAtMs: p.createdAtMs,
    updatedAtMs: p.updatedAtMs,
  }));

  return {
    admitterAuth: null,
    appSettings: { ...DEFAULT_APP_SETTINGS, updatedAtMs: now, updatedBy: admitterUser.displayName },
    curatedSeedVersion: 2,
    securityLogs: [],
    users: [admitterUser],
    posts: [...seedPosts, ...nssSeedPosts],
    stories: [],
    privateMedia: [],
    follows: [],
    friendRequests: [],
    notifications: [],
    reports: [],
    playlists: seedPlaylists,
    admissionRequests: [],
    linkMemories: seedLinks,
  };
}

function loadStore(): StoreSchema {
  if (!fs.existsSync(STORE_PATH)) {
    const initial = createInitialStore();
    saveStore(initial);
    return initial;
  }
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as StoreSchema;
    if (!Array.isArray(parsed.users)) return createInitialStore();
    if (!Array.isArray(parsed.linkMemories)) parsed.linkMemories = [];
    if (!Array.isArray(parsed.admissionRequests)) parsed.admissionRequests = [];
    if (!Array.isArray(parsed.securityLogs)) parsed.securityLogs = [];
    parsed.appSettings = sanitizeAppSettingsPatch(parsed.appSettings || {}, DEFAULT_APP_SETTINGS);

    for (const u of parsed.users) {
      if (typeof u.sessionVersion !== 'number') u.sessionVersion = 1;
      if (typeof u.blockedReason !== 'string') u.blockedReason = '';
      u.permissions = normalizePermissions(
        u.permissions,
        u.role === 'admitter' ? DEFAULT_USER_PERMISSIONS : RESTRICTED_USER_PERMISSIONS
      );
    }

    if ((parsed.curatedSeedVersion || 0) < 2 && !parsed.appSettings.hideBundledSeeds) {
      const fresh = createInitialStore();
      const existingIds = new Set(parsed.posts.map((p) => p.id));
      for (const sp of fresh.posts) {
        if (!existingIds.has(sp.id)) {
          parsed.posts.push(sp);
        }
      }
      parsed.curatedSeedVersion = 2;
      saveStore(parsed);
    }

    return parsed;
  } catch {
    return createInitialStore();
  }
}

function saveStore(store: StoreSchema): void {
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf-8');
  fs.renameSync(tmpPath, STORE_PATH);
}

let store = loadStore();

// Live SSE subscriber pool
interface SseClient {
  id: string;
  uid: string | null;
  res: Response;
}
const sseClients = new Map<string, SseClient>();

function broadcastLiveEvent(event: string, payload: unknown, targetUid?: string) {
  const dataStr = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const [id, client] of sseClients.entries()) {
    if (targetUid && client.uid !== targetUid) continue;
    try {
      client.res.write(dataStr);
    } catch {
      sseClients.delete(id);
    }
  }
}

function addSecurityLog(params: {
  actor: StoredUser;
  action: SecurityLogItem['action'];
  targetLabel: string;
  details: string;
}) {
  store.securityLogs.unshift({
    id: makeId('sec'),
    actorUid: params.actor.uid,
    actorName: params.actor.displayName,
    action: params.action,
    targetLabel: params.targetLabel.slice(0, 120),
    details: params.details.slice(0, 240),
    createdAtMs: Date.now(),
  });
  if (store.securityLogs.length > 200) {
    store.securityLogs = store.securityLogs.slice(0, 200);
  }
}

function signMediaUrl(url: string): string {
  if (!url) return '';
  if (url.startsWith('/api/media/')) {
    const filename = url.slice('/api/media/'.length).split('?')[0];
    return `/api/media/${filename}?sig=${encodeURIComponent(signMediaSig(filename))}`;
  }
  return url;
}

function signPrivateUrl(url: string, uid: string): string {
  if (!url) return '';
  const match = url.match(/^\/api\/private-media\/([^/]+)\/([^/?]+)/);
  if (!match) return url;
  const [, mediaId, filename] = match;
  return `/api/private-media/${mediaId}/${filename}?sig=${encodeURIComponent(signPrivateMediaSig(mediaId, uid))}`;
}

function serializeAppSettings(s: AppSettings): AppSettings {
  return {
    ...s,
    customBackgroundUrl: s.customBackgroundUrl ? signMediaUrl(s.customBackgroundUrl) : '',
  };
}

function serializeUser(u: StoredUser, includeSensitiveMobile: boolean) {
  return {
    uid: u.uid,
    displayName: u.displayName,
    username: u.username,
    ...(includeSensitiveMobile ? { mobile: u.mobile } : {}),
    bio: u.bio,
    avatarUrl: signMediaUrl(u.avatarUrl),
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

function serializePost(p: StoredPost, viewerUid: string) {
  return {
    id: p.id,
    authorId: p.authorId,
    authorName: p.authorName,
    authorUsername: p.authorUsername,
    authorAvatar: signMediaUrl(p.authorAvatar),
    mediaType: p.mediaType,
    mediaUrl: signMediaUrl(p.mediaUrl),
    coverUrl: signMediaUrl(p.coverUrl),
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

function serializeStory(s: StoredStory) {
  return {
    id: s.id,
    authorId: s.authorId,
    authorName: s.authorName,
    authorAvatar: signMediaUrl(s.authorAvatar),
    mediaType: s.mediaType,
    mediaUrl: signMediaUrl(s.mediaUrl),
    caption: s.caption,
    createdAtMs: s.createdAtMs,
    expiresAtMs: s.expiresAtMs,
  };
}

function canUserViewGallery(user: StoredUser): boolean {
  const access = evaluateUserAccess(user, store.appSettings);
  return access.canViewGallery;
}

function addNotification(params: {
  recipientId: string;
  actor: StoredUser;
  type: StoredNotification['type'];
  message: string;
  targetPostId?: string;
}) {
  if (!params.recipientId || params.recipientId === params.actor.uid) return;
  store.notifications.unshift({
    id: makeId('ntf'),
    recipientId: params.recipientId,
    actorId: params.actor.uid,
    actorName: params.actor.displayName.slice(0, 80),
    actorAvatar: params.actor.avatarUrl.slice(0, 500),
    type: params.type,
    message: params.message.slice(0, 240),
    targetPostId: (params.targetPostId || '').slice(0, 128),
    read: false,
    createdAtMs: Date.now(),
  });
  if (store.notifications.length > 500) {
    store.notifications = store.notifications.slice(0, 500);
  }
}

function getAuthCaller(req: Request): StoredUser | null {
  const authHeader = req.headers.authorization || '';
  const queryToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
  const cookieToken = parseCookieValue(req.headers.cookie, SESSION_COOKIE_NAME);
  const token = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : queryToken || cookieToken;
  if (!token) return null;
  const verified = verifySessionToken(token);
  if (!verified) return null;
  const user = store.users.find((u) => u.uid === verified.uid) || null;
  if (!user) return null;
  if ((user.sessionVersion || 1) !== verified.sv) return null;
  return user;
}

function requireAuth(req: Request, res: Response, next: NextFunction) {
  const caller = getAuthCaller(req);
  if (!caller) {
    res.status(401).json({ error: 'कृपया पहले लॉगिन करें।', code: 'UNAUTHENTICATED' });
    return;
  }
  if (caller.isBlocked && caller.role !== 'admitter') {
    res.status(403).json({
      error: caller.blockedReason || 'आपका खाता एडमिटर द्वारा प्रतिबंधित (Block) किया गया है।',
      code: 'USER_BLOCKED',
    });
    return;
  }
  (req as Request & { caller: StoredUser }).caller = caller;
  next();
}

function requireAdmitter(req: Request, res: Response, next: NextFunction) {
  const caller = getAuthCaller(req);
  if (!caller || caller.role !== 'admitter') {
    res.status(403).json({ error: 'यह अधिकार केवल एडमिटर के पास है।' });
    return;
  }
  (req as Request & { caller: StoredUser }).caller = caller;
  next();
}

function streamFileWithRange(req: Request, res: Response, filePath: string, isPrivate: boolean) {
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Media file not found' });
    return;
  }
  const stat = fs.statSync(filePath);
  if (!stat.isFile()) {
    res.status(404).json({ error: 'Media file not found' });
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_MAP[ext] || 'application/octet-stream';

  if (isPrivate) {
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('X-Content-Type-Options', 'nosniff');
  } else {
    res.setHeader('Cache-Control', 'private, max-age=3600');
  }

  const pipeStreamSafely = (stream: fs.ReadStream) => {
    stream.on('error', (err) => {
      console.error('[Media Stream Error]', err);
      if (!res.headersSent) {
        res.status(500).json({ error: 'मीडिया फ़ाइल पढ़ने में त्रुटि हुई।' });
      } else {
        res.end();
      }
    });
    res.on('close', () => {
      if (!stream.destroyed) {
        stream.destroy();
      }
    });
    stream.pipe(res);
  };

  const range = req.headers.range;
  if (range) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
    if (
      Number.isNaN(start) ||
      Number.isNaN(end) ||
      start < 0 ||
      end < 0 ||
      start >= stat.size ||
      end >= stat.size ||
      start > end
    ) {
      res.status(416).setHeader('Content-Range', `bytes */${stat.size}`).end();
      return;
    }
    const chunkSize = end - start + 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${stat.size}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': contentType,
    });
    pipeStreamSafely(fs.createReadStream(filePath, { start, end }));
    return;
  }

  res.writeHead(200, {
    'Content-Length': stat.size,
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
  });
  pipeStreamSafely(fs.createReadStream(filePath));
}

// Disk storage multer (supports unlimited MB photos & full movies without buffering in RAM)
const publicDiskStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, PUBLIC_UPLOAD_DIR),
  filename: (req, file, cb) => {
    const caller = (req as Request & { caller?: StoredUser }).caller;
    const ext = resolveSafeUploadExtension(file.originalname || '', file.mimetype || '');
    if (!ext) {
      cb(new Error('अमान्य फ़ाइल फ़ॉर्मेट'), '');
      return;
    }
    const prefix = (caller?.uid || 'hs').slice(0, 14).replace(/[^a-zA-Z0-9_-]/g, '');
    cb(null, `${prefix}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}${ext}`);
  },
});

const privateDiskStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, PRIVATE_UPLOAD_DIR),
  filename: (req, file, cb) => {
    const mediaId = sanitizeFileName(String(req.body?.mediaId || makeId('prv')));
    const ext = resolveSafeUploadExtension(file.originalname || '', file.mimetype || '');
    if (!ext) {
      cb(new Error('अमान्य फ़ाइल फ़ॉर्मेट'), '');
      return;
    }
    cb(null, `${mediaId}${ext}`);
  },
});

const uploadPublicDisk = multer({ storage: publicDiskStorage });
const uploadPrivateDisk = multer({ storage: privateDiskStorage });

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '4mb' }));

  // Public-deployment HTTP security headers (iframe-compatible)
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (process.env.NODE_ENV === 'production' || req.secure) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // In-memory rate limiter for auth endpoints against brute-force attempts
  const authRateMap = new Map<string, { count: number; resetAt: number }>();
  const authRateLimiter = (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${ip}:${req.path}`;
    const now = Date.now();
    const windowMs = 10 * 60 * 1000;
    const entry = authRateMap.get(key);
    if (!entry || now > entry.resetAt) {
      authRateMap.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (entry.count >= 25) {
      res.status(429).json({
        error: 'बहुत अधिक प्रयास हुए। सुरक्षा कारणों से कृपया कुछ मिनट बाद पुनः प्रयास करें।',
      });
      return;
    }
    entry.count += 1;
    next();
  };

  const resolvePublicBaseUrl = (req: Request): string => {
    const candidates = [
      (process.env.APP_URL || '').trim(),
      req.get('host') ? `${req.protocol === 'https' ? 'https' : 'http'}://${req.get('host')}` : '',
    ];
    for (const candidate of candidates) {
      if (!candidate) continue;
      try {
        const parsed = new URL(candidate);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
          return parsed.origin;
        }
      } catch {
        // Ignore invalid URL candidate
      }
    }
    return 'http://localhost:3000';
  };

  app.get('/robots.txt', (req: Request, res: Response) => {
    const baseUrl = resolvePublicBaseUrl(req);
    res.type('text/plain; charset=utf-8').send(
      [
        'User-agent: *',
        'Allow: /',
        'Disallow: /api/',
        `Sitemap: ${baseUrl}/sitemap.xml`,
      ].join('\n')
    );
  });

  app.get('/sitemap.xml', (req: Request, res: Response) => {
    const baseUrl = resolvePublicBaseUrl(req);
    const lastmod = new Date().toISOString().split('T')[0];
    res.type('application/xml; charset=utf-8').send(
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
        `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
        `  <url>\n` +
        `    <loc>${baseUrl}/</loc>\n` +
        `    <lastmod>${lastmod}</lastmod>\n` +
        `    <changefreq>daily</changefreq>\n` +
        `    <priority>1.0</priority>\n` +
        `  </url>\n` +
        `</urlset>`
    );
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, app: 'Hamar Surta' });
  });

  app.get('/api/app-settings', (_req: Request, res: Response) => {
    res.json({ appSettings: serializeAppSettings(store.appSettings) });
  });

  // Real-time Server-Sent Events stream for live sync (background, admission, block/unblock, feed)
  app.get('/api/events/stream', (req: Request, res: Response) => {
    const caller = getAuthCaller(req);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });

    const clientId = makeId('sse');
    sseClients.set(clientId, { id: clientId, uid: caller?.uid || null, res });
    res.write(
      `event: connected\ndata: ${JSON.stringify({
        ok: true,
        appSettings: serializeAppSettings(store.appSettings),
      })}\n\n`
    );

    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(heartbeat);
        sseClients.delete(clientId);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      sseClients.delete(clientId);
    });
  });

  // ===== AUTHENTICATION ROUTES =====

  app.get('/api/auth/admitter-status', (_req: Request, res: Response) => {
    const envConfigured = Boolean(process.env.ADMITTER_PASSWORD && process.env.ADMITTER_PASSWORD.trim().length > 0);
    const claimed = envConfigured || Boolean(store.admitterAuth?.passwordHash);
    const admitter = store.users.find((u) => u.uid === ADMITTER_UID);
    res.json({
      claimed,
      admitterName: admitter?.displayName || 'हमर सुरता एडमिटर',
      admitterAvatar: admitter ? signMediaUrl(admitter.avatarUrl) : '',
    });
  });

  // One-time Admitter bootstrap claim when no ADMITTER_PASSWORD env var or stored hash exists yet
  app.post('/api/auth/admitter-claim', authRateLimiter, (req: Request, res: Response) => {
    const envPassword = (process.env.ADMITTER_PASSWORD || '').trim();
    if (envPassword || store.admitterAuth?.passwordHash) {
      res.status(409).json({ error: 'एडमिटर पासवर्ड पहले से सेट है। कृपया एडमिटर लॉगिन का उपयोग करें।' });
      return;
    }

    const rawMobile = String(req.body?.mobile || '');
    const password = String(req.body?.password || '');
    const displayName = String(req.body?.displayName || '').trim();
    const mobile = normalizeMobile(rawMobile);

    if (mobile.length < 8) {
      res.status(400).json({ error: 'कृपया मान्य मोबाइल नंबर दर्ज करें।' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।' });
      return;
    }

    const { salt, hash } = hashPassword(password);
    const now = Date.now();
    store.admitterAuth = {
      mobile,
      passwordSalt: salt,
      passwordHash: hash,
      claimedAtMs: now,
    };

    const admitter = store.users.find((u) => u.uid === ADMITTER_UID);
    if (admitter) {
      admitter.mobile = mobile;
      if (displayName) admitter.displayName = displayName.slice(0, 80);
      admitter.updatedAtMs = now;
    }
    saveStore(store);

    const token = signSessionToken(ADMITTER_UID, 'admitter', admitter?.sessionVersion || 1);
    setSessionCookie(req, res, token);
    res.json({
      token,
      user: admitter ? serializeUser(admitter, true) : null,
    });
  });

  app.post('/api/auth/admitter-login', authRateLimiter, (req: Request, res: Response) => {
    const mobile = normalizeMobile(String(req.body?.mobile || ''));
    const password = String(req.body?.password || '');

    if (mobile.length < 8 || !password) {
      res.status(400).json({ error: 'मान्य मोबाइल नंबर और पासवर्ड दोनों दर्ज करें।' });
      return;
    }

    const envPassword = (process.env.ADMITTER_PASSWORD || '').trim();
    const envMobile = normalizeMobile(process.env.ADMITTER_MOBILE || '');

    let valid = false;
    if (envPassword) {
      const targetMobile = envMobile || store.admitterAuth?.mobile || '';
      const mobileOk = !targetMobile || mobilesMatch(targetMobile, mobile);
      valid = mobileOk && timingSafeStringEqual(password, envPassword);
    } else if (store.admitterAuth?.passwordHash) {
      const mobileOk = !store.admitterAuth.mobile || mobilesMatch(store.admitterAuth.mobile, mobile);
      valid =
        mobileOk &&
        verifyPassword(password, store.admitterAuth.passwordSalt, store.admitterAuth.passwordHash);
      if (valid && !store.admitterAuth.mobile) {
        store.admitterAuth.mobile = mobile;
      }
    } else {
      res.status(400).json({ error: 'कृपया पहले एडमिटर पासवर्ड सेट (Claim) करें।' });
      return;
    }

    if (!valid) {
      res.status(401).json({ error: 'मोबाइल नंबर या पासवर्ड गलत है।' });
      return;
    }

    const admitter = store.users.find((u) => u.uid === ADMITTER_UID)!;
    admitter.mobile = mobile;
    admitter.updatedAtMs = Date.now();
    saveStore(store);

    const token = signSessionToken(ADMITTER_UID, 'admitter', admitter.sessionVersion || 1);
    setSessionCookie(req, res, token);
    res.json({ token, user: serializeUser(admitter, true) });
  });

  app.post('/api/auth/register', authRateLimiter, (req: Request, res: Response) => {
    if (!store.appSettings.allowRegistrations) {
      res.status(403).json({ error: 'एडमिटर द्वारा नए पंजीकरण (Sign-up) अभी बंद किए गए हैं।' });
      return;
    }
    const displayName = String(req.body?.displayName || '').trim();
    const username = String(req.body?.username || '').trim().toLowerCase();
    const mobile = normalizeMobile(String(req.body?.mobile || ''));
    const city = String(req.body?.city || 'छत्तीसगढ़').trim();
    const password = String(req.body?.password || '');
    const isArtist = Boolean(req.body?.isArtist);
    const reason = String(req.body?.reason || 'फोटो, वीडियो व छत्तीसगढ़ी संस्कृति देखने और जुड़ने के लिए एडमिशन अनुरोध।').trim();

    if (!displayName || displayName.length > 80) {
      res.status(400).json({ error: 'कृपया अपना पूरा नाम लिखें।' });
      return;
    }
    if (username.length < 2 || username.length > 40 || !/^[a-zA-Z0-9_.]+$/.test(username)) {
      res.status(400).json({ error: 'यूजर आईडी केवल अंग्रेज़ी अक्षर, अंक, _ या . से बनाएं (2–40 अक्षर)।' });
      return;
    }
    if (mobile.length < 8) {
      res.status(400).json({ error: 'कृपया मान्य मोबाइल नंबर दर्ज करें।' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।' });
      return;
    }

    if (store.users.some((u) => u.username === username)) {
      res.status(409).json({ error: 'यह यूजर आईडी पहले से उपयोग में है। कृपया दूसरी चुनें।' });
      return;
    }
    if (store.users.some((u) => u.mobile && mobilesMatch(u.mobile, mobile))) {
      res.status(409).json({ error: 'यह मोबाइल नंबर पहले से पंजीकृत है। कृपया लॉगिन करें।' });
      return;
    }

    const uid = makeId('usr');
    const now = Date.now();
    const { salt, hash } = hashPassword(password);

    const newUser: StoredUser = {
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

    const admReq: StoredAdmissionRequest = {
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
    };

    store.users.push(newUser);
    store.admissionRequests.unshift(admReq);
    addNotification({
      recipientId: ADMITTER_UID,
      actor: newUser,
      type: 'system',
      message: `${newUser.displayName} (@${newUser.username} · ${mobile}) ने नया एडमिशन अनुरोध भेजा है।`,
    });
    saveStore(store);
    broadcastLiveEvent('feed_updated', { reason: 'admission_request' }, ADMITTER_UID);

    const token = signSessionToken(uid, 'member', 1);
    setSessionCookie(req, res, token);
    res.json({ token, user: serializeUser(newUser, true) });
  });

  app.post('/api/auth/login', authRateLimiter, (req: Request, res: Response) => {
    const identifier = String(req.body?.identifier || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!identifier || !password) {
      res.status(400).json({ error: 'यूजरनेम / मोबाइल नंबर और पासवर्ड दर्ज करें।' });
      return;
    }

    if (isEmailIdentifier(identifier)) {
      res.status(400).json({
        error: 'ईमेल और पासवर्ड से लॉगिन करने के लिए ऊपर Firebase क्लाउड लॉगिन (Email / Google) का उपयोग करें।',
      });
      return;
    }

    const asMobile = normalizeMobile(identifier);
    const user = store.users.find(
      (u) =>
        u.role === 'member' &&
        (u.username.toLowerCase() === identifier || (asMobile.length >= 8 && mobilesMatch(u.mobile, asMobile)))
    );

    if (!user || !verifyPassword(password, user.passwordSalt, user.passwordHash)) {
      res.status(401).json({ error: 'यूजरनेम/मोबाइल नंबर या पासवर्ड गलत है।' });
      return;
    }

    if (user.isBlocked) {
      res.status(403).json({
        error: user.blockedReason || 'आपका खाता एडमिटर द्वारा ब्लॉक किया गया है। अनब्लॉक होने पर ही आप लॉगिन कर सकेंगे।',
        code: 'USER_BLOCKED',
      });
      return;
    }

    const token = signSessionToken(user.uid, user.role, user.sessionVersion || 1);
    setSessionCookie(req, res, token);
    res.json({ token, user: serializeUser(user, true) });
  });

  app.get('/api/auth/me', requireAuth, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    const token = signSessionToken(caller.uid, caller.role, caller.sessionVersion || 1);
    setSessionCookie(req, res, token);
    res.json({
      token,
      user: serializeUser(caller, true),
      appSettings: serializeAppSettings(store.appSettings),
      access: evaluateUserAccess(caller, store.appSettings),
    });
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.get('/api/auth/session', (req: Request, res: Response) => {
    const caller = getAuthCaller(req);
    const appSettings = serializeAppSettings(store.appSettings);
    if (!caller || (caller.isBlocked && caller.role !== 'admitter')) {
      res.json({ authenticated: false, user: null, appSettings });
      return;
    }
    const token = signSessionToken(caller.uid, caller.role, caller.sessionVersion || 1);
    setSessionCookie(req, res, token);
    res.json({
      authenticated: true,
      token,
      user: serializeUser(caller, true),
      appSettings,
      access: evaluateUserAccess(caller, store.appSettings),
    });
  });

  app.post('/api/auth/change-password', requireAuth, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    if (caller.role === 'admitter') {
      res.status(400).json({ error: 'एडमिटर पासवर्ड सर्वर सेटिंग से प्रबंधित होता है।' });
      return;
    }
    const newPassword = String(req.body?.newPassword || '');
    if (newPassword.length < 6) {
      res.status(400).json({ error: 'नया पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।' });
      return;
    }
    const { salt, hash } = hashPassword(newPassword);
    caller.passwordSalt = salt;
    caller.passwordHash = hash;
    caller.updatedAtMs = Date.now();
    saveStore(store);
    res.json({ ok: true });
  });

  app.delete('/api/auth/account', requireAuth, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    if (caller.role === 'admitter') {
      res.status(403).json({ error: 'एडमिटर खाता डिलीट नहीं किया जा सकता।' });
      return;
    }
    store.users = store.users.filter((u) => u.uid !== caller.uid);
    store.admissionRequests = store.admissionRequests.filter((r) => r.uid !== caller.uid);
    store.follows = store.follows.filter((f) => f.followerId !== caller.uid && f.targetId !== caller.uid);
    store.friendRequests = store.friendRequests.filter((r) => r.fromUid !== caller.uid && r.toUid !== caller.uid);
    saveStore(store);
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // ===== ADMISSION REQUEST (USER) =====
  app.get('/api/admission/my-request', requireAuth, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    const reqItem = store.admissionRequests.find((r) => r.uid === caller.uid) || null;
    res.json({ request: reqItem, user: serializeUser(caller, true) });
  });

  app.post('/api/admission/request', requireAuth, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    const reason = String(req.body?.reason || '').trim();
    if (!reason) {
      res.status(400).json({ error: 'कृपया एडमिशन का कारण लिखें।' });
      return;
    }
    const now = Date.now();
    let existing = store.admissionRequests.find((r) => r.uid === caller.uid);
    if (existing) {
      existing.displayName = caller.displayName;
      existing.username = caller.username;
      existing.mobile = caller.mobile;
      existing.city = caller.city;
      existing.reason = reason.slice(0, 300);
      existing.status = 'pending';
      existing.updatedAtMs = now;
    } else {
      existing = {
        uid: caller.uid,
        displayName: caller.displayName,
        username: caller.username,
        mobile: caller.mobile,
        city: caller.city,
        reason: reason.slice(0, 300),
        status: 'pending',
        permissions: { ...caller.permissions },
        createdAtMs: now,
        updatedAtMs: now,
      };
      store.admissionRequests.unshift(existing);
    }
    addNotification({
      recipientId: ADMITTER_UID,
      actor: caller,
      type: 'system',
      message: `${caller.displayName} (@${caller.username}) ने एडमिशन अनुमति का अनुरोध अपडेट किया है।`,
    });
    saveStore(store);
    res.json({ request: existing });
  });

  // ===== FEED & STRICT GALLERY PERMISSION GATE =====
  app.get('/api/feed', requireAuth, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    const myNotifications = store.notifications
      .filter((n) => n.recipientId === caller.uid)
      .slice(0, 50)
      .map((n) => ({ ...n, actorAvatar: signMediaUrl(n.actorAvatar) }));

    const access = evaluateUserAccess(caller, store.appSettings);
    const serializedSettings = serializeAppSettings(store.appSettings);

    // STRICT PERMISSION CHECK: Without Admitter permission or during Maintenance, user CANNOT view any photos/posts/stories/links!
    if (!access.canViewGallery) {
      res.json({
        approved: false,
        maintenanceMode: access.status === 'maintenance',
        appSettings: serializedSettings,
        user: serializeUser(caller, true),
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
      return;
    }

    const now = Date.now();
    const visiblePosts = store.posts
      .filter((p) => {
        if (p.status === 'active') return true;
        if (p.status === 'pending_approval' && (caller.role === 'admitter' || p.authorId === caller.uid)) {
          return true;
        }
        return false;
      })
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .slice(0, 120)
      .map((p) => serializePost(p, caller.uid));

    const activeStories = store.stories
      .filter((s) => s.expiresAtMs > now)
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .slice(0, 50)
      .map(serializeStory);

    const visibleUsers = store.users
      .filter((u) => !u.isBlocked || caller.role === 'admitter')
      .map((u) => serializeUser(u, caller.role === 'admitter' || u.uid === caller.uid));

    const visibleLinks = store.linkMemories
      .filter((l) => l.status === 'active' || caller.role === 'admitter' || l.ownerId === caller.uid)
      .sort((a, b) => b.createdAtMs - a.createdAtMs);

    const following = store.follows.filter((f) => f.followerId === caller.uid);
    const followers = store.follows.filter((f) => f.targetId === caller.uid);
    const friendRequests = store.friendRequests.filter(
      (r) => r.fromUid === caller.uid || r.toUid === caller.uid
    );

    res.json({
      approved: true,
      maintenanceMode: false,
      appSettings: serializedSettings,
      user: serializeUser(caller, true),
      posts: visiblePosts,
      stories: activeStories,
      users: visibleUsers,
      playlists: store.playlists,
      links: visibleLinks,
      following,
      followers,
      friendRequests,
      notifications: myNotifications,
    });
  });

  // ===== PROFILE UPDATE =====
  app.patch('/api/profile', requireAuth, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    const displayName = String(req.body?.displayName ?? caller.displayName).trim();
    const bio = String(req.body?.bio ?? caller.bio).trim();
    const city = String(req.body?.city ?? caller.city).trim();
    const isArtist = typeof req.body?.isArtist === 'boolean' ? req.body.isArtist : caller.isArtist;
    const artistSpecialty = String(req.body?.artistSpecialty ?? caller.artistSpecialty).trim();
    const avatarUrl =
      typeof req.body?.avatarUrl === 'string'
        ? stripInternalMediaSignature(req.body.avatarUrl)
        : caller.avatarUrl;

    if (!displayName || displayName.length > 80) {
      res.status(400).json({ error: 'कृपया मान्य नाम दर्ज करें।' });
      return;
    }

    caller.displayName = displayName.slice(0, 80);
    caller.bio = bio.slice(0, 300);
    caller.city = city.slice(0, 80);
    caller.isArtist = isArtist;
    caller.artistSpecialty = artistSpecialty.slice(0, 80);
    if (avatarUrl) caller.avatarUrl = avatarUrl.slice(0, 500);
    caller.updatedAtMs = Date.now();

    // Sync author name/avatar on user's posts
    for (const p of store.posts) {
      if (p.authorId === caller.uid) {
        p.authorName = caller.displayName;
        p.authorAvatar = caller.avatarUrl;
      }
    }

    saveStore(store);
    res.json({ user: serializeUser(caller, true) });
  });

  // ===== UNLIMITED STREAMING MEDIA UPLOAD & PROTECTED STREAMING =====
  app.post(
    '/api/media/upload',
    requireAuth,
    (req: Request, res: Response, next: NextFunction) => {
      req.setTimeout(0);
      res.setTimeout(0);
      const caller = (req as Request & { caller: StoredUser }).caller;
      const isAvatar = req.query.purpose === 'avatar';
      if (!isAvatar && caller.role !== 'admitter') {
        if (!caller.isApproved || (!caller.permissions.canUploadPhotos && !caller.permissions.canUploadVideoAudio)) {
          res.status(403).json({ error: 'मीडिया अपलोड करने के लिए एडमिटर से अनुमति (Admission) लेना आवश्यक है।' });
          return;
        }
      }
      next();
    },
    uploadPublicDisk.single('file'),
    (req: Request, res: Response) => {
      if (!req.file) {
        res.status(400).json({ error: 'कृपया फ़ाइल चुनें।' });
        return;
      }
      if (req.query.purpose === 'avatar') {
        const avatarCheck = validateMediaFileForType('photo', {
          name: req.file.originalname,
          type: req.file.mimetype,
        });
        if (!avatarCheck.ok) {
          fs.unlink(req.file.path, () => {});
          res.status(400).json({ error: avatarCheck.error });
          return;
        }
      }
      const rawUrl = `/api/media/${req.file.filename}`;
      res.json({
        url: rawUrl,
        signedUrl: signMediaUrl(rawUrl),
        filename: req.file.filename,
        size: req.file.size,
      });
    }
  );

  app.get('/api/media/:filename', (req: Request, res: Response) => {
    const filename = sanitizeFileName(String(req.params.filename || ''));
    const sig = typeof req.query.sig === 'string' ? req.query.sig : '';
    const caller = getAuthCaller(req);

    const hasValidBearer = Boolean(caller && canUserViewGallery(caller));
    const hasValidSig = Boolean(sig && verifyMediaSig(filename, sig));

    if (!hasValidBearer && !hasValidSig) {
      res.status(403).json({ error: 'फ़ोटो/वीडियो देखने के लिए एडमिटर की अनुमति आवश्यक है।' });
      return;
    }

    if (req.query.download === '1' && caller?.role !== 'admitter') {
      if (!store.appSettings.allowMemberDownloads) {
        res.status(403).json({ error: 'एडमिटर द्वारा मीडिया डाउनलोड प्रतिबंधित किया गया है।' });
        return;
      }
      if (caller) {
        const access = evaluateUserAccess(caller, store.appSettings);
        if (!access.canDownloadMedia) {
          res.status(403).json({ error: 'एडमिटर द्वारा मीडिया डाउनलोड प्रतिबंधित किया गया है।' });
          return;
        }
      }
    }

    const resolved = resolveConfinedPath(PUBLIC_UPLOAD_DIR, filename);
    if (!resolved) {
      res.status(400).json({ error: 'अमान्य फ़ाइल नाम।' });
      return;
    }
    streamFileWithRange(req, res, resolved, false);
  });

  // ===== POSTS & MODERATION QUEUE =====
  app.post('/api/posts', requireAuth, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    const mediaType = String(req.body?.mediaType || 'photo') as StoredPost['mediaType'];
    if (!['photo', 'video', 'audio', 'text'].includes(mediaType)) {
      res.status(400).json({ error: 'अमान्य मीडिया प्रकार।' });
      return;
    }

    if (caller.role !== 'admitter') {
      if (!caller.isApproved) {
        res.status(403).json({ error: 'पोस्ट करने के लिए एडमिटर एडमिशन आवश्यक है।' });
        return;
      }
      if (mediaType === 'photo' && !caller.permissions.canUploadPhotos) {
        res.status(403).json({ error: 'आपको फ़ोटो अपलोड करने की अनुमति नहीं दी गई है।' });
        return;
      }
      if ((mediaType === 'video' || mediaType === 'audio') && !caller.permissions.canUploadVideoAudio) {
        res.status(403).json({ error: 'आपको वीडियो/ऑडियो अपलोड करने की अनुमति नहीं दी गई है।' });
        return;
      }
      if (mediaType === 'text' && !caller.permissions.canPostFeed) {
        res.status(403).json({ error: 'आपको पोस्ट लिखने की अनुमति नहीं दी गई है।' });
        return;
      }
    }

    const caption = String(req.body?.caption || '').trim().slice(0, 2000);
    const rawMediaUrl = stripInternalMediaSignature(String(req.body?.mediaUrl || '')).slice(0, 1000);
    const rawCoverUrl = stripInternalMediaSignature(String(req.body?.coverUrl || '')).slice(0, 1000);
    const album = String(req.body?.album || '').slice(0, 80);
    const playlist = String(req.body?.playlist || '').slice(0, 80);
    const cgCat = String(req.body?.chhattisgarhCategory || 'सामान्य').slice(0, 80);
    const isCloudGallery =
      typeof req.body?.isCloudGallery === 'boolean'
        ? req.body.isCloudGallery
        : mediaType !== 'text';
    const fileSizeBytes = coerceNonNegativeInt(req.body?.fileSizeBytes);

    if (mediaType === 'text' && !caption) {
      res.status(400).json({ error: 'कृपया पोस्ट का विवरण या श्लोक लिखें।' });
      return;
    }
    if (mediaType !== 'text') {
      if (!rawMediaUrl) {
        res.status(400).json({ error: 'मीडिया फ़ाइल अपलोड करना आवश्यक है।' });
        return;
      }
      const urlCheck = validateMediaUrlForType(mediaType, rawMediaUrl);
      if (!urlCheck.ok) {
        res.status(400).json({ error: urlCheck.error });
        return;
      }
    }
    if (rawCoverUrl) {
      const coverCheck = validateMediaUrlForType('photo', rawCoverUrl);
      if (!coverCheck.ok) {
        res.status(400).json({ error: 'कवर फोटो के लिए केवल इमेज फ़ाइल या लिंक चुनें।' });
        return;
      }
    }

    const hashtags = Array.from(new Set((caption.match(/#[\p{L}\p{N}_]+/gu) || []).map((t) => t.slice(0, 60)))).slice(
      0,
      12
    );

    const now = Date.now();
    // Respect Admitter's requirePostApproval setting
    const status: StoredPost['status'] =
      caller.role === 'admitter' || !store.appSettings.requirePostApproval
        ? 'active'
        : 'pending_approval';

    const newPost: StoredPost = {
      id: makeId('post'),
      authorId: caller.uid,
      authorName: caller.displayName,
      authorUsername: caller.username,
      authorAvatar: caller.avatarUrl,
      mediaType,
      mediaUrl: rawMediaUrl,
      coverUrl: rawCoverUrl,
      caption,
      album: mediaType === 'photo' ? album || 'खास यादें' : '',
      playlist: mediaType === 'audio' ? playlist || 'सुआ अउ ददरिया' : '',
      chhattisgarhCategory: cgCat,
      hashtags,
      isCloudGallery,
      isFullSize: true,
      fileSizeBytes,
      likes: [],
      comments: [],
      sharesCount: 0,
      isFeatured: cgCat !== 'सामान्य' || caller.role === 'admitter',
      status,
      createdAtMs: now,
      updatedAtMs: now,
    };

    store.posts.unshift(newPost);
    caller.postsCount += 1;

    if (status === 'pending_approval') {
      addNotification({
        recipientId: ADMITTER_UID,
        actor: caller,
        type: 'post_update',
        message: `${caller.displayName} ने नई ${mediaType} पोस्ट अनुमोदन (Approval) के लिए भेजी है।`,
        targetPostId: newPost.id,
      });
    }

    saveStore(store);
    broadcastLiveEvent('feed_updated', { reason: 'new_post', postId: newPost.id });
    res.json({ post: serializePost(newPost, caller.uid) });
  });

  // Allow owner or admitter to edit post metadata or soft-delete / restore safely
  app.patch('/api/posts/:postId', requireAuth, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    const postId = String(req.params.postId || '');
    const post = store.posts.find((p) => p.id === postId);
    if (!post) {
      res.status(404).json({ error: 'पोस्ट नहीं मिली।' });
      return;
    }
    const isOwner = post.authorId === caller.uid;
    if (caller.role !== 'admitter' && !isOwner) {
      res.status(403).json({ error: 'केवल एडमिटर या पोस्ट स्वामी ही इसे बदल सकते हैं।' });
      return;
    }
    if (typeof req.body?.status === 'string') {
      const nextStatus = req.body.status;
      if (nextStatus !== 'active' && nextStatus !== 'removed') {
        res.status(400).json({ error: 'अमान्य स्थिति मान।' });
        return;
      }
      if (caller.role !== 'admitter' && post.status === 'pending_approval') {
        res.status(403).json({ error: 'स्वीकृति प्रतीक्षारत पोस्ट को स्वयं सक्रिय नहीं किया जा सकता।' });
        return;
      }
      post.status = nextStatus;
    }
    if (typeof req.body?.caption === 'string') {
      post.caption = req.body.caption.trim().slice(0, 2000);
      post.hashtags = Array.from(
        new Set((post.caption.match(/#[\p{L}\p{N}_]+/gu) || []).map((t) => t.slice(0, 60)))
      ).slice(0, 12);
    }
    if (typeof req.body?.album === 'string') {
      post.album = req.body.album.trim().slice(0, 60) || 'सामान्य';
    }
    if (typeof req.body?.playlist === 'string') {
      post.playlist = req.body.playlist.trim().slice(0, 80);
    }
    if (typeof req.body?.chhattisgarhCategory === 'string') {
      post.chhattisgarhCategory = req.body.chhattisgarhCategory.trim().slice(0, 60) || 'सामान्य';
    }
    post.updatedAtMs = Date.now();
    saveStore(store);
    broadcastLiveEvent('feed_updated', { reason: 'post_updated', postId });
    res.json({ ok: true, post: serializePost(post, caller.uid) });
  });

  // STRICT: Only Owner or Admitter/Admin can delete a photo, video, or post!
  app.delete('/api/posts/:postId', requireAuth, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    const postId = String(req.params.postId || '');
    const idx = store.posts.findIndex((p) => p.id === postId);
    if (idx === -1) {
      res.status(404).json({ error: 'पोस्ट नहीं मिली।' });
      return;
    }
    const target = store.posts[idx];
    if (caller.role !== 'admitter' && target.authorId !== caller.uid) {
      res.status(403).json({ error: 'केवल एडमिटर या पोस्ट स्वामी (Owner) ही इसे डिलीट कर सकते हैं।' });
      return;
    }
    const [removed] = store.posts.splice(idx, 1);
    const author = store.users.find((u) => u.uid === removed.authorId);
    if (author && author.postsCount > 0) author.postsCount -= 1;
    saveStore(store);
    broadcastLiveEvent('feed_updated', { reason: 'post_deleted', postId });
    res.json({ ok: true });
  });

  app.post('/api/posts/:postId/like', requireAuth, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    if (!canUserViewGallery(caller)) {
      res.status(403).json({ error: 'अनुमति आवश्यक है।' });
      return;
    }
    const post = store.posts.find((p) => p.id === req.params.postId && p.status === 'active');
    if (!post) {
      res.status(404).json({ error: 'पोस्ट नहीं मिली।' });
      return;
    }
    const idx = post.likes.indexOf(caller.uid);
    let liked = false;
    if (idx === -1) {
      post.likes.push(caller.uid);
      liked = true;
      addNotification({
        recipientId: post.authorId,
        actor: caller,
        type: 'like',
        message: `${caller.displayName} ने आपकी पोस्ट को पसंद किया`,
        targetPostId: post.id,
      });
    } else {
      post.likes.splice(idx, 1);
    }
    post.updatedAtMs = Date.now();
    saveStore(store);
    broadcastLiveEvent('feed_updated', { reason: 'post_liked', postId: post.id });
    res.json({ liked, likesCount: post.likes.length });
  });

  app.get('/api/posts/:postId/comments', requireAuth, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    if (!canUserViewGallery(caller)) {
      res.status(403).json({ error: 'अनुमति आवश्यक है।' });
      return;
    }
    const post = store.posts.find((p) => p.id === req.params.postId);
    if (!post) {
      res.status(404).json({ error: 'पोस्ट नहीं मिली।' });
      return;
    }
    res.json({
      comments: post.comments
        .slice()
        .sort((a, b) => b.createdAtMs - a.createdAtMs)
        .map((c) => ({ ...c, authorAvatar: signMediaUrl(c.authorAvatar) })),
    });
  });

  app.post('/api/posts/:postId/comments', requireAuth, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    if (!canUserViewGallery(caller)) {
      res.status(403).json({ error: 'अनुमति आवश्यक है।' });
      return;
    }
    const post = store.posts.find((p) => p.id === req.params.postId && p.status === 'active');
    if (!post) {
      res.status(404).json({ error: 'पोस्ट नहीं मिली।' });
      return;
    }
    const text = String(req.body?.text || '').trim().slice(0, 500);
    if (!text) {
      res.status(400).json({ error: 'कमेंट खाली नहीं हो सकता।' });
      return;
    }
    const cmt = {
      id: makeId('cmt'),
      postId: post.id,
      authorId: caller.uid,
      authorName: caller.displayName,
      authorAvatar: caller.avatarUrl,
      text,
      createdAtMs: Date.now(),
    };
    post.comments.push(cmt);
    post.updatedAtMs = Date.now();
    addNotification({
      recipientId: post.authorId,
      actor: caller,
      type: 'comment',
      message: `${caller.displayName} ने कमेंट किया: "${text.slice(0, 60)}"`,
      targetPostId: post.id,
    });
    saveStore(store);
    broadcastLiveEvent('feed_updated', { reason: 'comment_added', postId: post.id });
    res.json({ comment: { ...cmt, authorAvatar: signMediaUrl(cmt.authorAvatar) }, commentsCount: post.comments.length });
  });

  app.delete('/api/posts/:postId/comments/:commentId', requireAuth, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    const post = store.posts.find((p) => p.id === req.params.postId);
    if (!post) {
      res.status(404).json({ error: 'पोस्ट नहीं मिली।' });
      return;
    }
    const cIdx = post.comments.findIndex((c) => c.id === req.params.commentId);
    if (cIdx === -1) {
      res.status(404).json({ error: 'कमेंट नहीं मिला।' });
      return;
    }
    const target = post.comments[cIdx];
    if (caller.role !== 'admitter' && target.authorId !== caller.uid) {
      res.status(403).json({ error: 'कमेंट हटाने की अनुमति नहीं है।' });
      return;
    }
    post.comments.splice(cIdx, 1);
    saveStore(store);
    res.json({ ok: true, commentsCount: post.comments.length });
  });

  app.post('/api/posts/:postId/share', requireAuth, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    if (!canUserViewGallery(caller)) {
      res.status(403).json({ error: 'अनुमति आवश्यक है।' });
      return;
    }
    const post = store.posts.find((p) => p.id === req.params.postId && p.status === 'active');
    if (!post) {
      res.status(404).json({ error: 'पोस्ट नहीं मिली।' });
      return;
    }
    post.sharesCount += 1;
    saveStore(store);
    res.json({ sharesCount: post.sharesCount });
  });

  // ===== QR CODE GENERATION FOR EVERY PHOTO =====
  app.get('/api/posts/:postId/qr', requireAuth, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    if (!canUserViewGallery(caller)) {
      res.status(403).json({ error: 'QR कोड देखने के लिए एडमिटर अनुमति आवश्यक है।' });
      return;
    }
    const post = store.posts.find((p) => p.id === req.params.postId && p.status === 'active');
    if (!post) {
      res.status(404).json({ error: 'पोस्ट नहीं मिली।' });
      return;
    }

    const host = req.get('host');
    const originHeader = host ? `${req.protocol}://${host}` : resolvePublicBaseUrl(req);
    const qrSig = signQrPostToken(post.id);
    const shareUrl = `${originHeader}/?photo=${encodeURIComponent(post.id)}&qrSig=${encodeURIComponent(qrSig)}`;
    try {
      const qrDataUrl = await QRCode.toDataURL(shareUrl, {
        width: 320,
        margin: 2,
        color: { dark: '#11141B', light: '#FFFFFF' },
      });
      res.json({
        shareUrl,
        qrDataUrl,
        post: serializePost(post, caller.uid),
      });
    } catch {
      res.status(500).json({ error: 'QR कोड बनाने में समस्या हुई।' });
    }
  });

  // Scoped single-photo QR preview when someone scans a generated QR photo card
  app.get('/api/qr-photo/:postId', (req: Request, res: Response) => {
    const postId = String(req.params.postId || '');
    const qrSig = String(req.query.qrSig || '');
    if (!qrSig || !verifyQrPostToken(postId, qrSig)) {
      res.status(403).json({ error: 'अमान्य या अस्वीकृत QR फोटो लिंक।' });
      return;
    }
    const post = store.posts.find((p) => p.id === postId && p.status === 'active');
    if (!post) {
      res.status(404).json({ error: 'यह फ़ोटो उपलब्ध नहीं है।' });
      return;
    }
    res.json({ post: serializePost(post, '') });
  });

  // ===== STORIES =====
  app.post('/api/stories', requireAuth, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    if (caller.role !== 'admitter' && (!caller.isApproved || !caller.permissions.canPostFeed)) {
      res.status(403).json({ error: 'स्टोरी जोड़ने के लिए एडमिटर अनुमति आवश्यक है।' });
      return;
    }
    const mediaType = req.body?.mediaType === 'video' ? 'video' : 'photo';
    const mediaUrl = stripInternalMediaSignature(String(req.body?.mediaUrl || '')).slice(0, 1000);
    const caption = String(req.body?.caption || '').trim().slice(0, 250);
    if (!mediaUrl) {
      res.status(400).json({ error: 'स्टोरी मीडिया आवश्यक है।' });
      return;
    }
    const storyMediaCheck = validateMediaUrlForType(mediaType, mediaUrl);
    if (!storyMediaCheck.ok) {
      res.status(400).json({ error: storyMediaCheck.error });
      return;
    }
    const now = Date.now();
    const story: StoredStory = {
      id: makeId('st'),
      authorId: caller.uid,
      authorName: caller.displayName,
      authorAvatar: caller.avatarUrl,
      mediaType,
      mediaUrl,
      caption,
      views: [],
      reactions: [],
      createdAtMs: now,
      expiresAtMs: now + 24 * 60 * 60 * 1000,
    };
    store.stories.unshift(story);
    saveStore(store);
    broadcastLiveEvent('feed_updated', { reason: 'story_added' });
    res.json({ story: serializeStory(story) });
  });

  app.post('/api/stories/:storyId/view', requireAuth, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    if (!canUserViewGallery(caller)) {
      res.status(403).json({ error: 'अनुमति आवश्यक है।' });
      return;
    }
    const story = store.stories.find((s) => s.id === req.params.storyId);
    if (!story) {
      res.status(404).json({ error: 'स्टोरी नहीं मिली।' });
      return;
    }
    if (!story.views.some((v) => v.uid === caller.uid)) {
      story.views.push({
        uid: caller.uid,
        viewerName: caller.displayName,
        viewerAvatar: caller.avatarUrl,
        viewedAtMs: Date.now(),
      });
      saveStore(store);
    }
    const canSeeStats = caller.role === 'admitter' || story.authorId === caller.uid;
    res.json({
      views: canSeeStats ? story.views : [],
      reactions: canSeeStats ? story.reactions : [],
    });
  });

  app.post('/api/stories/:storyId/react', requireAuth, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    if (!canUserViewGallery(caller)) {
      res.status(403).json({ error: 'अनुमति आवश्यक है।' });
      return;
    }
    const story = store.stories.find((s) => s.id === req.params.storyId);
    if (!story) {
      res.status(404).json({ error: 'स्टोरी नहीं मिली।' });
      return;
    }
    const emoji = String(req.body?.emoji || '❤️').slice(0, 16);
    const existing = story.reactions.find((r) => r.uid === caller.uid);
    if (existing) {
      existing.emoji = emoji;
      existing.createdAtMs = Date.now();
    } else {
      story.reactions.push({
        uid: caller.uid,
        reactorName: caller.displayName,
        reactorAvatar: caller.avatarUrl,
        emoji,
        createdAtMs: Date.now(),
      });
    }
    addNotification({
      recipientId: story.authorId,
      actor: caller,
      type: 'story_reaction',
      message: `${caller.displayName} ने आपकी स्टोरी पर ${emoji} रिएक्शन दिया`,
    });
    saveStore(store);
    res.json({ ok: true });
  });

  app.delete('/api/stories/:storyId', requireAuth, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    const targetStory = store.stories.find((s) => s.id === req.params.storyId);
    if (!targetStory) {
      res.status(404).json({ error: 'स्टोरी नहीं मिली।' });
      return;
    }
    if (caller.role !== 'admitter' && targetStory.authorId !== caller.uid) {
      res.status(403).json({ error: 'यह स्टोरी हटाने का अधिकार नहीं है।' });
      return;
    }
    store.stories = store.stories.filter((s) => s.id !== req.params.storyId);
    saveStore(store);
    broadcastLiveEvent('feed_updated', { reason: 'story_deleted' });
    res.json({ ok: true });
  });

  // ===== PLAYLISTS =====
  app.post('/api/playlists', requireAuth, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    if (caller.role !== 'admitter' && (!caller.isApproved || !caller.permissions.canUploadVideoAudio)) {
      res.status(403).json({ error: 'प्लेलिस्ट बनाने के लिए एडमिटर अनुमति आवश्यक है।' });
      return;
    }
    const title = String(req.body?.title || '').trim().slice(0, 80);
    const description = String(req.body?.description || '').trim().slice(0, 300);
    if (!title) {
      res.status(400).json({ error: 'प्लेलिस्ट का नाम आवश्यक है।' });
      return;
    }
    const pl: StoredPlaylist = {
      id: makeId('pl'),
      ownerId: caller.uid,
      ownerName: caller.displayName,
      title,
      category: 'छत्तीसगढ़ी संगीत',
      description,
      createdAtMs: Date.now(),
    };
    store.playlists.push(pl);
    saveStore(store);
    res.json({ playlist: pl });
  });

  // ===== LINK MEMORIES ("यादें लिंक संग्रह") =====
  app.post('/api/links', requireAuth, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    if (caller.role !== 'admitter' && (!caller.isApproved || !caller.permissions.canPostFeed)) {
      res.status(403).json({ error: 'लिंक जोड़ने के लिए एडमिटर अनुमति आवश्यक है।' });
      return;
    }
    const title = String(req.body?.title || '').trim().slice(0, 120);
    const url = String(req.body?.url || '').trim().slice(0, 1000);
    const category = String(req.body?.category || 'यादगार लिंक').trim().slice(0, 60);
    const description = String(req.body?.description || '').trim().slice(0, 400);

    if (!title || !isValidHttpUrl(url)) {
      res.status(400).json({ error: 'कृपया मान्य शीर्षक और http/https लिंक दर्ज करें।' });
      return;
    }

    const linkItem: StoredLinkMemory = {
      id: makeId('lnk'),
      ownerId: caller.uid,
      ownerName: caller.displayName,
      ownerAvatar: caller.avatarUrl,
      title,
      url,
      category,
      description,
      status: caller.role === 'admitter' ? 'active' : 'pending_approval',
      createdAtMs: Date.now(),
    };
    store.linkMemories.unshift(linkItem);
    if (linkItem.status === 'pending_approval') {
      addNotification({
        recipientId: ADMITTER_UID,
        actor: caller,
        type: 'post_update',
        message: `${caller.displayName} ने नया मेमोरी लिंक "${title}" स्वीकृति के लिए भेजा है।`,
      });
    }
    saveStore(store);
    res.json({ link: linkItem });
  });

  app.delete('/api/links/:linkId', requireAdmitter, (req: Request, res: Response) => {
    store.linkMemories = store.linkMemories.filter((l) => l.id !== req.params.linkId);
    saveStore(store);
    res.json({ ok: true });
  });

  // ===== PRIVATE VAULT =====
  app.get('/api/private-media', requireAuth, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    const access = evaluateUserAccess(caller, store.appSettings);
    if (!access.canUsePrivateVault) {
      res.status(403).json({ error: 'प्राइवेट गैलरी देखने के लिए एडमिटर की अनुमति आवश्यक है।' });
      return;
    }
    const own = store.privateMedia
      .filter((m) => m.ownerId === caller.uid)
      .map((m) => ({ ...m, mediaUrl: signPrivateUrl(m.mediaUrl, caller.uid) }));
    const shared = store.privateMedia
      .filter((m) => m.ownerId !== caller.uid && m.allowedViewerUids.includes(caller.uid))
      .map((m) => ({ ...m, mediaUrl: signPrivateUrl(m.mediaUrl, caller.uid) }));
    res.json({ myItems: own, sharedItems: shared });
  });

  app.post(
    '/api/private-media/upload',
    requireAuth,
    (req: Request, res: Response, next: NextFunction) => {
      req.setTimeout(0);
      res.setTimeout(0);
      const caller = (req as Request & { caller: StoredUser }).caller;
      const access = evaluateUserAccess(caller, store.appSettings);
      if (caller.role !== 'admitter' && (!access.canUsePrivateVault || !access.canUploadPhotos)) {
        res.status(403).json({ error: 'प्राइवेट वॉल्ट अपलोड के लिए एडमिटर अनुमति आवश्यक है।' });
        return;
      }
      next();
    },
    uploadPrivateDisk.single('file'),
    (req: Request, res: Response) => {
      const caller = (req as Request & { caller: StoredUser }).caller;
      if (!req.file) {
        res.status(400).json({ error: 'फ़ाइल चुनें।' });
        return;
      }
      const mediaId = sanitizeFileName(String(req.body?.mediaId || makeId('prv')));
      const title = String(req.body?.title || 'निजी याद').trim().slice(0, 120);
      const caption = String(req.body?.caption || '').trim().slice(0, 500);
      const ext = path.extname(req.file.filename).toLowerCase();
      const mediaType: 'photo' | 'video' = ['.mp4', '.webm', '.mov', '.mkv', '.avi', '.m4v'].includes(ext)
        ? 'video'
        : 'photo';

      const rawUrl = `/api/private-media/${mediaId}/${req.file.filename}`;
      const item: StoredPrivateMedia = {
        id: mediaId,
        ownerId: caller.uid,
        ownerName: caller.displayName,
        mediaType,
        mediaUrl: rawUrl,
        title,
        caption,
        allowedViewerUids: [],
        createdAtMs: Date.now(),
        updatedAtMs: Date.now(),
      };
      store.privateMedia.unshift(item);
      saveStore(store);
      res.json({ item: { ...item, mediaUrl: signPrivateUrl(rawUrl, caller.uid) } });
    }
  );

  app.patch('/api/private-media/:mediaId/permissions', requireAuth, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    const item = store.privateMedia.find((m) => m.id === req.params.mediaId);
    if (!item || (item.ownerId !== caller.uid && caller.role !== 'admitter')) {
      res.status(403).json({ error: 'अनुमति बदलने का अधिकार नहीं है।' });
      return;
    }
    const allowed = Array.isArray(req.body?.allowedViewerUids)
      ? req.body.allowedViewerUids.filter((id: unknown) => typeof id === 'string').slice(0, 30)
      : [];
    item.allowedViewerUids = allowed;
    item.updatedAtMs = Date.now();
    saveStore(store);
    res.json({ ok: true });
  });

  app.delete('/api/private-media/:mediaId', requireAuth, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    const item = store.privateMedia.find((m) => m.id === req.params.mediaId);
    if (!item) {
      res.status(404).json({ error: 'निजी मीडिया नहीं मिला।' });
      return;
    }
    if (caller.role !== 'admitter' && item.ownerId !== caller.uid) {
      res.status(403).json({ error: 'केवल एडमिटर या स्वामी (Owner) ही इसे डिलीट कर सकते हैं।' });
      return;
    }
    store.privateMedia = store.privateMedia.filter((m) => m.id !== req.params.mediaId);
    saveStore(store);
    res.json({ ok: true });
  });

  app.get('/api/private-media/:mediaId/:filename', (req: Request, res: Response) => {
    const mediaId = sanitizeFileName(String(req.params.mediaId || ''));
    const filename = sanitizeFileName(String(req.params.filename || ''));
    const sig = typeof req.query.sig === 'string' ? req.query.sig : '';

    let callerUid: string | null = getAuthCaller(req)?.uid || null;
    if (!callerUid && sig) {
      callerUid = verifyPrivateMediaSig(mediaId, sig);
    }

    if (!callerUid) {
      res.status(401).json({ error: 'Private media requires authentication' });
      return;
    }
    const caller = store.users.find((u) => u.uid === callerUid);
    const item = store.privateMedia.find((m) => m.id === mediaId);
    if (!caller || !item) {
      res.status(404).json({ error: 'मीडिया नहीं मिला।' });
      return;
    }
    const allowed =
      caller.role === 'admitter' || item.ownerId === caller.uid || item.allowedViewerUids.includes(caller.uid);
    if (!allowed) {
      res.status(403).json({ error: 'Access denied to private media' });
      return;
    }

    const resolved = resolveConfinedPath(PRIVATE_UPLOAD_DIR, filename);
    if (!resolved || !filename.startsWith(mediaId)) {
      res.status(400).json({ error: 'Invalid private media reference' });
      return;
    }
    streamFileWithRange(req, res, resolved, true);
  });

  // ===== SOCIAL: FOLLOWS, FRIENDS, NOTIFICATIONS, REPORTS =====
  app.post('/api/social/follow/:targetUid', requireAuth, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    const target = store.users.find((u) => u.uid === req.params.targetUid);
    if (!target || target.uid === caller.uid) {
      res.status(400).json({ error: 'अमान्य यूजर।' });
      return;
    }
    const existingIdx = store.follows.findIndex(
      (f) => f.followerId === caller.uid && f.targetId === target.uid
    );
    if (existingIdx !== -1) {
      store.follows.splice(existingIdx, 1);
      caller.followingCount = Math.max(0, caller.followingCount - 1);
      target.followersCount = Math.max(0, target.followersCount - 1);
      saveStore(store);
      res.json({ following: false });
      return;
    }
    store.follows.push({
      followerId: caller.uid,
      targetId: target.uid,
      followerName: caller.displayName,
      followerAvatar: caller.avatarUrl,
      targetName: target.displayName,
      targetAvatar: target.avatarUrl,
      createdAtMs: Date.now(),
    });
    caller.followingCount += 1;
    target.followersCount += 1;
    addNotification({
      recipientId: target.uid,
      actor: caller,
      type: 'follow',
      message: `${caller.displayName} ने आपको फॉलो किया`,
    });
    saveStore(store);
    res.json({ following: true });
  });

  app.post('/api/social/friend-request/:targetUid', requireAuth, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    const target = store.users.find((u) => u.uid === req.params.targetUid);
    if (!target || target.uid === caller.uid) {
      res.status(400).json({ error: 'अमान्य यूजर।' });
      return;
    }
    const existing = store.friendRequests.find(
      (r) =>
        (r.fromUid === caller.uid && r.toUid === target.uid) ||
        (r.fromUid === target.uid && r.toUid === caller.uid)
    );
    if (existing) {
      res.json({ request: existing });
      return;
    }
    const now = Date.now();
    const reqItem: StoredFriendRequest = {
      fromUid: caller.uid,
      toUid: target.uid,
      fromName: caller.displayName,
      fromAvatar: caller.avatarUrl,
      toName: target.displayName,
      toAvatar: target.avatarUrl,
      status: 'pending',
      createdAtMs: now,
      updatedAtMs: now,
    };
    store.friendRequests.unshift(reqItem);
    addNotification({
      recipientId: target.uid,
      actor: caller,
      type: 'friend_request',
      message: `${caller.displayName} ने आपको फ्रेंड रिक्वेस्ट भेजी है`,
    });
    saveStore(store);
    res.json({ request: reqItem });
  });

  app.post('/api/social/friend-request/:fromUid/respond', requireAuth, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    const status = req.body?.status === 'accepted' ? 'accepted' : 'rejected';
    const item = store.friendRequests.find(
      (r) => r.fromUid === req.params.fromUid && r.toUid === caller.uid && r.status === 'pending'
    );
    if (!item) {
      res.status(404).json({ error: 'रिक्वेस्ट नहीं मिली।' });
      return;
    }
    item.status = status;
    item.updatedAtMs = Date.now();
    if (status === 'accepted') {
      addNotification({
        recipientId: item.fromUid,
        actor: caller,
        type: 'friend_accept',
        message: `${caller.displayName} ने आपकी फ्रेंड रिक्वेस्ट स्वीकार कर ली है`,
      });
    }
    saveStore(store);
    res.json({ request: item });
  });

  app.post('/api/notifications/read-all', requireAuth, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    for (const n of store.notifications) {
      if (n.recipientId === caller.uid) n.read = true;
    }
    saveStore(store);
    res.json({ ok: true });
  });

  app.post('/api/reports', requireAuth, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    const targetType = req.body?.targetType === 'user' ? 'user' : 'post';
    const targetId = String(req.body?.targetId || '').slice(0, 128);
    const reason = String(req.body?.reason || '').trim().slice(0, 300);
    if (!targetId || !reason) {
      res.status(400).json({ error: 'रिपोर्ट का कारण लिखें।' });
      return;
    }
    const now = Date.now();
    store.reports.unshift({
      id: makeId('rep'),
      reporterId: caller.uid,
      reporterName: caller.displayName,
      targetType,
      targetId,
      reason,
      status: 'open',
      createdAtMs: now,
      updatedAtMs: now,
    });
    saveStore(store);
    res.json({ ok: true });
  });

  // ===== ADMITTER PROFILE & APPROVAL CONTROL PANEL =====
  app.get('/api/admitter/dashboard', requireAdmitter, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    const allUsers = store.users.map((u) => serializeUser(u, true));
    const pendingPosts = store.posts
      .filter((p) => p.status === 'pending_approval')
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .map((p) => serializePost(p, caller.uid));
    const allPosts = store.posts
      .slice()
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .map((p) => serializePost(p, caller.uid));
    const pendingLinks = store.linkMemories.filter((l) => l.status === 'pending_approval');

    res.json({
      admitter: serializeUser(caller, true),
      appSettings: serializeAppSettings(store.appSettings),
      securityLogs: store.securityLogs.slice(0, 80),
      admissionRequests: store.admissionRequests,
      users: allUsers,
      pendingPosts,
      posts: allPosts,
      pendingLinks,
      reports: store.reports,
    });
  });

  app.patch('/api/admitter/settings', requireAdmitter, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    const nextSettings = sanitizeAppSettingsPatch(
      { ...(req.body || {}), updatedBy: caller.displayName },
      store.appSettings
    );
    store.appSettings = nextSettings;
    addSecurityLog({
      actor: caller,
      action: 'settings_update',
      targetLabel: 'ऐप सेटिंग्स व बैकग्राउंड',
      details: `बैकग्राउंड: ${nextSettings.backgroundPreset} · मेंटेनेंस: ${nextSettings.maintenanceMode ? 'चालू' : 'बंद'}`,
    });
    saveStore(store);
    const serialized = serializeAppSettings(nextSettings);
    broadcastLiveEvent('settings_updated', { appSettings: serialized });
    broadcastLiveEvent('feed_updated', { reason: 'settings_updated' });
    res.json({ appSettings: serialized });
  });

  app.post('/api/admitter/clear-gallery', requireAdmitter, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    const includeTextPosts = Boolean(req.body?.includeTextPosts);
    const includeStories = req.body?.includeStories !== false;
    const beforePosts = store.posts.length;
    store.posts = store.posts.filter((p) =>
      includeTextPosts ? false : p.mediaType !== 'photo' && p.mediaType !== 'video' && p.mediaType !== 'audio'
    );
    const deletedPostsCount = beforePosts - store.posts.length;
    let deletedStoriesCount = 0;
    if (includeStories) {
      deletedStoriesCount = store.stories.length;
      store.stories = [];
    }
    store.appSettings = sanitizeAppSettingsPatch(
      { hideBundledSeeds: true, updatedBy: caller.displayName },
      store.appSettings
    );
    store.curatedSeedVersion = 2;
    addSecurityLog({
      actor: caller,
      action: 'post_moderate',
      targetLabel: 'गैलरी खाली की गई',
      details: `${deletedPostsCount} पोस्ट व ${deletedStoriesCount} स्टोरी हटाई गईं`,
    });
    saveStore(store);
    const serialized = serializeAppSettings(store.appSettings);
    broadcastLiveEvent('settings_updated', { appSettings: serialized });
    broadcastLiveEvent('feed_updated', { reason: 'gallery_cleared' });
    res.json({
      ok: true,
      deletedPostsCount,
      deletedStoriesCount,
      appSettings: serialized,
    });
  });

  app.post(
    '/api/admitter/background-upload',
    requireAdmitter,
    uploadPublicDisk.single('file'),
    (req: Request, res: Response) => {
      const caller = (req as Request & { caller: StoredUser }).caller;
      if (!req.file) {
        res.status(400).json({ error: 'कृपया बैकग्राउंड इमेज चुनें।' });
        return;
      }
      const bgCheck = validateMediaFileForType('photo', {
        name: req.file.originalname,
        type: req.file.mimetype,
      });
      if (!bgCheck.ok) {
        fs.unlink(req.file.path, () => {});
        res.status(400).json({ error: bgCheck.error });
        return;
      }
      const rawUrl = `/api/media/${req.file.filename}`;
      store.appSettings = sanitizeAppSettingsPatch(
        {
          customBackgroundUrl: rawUrl,
          backgroundPreset: 'custom_image',
          updatedBy: caller.displayName,
        },
        store.appSettings
      );
      addSecurityLog({
        actor: caller,
        action: 'settings_update',
        targetLabel: 'कस्टम बैकग्राउंड',
        details: 'एडमिटर ने नया ऐप बैकग्राउंड फोटो अपलोड किया।',
      });
      saveStore(store);
      const serialized = serializeAppSettings(store.appSettings);
      broadcastLiveEvent('settings_updated', { appSettings: serialized });
      res.json({ appSettings: serialized, url: serialized.customBackgroundUrl });
    }
  );

  app.post('/api/admitter/credentials', requireAdmitter, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    const envPassword = (process.env.ADMITTER_PASSWORD || '').trim();
    const nextMobile = normalizeMobile(String(req.body?.mobile || ''));
    const nextPassword = String(req.body?.password || '');
    const nextDisplayName = String(req.body?.displayName || '').trim();

    if (nextDisplayName) {
      caller.displayName = nextDisplayName.slice(0, 80);
    }
    if (nextMobile.length >= 8) {
      caller.mobile = nextMobile;
      if (store.admitterAuth) store.admitterAuth.mobile = nextMobile;
    }
    if (nextPassword) {
      if (envPassword) {
        res.status(400).json({ error: 'एनवायरनमेंट पासवर्ड सक्रिय होने के कारण पासवर्ड यहाँ से नहीं बदला जा सकता।' });
        return;
      }
      if (nextPassword.length < 6) {
        res.status(400).json({ error: 'पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।' });
        return;
      }
      const { salt, hash } = hashPassword(nextPassword);
      store.admitterAuth = {
        mobile: caller.mobile,
        passwordSalt: salt,
        passwordHash: hash,
        claimedAtMs: store.admitterAuth?.claimedAtMs || Date.now(),
      };
    }
    caller.updatedAtMs = Date.now();
    addSecurityLog({
      actor: caller,
      action: 'settings_update',
      targetLabel: 'एडमिटर सुरक्षा विवरण',
      details: 'एडमिटर प्रोफ़ाइल या पासवर्ड अपडेट किया गया।',
    });
    saveStore(store);
    res.json({ admitter: serializeUser(caller, true) });
  });

  app.post('/api/admitter/approve-user', requireAdmitter, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    const uid = String(req.body?.uid || '');
    const user = store.users.find((u) => u.uid === uid && u.role !== 'admitter');
    if (!user) {
      res.status(404).json({ error: 'यूजर नहीं मिला।' });
      return;
    }

    const approve = Boolean(req.body?.approve);
    const permsInput = req.body?.permissions || {};
    const permissions: UserPermissions = approve
      ? normalizePermissions(permsInput, DEFAULT_USER_PERMISSIONS)
      : { ...RESTRICTED_USER_PERMISSIONS };

    const now = Date.now();
    user.isApproved = approve;
    if (approve) {
      user.isBlocked = false;
      user.blockedReason = '';
      user.blockedAt = null;
    }
    user.permissions = permissions;
    user.approvedBy = approve ? caller.displayName : '';
    user.approvedAt = approve ? now : null;
    user.updatedAtMs = now;

    const admReq = store.admissionRequests.find((r) => r.uid === uid);
    if (admReq) {
      admReq.status = approve ? 'approved' : 'rejected';
      admReq.permissions = { ...permissions };
      admReq.updatedAtMs = now;
    }

    const grantedLabels: string[] = [];
    if (permissions.canViewGallery) grantedLabels.push('गैलरी देखना');
    if (permissions.canUploadPhotos) grantedLabels.push('फ़ोटो अपलोड');
    if (permissions.canUploadVideoAudio) grantedLabels.push('वीडियो व ऑडियो अपलोड');
    if (permissions.canPostFeed) grantedLabels.push('पोस्ट व श्लोक');
    if (permissions.canUsePrivateVault) grantedLabels.push('प्राइवेट वॉल्ट');
    if (permissions.canDownloadMedia) grantedLabels.push('डाउनलोड');

    addNotification({
      recipientId: uid,
      actor: caller,
      type: 'system',
      message: approve
        ? `बधाई हो! एडमिटर ने आपको एडमिट किया है। स्वीकृत अनुमतियां: ${grantedLabels.join(', ') || 'गैलरी देखना'}`
        : 'एडमिटर द्वारा आपकी अपलोड/गैलरी अनुमति रोक दी गई है।',
    });

    addSecurityLog({
      actor: caller,
      action: approve ? 'admit' : 'revoke',
      targetLabel: `${user.displayName} (@${user.username})`,
      details: approve
        ? `एडमिट किया गया (${grantedLabels.join(', ') || 'सीमित'})`
        : 'एडमिशन अनुमति रोकी गई',
    });

    saveStore(store);
    broadcastLiveEvent(
      'user_status_changed',
      { uid: user.uid, isApproved: user.isApproved, isBlocked: user.isBlocked, blockedReason: '' },
      user.uid
    );
    res.json({ user: serializeUser(user, true) });
  });

  app.post('/api/admitter/block-user', requireAdmitter, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    const uid = String(req.body?.uid || '');
    const user = store.users.find((u) => u.uid === uid && u.role !== 'admitter');
    if (!user) {
      res.status(404).json({ error: 'यूजर नहीं मिला।' });
      return;
    }
    const nextBlocked = Boolean(req.body?.isBlocked);
    const reason = String(req.body?.reason || '').trim().slice(0, 240);

    user.isBlocked = nextBlocked;
    user.blockedReason = nextBlocked
      ? reason || 'आपका खाता एडमिटर द्वारा सुरक्षा कारणों से ब्लॉक किया गया है।'
      : '';
    user.blockedAt = nextBlocked ? Date.now() : null;
    user.sessionVersion = (user.sessionVersion || 1) + (nextBlocked ? 1 : 0);
    user.updatedAtMs = Date.now();

    addSecurityLog({
      actor: caller,
      action: nextBlocked ? 'block' : 'unblock',
      targetLabel: `${user.displayName} (@${user.username})`,
      details: nextBlocked
        ? `ब्लॉक किया गया: ${user.blockedReason}`
        : 'अनब्लॉक किया गया — लॉगिन पुनः सक्रिय',
    });

    saveStore(store);
    broadcastLiveEvent(
      'user_status_changed',
      {
        uid: user.uid,
        isApproved: user.isApproved,
        isBlocked: user.isBlocked,
        blockedReason: user.blockedReason,
      },
      user.uid
    );
    broadcastLiveEvent('feed_updated', { reason: 'user_block_toggled' });
    res.json({ user: serializeUser(user, true) });
  });

  app.post('/api/admitter/reset-user-password', requireAdmitter, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    const uid = String(req.body?.uid || '');
    const newPassword = String(req.body?.newPassword || '');
    const user = store.users.find((u) => u.uid === uid && u.role !== 'admitter');
    if (!user) {
      res.status(404).json({ error: 'यूजर नहीं मिला।' });
      return;
    }
    if (newPassword.length < 6) {
      res.status(400).json({ error: 'नया पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।' });
      return;
    }
    const { salt, hash } = hashPassword(newPassword);
    user.passwordSalt = salt;
    user.passwordHash = hash;
    user.sessionVersion = (user.sessionVersion || 1) + 1;
    user.updatedAtMs = Date.now();

    addSecurityLog({
      actor: caller,
      action: 'password_reset',
      targetLabel: `${user.displayName} (@${user.username})`,
      details: 'एडमिटर द्वारा सदस्य का पासवर्ड रीसेट किया गया।',
    });
    saveStore(store);
    res.json({ ok: true });
  });

  app.delete('/api/admitter/users/:uid', requireAdmitter, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    const uid = String(req.params.uid || '');
    const user = store.users.find((u) => u.uid === uid && u.role !== 'admitter');
    if (!user) {
      res.status(404).json({ error: 'यूजर नहीं मिला।' });
      return;
    }
    store.users = store.users.filter((u) => u.uid !== uid);
    store.admissionRequests = store.admissionRequests.filter((r) => r.uid !== uid);
    store.follows = store.follows.filter((f) => f.followerId !== uid && f.targetId !== uid);
    store.friendRequests = store.friendRequests.filter((r) => r.fromUid !== uid && r.toUid !== uid);
    addSecurityLog({
      actor: caller,
      action: 'user_delete',
      targetLabel: `${user.displayName} (@${user.username})`,
      details: 'एडमिटर द्वारा सदस्य खाता हटाया गया।',
    });
    saveStore(store);
    broadcastLiveEvent(
      'user_status_changed',
      { uid, isApproved: false, isBlocked: true, blockedReason: 'खाता हटा दिया गया है।' },
      uid
    );
    res.json({ ok: true });
  });

  app.post('/api/admitter/approve-post', requireAdmitter, (req: Request, res: Response) => {
    const caller = (req as Request & { caller: StoredUser }).caller;
    const postId = String(req.body?.postId || '');
    const status = req.body?.status === 'active' ? 'active' : 'removed';
    const post = store.posts.find((p) => p.id === postId);
    if (!post) {
      res.status(404).json({ error: 'पोस्ट नहीं मिली।' });
      return;
    }
    post.status = status;
    if (typeof req.body?.isFeatured === 'boolean') post.isFeatured = req.body.isFeatured;
    if (typeof req.body?.isCloudGallery === 'boolean') post.isCloudGallery = req.body.isCloudGallery;
    post.updatedAtMs = Date.now();

    addNotification({
      recipientId: post.authorId,
      actor: caller,
      type: 'post_update',
      message:
        status === 'active'
          ? 'एडमिटर ने आपकी पोस्ट स्वीकृत कर दी है — अब यह सभी सदस्यों को दिखेगी।'
          : 'एडमिटर द्वारा आपकी पोस्ट अभी प्रकाशित नहीं की गई है।',
      targetPostId: post.id,
    });
    addSecurityLog({
      actor: caller,
      action: 'post_moderate',
      targetLabel: `${post.authorName} (${post.mediaType})`,
      details: status === 'active' ? 'पोस्ट सक्रिय/स्वीकृत की गई' : 'पोस्ट छिपाई/रोकी गई',
    });

    saveStore(store);
    broadcastLiveEvent('feed_updated', { reason: 'post_moderated', postId: post.id });
    res.json({ post: serializePost(post, caller.uid) });
  });

  app.post('/api/admitter/approve-link', requireAdmitter, (req: Request, res: Response) => {
    const linkId = String(req.body?.linkId || '');
    const approve = Boolean(req.body?.approve);
    const idx = store.linkMemories.findIndex((l) => l.id === linkId);
    if (idx === -1) {
      res.status(404).json({ error: 'लिंक नहीं मिला।' });
      return;
    }
    if (approve) {
      store.linkMemories[idx].status = 'active';
    } else {
      store.linkMemories.splice(idx, 1);
    }
    saveStore(store);
    broadcastLiveEvent('feed_updated', { reason: 'link_moderated' });
    res.json({ ok: true });
  });

  app.post('/api/admitter/resolve-report', requireAdmitter, (req: Request, res: Response) => {
    const reportId = String(req.body?.reportId || '');
    const status = req.body?.status === 'resolved' ? 'resolved' : 'dismissed';
    const removeTarget = Boolean(req.body?.removeTarget);
    const rep = store.reports.find((r) => r.id === reportId);
    if (!rep) {
      res.status(404).json({ error: 'रिपोर्ट नहीं मिली।' });
      return;
    }
    if (removeTarget && rep.targetType === 'post') {
      const p = store.posts.find((x) => x.id === rep.targetId);
      if (p) p.status = 'removed';
    }
    rep.status = status;
    rep.updatedAtMs = Date.now();
    saveStore(store);
    broadcastLiveEvent('feed_updated', { reason: 'report_resolved' });
    res.json({ ok: true });
  });

  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API मार्ग उपलब्ध नहीं है।' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    const indexHtmlPath = path.join(distPath, 'index.html');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      if (!fs.existsSync(indexHtmlPath)) {
        res.status(503).json({ error: 'ऐप बिल्ड (dist) उपलब्ध नहीं है। कृपया npm run build चलाएं।' });
        return;
      }
      res.sendFile(indexHtmlPath, (err) => {
        if (err && !res.headersSent) {
          res.status(500).json({ error: 'पेज लोड करने में समस्या हुई।' });
        }
      });
    });
  }

  // Global Express JSON error handler (prevents raw HTML stack traces on malformed JSON / upload errors)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    const errObj = err as { type?: string; status?: number; name?: string; message?: string } | null;
    if (errObj?.type === 'entity.parse.failed' || (err instanceof SyntaxError && errObj?.status === 400)) {
      res.status(400).json({ error: 'अमान्य JSON डेटा प्राप्त हुआ।' });
      return;
    }
    if (errObj?.type === 'entity.too.large' || errObj?.status === 413) {
      res.status(413).json({ error: 'डेटा आकार सीमा (4MB) से अधिक है।' });
      return;
    }
    if (err instanceof multer.MulterError || errObj?.message === 'अमान्य फ़ाइल फ़ॉर्मेट') {
      res.status(400).json({ error: errObj?.message || 'फ़ाइल अपलोड में त्रुटि हुई।' });
      return;
    }
    console.error('[Hamar Surta Server Error]', err);
    res.status(500).json({ error: 'सर्वर में आंतरिक त्रुटि हुई। कृपया पुनः प्रयास करें।' });
  });

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Hamar Surta server listening on http://localhost:${PORT}`);
  });
  // Allow unlimited-duration large film/photo uploads without premature socket timeout
  server.requestTimeout = 0;
}

startServer().catch((err) => {
  console.error('[Hamar Surta Fatal Startup Error]', err);
  process.exit(1);
});
