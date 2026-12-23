import type {
  AppSettings,
  BackgroundPresetId,
  PostItem,
  StoryItem,
  UserPermissions,
  UserPublic,
} from '../types';

export const DEFAULT_USER_PERMISSIONS: UserPermissions = {
  canViewGallery: true,
  canUploadPhotos: true,
  canUploadVideoAudio: true,
  canPostFeed: true,
  canUsePrivateVault: true,
  canDownloadMedia: true,
};

export const RESTRICTED_USER_PERMISSIONS: UserPermissions = {
  canViewGallery: false,
  canUploadPhotos: false,
  canUploadVideoAudio: false,
  canPostFeed: false,
  canUsePrivateVault: false,
  canDownloadMedia: false,
};

export const VIEW_ONLY_USER_PERMISSIONS: UserPermissions = {
  canViewGallery: true,
  canUploadPhotos: false,
  canUploadVideoAudio: false,
  canPostFeed: false,
  canUsePrivateVault: false,
  canDownloadMedia: true,
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  appTagline: 'छत्तीसगढ़ी माटी, संस्कृति अउ यादों की सुरक्षित धरोहर',
  welcomeTitle: 'हमर सुरता — सांस्कृतिक संग्रह अउ सुरक्षित यादें',
  announcementEnabled: true,
  announcementText:
    'जय जोहार! हमर सुरता में आपका स्वागत है — यहाँ केवल एडमिटर द्वारा स्वीकृत सदस्य ही सुंदर यादें, श्लोक और लोककला साझा करते हैं।',
  backgroundPreset: 'warm_terracotta',
  customBackgroundUrl: '',
  backgroundBlur: 8,
  backgroundOverlayOpacity: 78,
  accentColor: '#D95D24',
  maintenanceMode: false,
  maintenanceMessage:
    'हमर सुरता अभी एडमिटर द्वारा सुरक्षा एवं सौंदर्य अपडेट के लिए अस्थायी रूप से रोका गया है। कृपया कुछ समय बाद पुनः प्रयास करें।',
  allowRegistrations: true,
  requirePostApproval: false,
  allowMemberDownloads: true,
  showCulturalMeter: true,
  culturalMeterGoal: 100,
  hideBundledSeeds: false,
  updatedAtMs: 0,
  updatedBy: '',
};

export interface BackgroundPresetMeta {
  id: BackgroundPresetId;
  label: string;
  subtitle: string;
  lightBg: string;
  darkBg: string;
  previewGradient: string;
  imageUrl?: string;
}

export const BACKGROUND_PRESETS: BackgroundPresetMeta[] = [
  {
    id: 'warm_terracotta',
    label: 'गर्म माटी (टेराकोटा)',
    subtitle: 'छत्तीसगढ़ी माटी और कोसा का सौम्य स्पर्श',
    lightBg:
      'radial-gradient(circle at 12% 8%, rgba(217, 93, 36, 0.11), transparent 42%), radial-gradient(circle at 88% 18%, rgba(20, 108, 83, 0.10), transparent 46%), linear-gradient(180deg, #FAF6F0 0%, #F4EDE4 100%)',
    darkBg:
      'radial-gradient(circle at 15% 10%, rgba(217, 93, 36, 0.16), transparent 44%), radial-gradient(circle at 85% 18%, rgba(20, 108, 83, 0.16), transparent 46%), linear-gradient(180deg, #0E1015 0%, #13161E 100%)',
    previewGradient: 'linear-gradient(135deg, #FAF6F0 0%, #F3D9C6 55%, #D5EAE2 100%)',
  },
  {
    id: 'bastar_emerald',
    label: 'बस्तर हरियाली',
    subtitle: 'साल वनों और झरनों की शांत हरित आभा',
    lightBg:
      'radial-gradient(circle at 16% 12%, rgba(20, 108, 83, 0.14), transparent 45%), radial-gradient(circle at 84% 24%, rgba(16, 185, 129, 0.09), transparent 45%), linear-gradient(180deg, #F3F8F5 0%, #E9F2ED 100%)',
    darkBg:
      'radial-gradient(circle at 18% 12%, rgba(20, 108, 83, 0.22), transparent 48%), radial-gradient(circle at 85% 22%, rgba(16, 185, 129, 0.12), transparent 46%), linear-gradient(180deg, #0B1311 0%, #101B18 100%)',
    previewGradient: 'linear-gradient(135deg, #E8F5EE 0%, #B8E0CF 55%, #146C53 100%)',
  },
  {
    id: 'mahanadi_sunset',
    label: 'महानदी संध्या',
    subtitle: 'संध्या बेला की सुनहरी और केसरिया चमक',
    lightBg:
      'radial-gradient(circle at 20% 10%, rgba(232, 122, 43, 0.16), transparent 44%), radial-gradient(circle at 82% 20%, rgba(245, 158, 11, 0.12), transparent 46%), linear-gradient(180deg, #FFF9F2 0%, #FCEFE0 100%)',
    darkBg:
      'radial-gradient(circle at 18% 10%, rgba(232, 122, 43, 0.20), transparent 46%), radial-gradient(circle at 84% 20%, rgba(245, 158, 11, 0.14), transparent 46%), linear-gradient(180deg, #16100C 0%, #1C1410 100%)',
    previewGradient: 'linear-gradient(135deg, #FFF3E0 0%, #F8B878 52%, #D95D24 100%)',
  },
  {
    id: 'chitrakote_mist',
    label: 'चित्रकोट नील',
    subtitle: 'जलप्रपात और संध्या आकाश की नीली शांति',
    lightBg:
      'radial-gradient(circle at 15% 10%, rgba(37, 99, 235, 0.10), transparent 45%), radial-gradient(circle at 85% 20%, rgba(20, 108, 83, 0.10), transparent 45%), linear-gradient(180deg, #F4F7FB 0%, #EAEFF7 100%)',
    darkBg:
      'radial-gradient(circle at 15% 10%, rgba(59, 130, 246, 0.18), transparent 46%), radial-gradient(circle at 85% 20%, rgba(20, 108, 83, 0.16), transparent 46%), linear-gradient(180deg, #0B101B 0%, #111827 100%)',
    previewGradient: 'linear-gradient(135deg, #EEF4FF 0%, #BFD5F8 55%, #1E3A5F 100%)',
  },
  {
    id: 'kosa_ivory',
    label: 'कोसा स्वर्ण',
    subtitle: 'शाही कोसा सिल्क और हल्दी-चंदन आभा',
    lightBg:
      'radial-gradient(circle at 16% 10%, rgba(194, 130, 10, 0.13), transparent 46%), radial-gradient(circle at 86% 22%, rgba(217, 93, 36, 0.08), transparent 45%), linear-gradient(180deg, #FCFBF7 0%, #F5F0E3 100%)',
    darkBg:
      'radial-gradient(circle at 16% 10%, rgba(217, 155, 38, 0.16), transparent 46%), radial-gradient(circle at 86% 22%, rgba(217, 93, 36, 0.12), transparent 45%), linear-gradient(180deg, #14120D 0%, #1A1711 100%)',
    previewGradient: 'linear-gradient(135deg, #FCF8EC 0%, #EBD9A8 55%, #B7791F 100%)',
  },
  {
    id: 'chitrakote_photo',
    label: 'चित्रकोट जलप्रपात (फोटो)',
    subtitle: 'बस्तर के चित्रकोट जलप्रपात का लाइव बैकग्राउंड',
    lightBg: 'linear-gradient(180deg, #FAF6F0 0%, #F4EDE4 100%)',
    darkBg: 'linear-gradient(180deg, #0E1015 0%, #13161E 100%)',
    previewGradient: 'linear-gradient(135deg, #146C53 0%, #D95D24 100%)',
    imageUrl: './src/assets/images/cg_chitrakote_falls_1797066204959.jpg',
  },
  {
    id: 'folk_dance_photo',
    label: 'राउत नाचा विरासत (फोटो)',
    subtitle: 'छत्तीसगढ़ी लोकनृत्य और उत्सव की झलक',
    lightBg: 'linear-gradient(180deg, #FAF6F0 0%, #F4EDE4 100%)',
    darkBg: 'linear-gradient(180deg, #0E1015 0%, #13161E 100%)',
    previewGradient: 'linear-gradient(135deg, #D95D24 0%, #F59E0B 100%)',
    imageUrl: './src/assets/images/cg_folk_dance_1797066204684.jpg',
  },
  {
    id: 'custom_image',
    label: 'कस्टम बैकग्राउंड फोटो',
    subtitle: 'एडमिटर द्वारा अपलोड की गई विशेष तस्वीर',
    lightBg: 'linear-gradient(180deg, #FAF6F0 0%, #F4EDE4 100%)',
    darkBg: 'linear-gradient(180deg, #0E1015 0%, #13161E 100%)',
    previewGradient: 'linear-gradient(135deg, #334155 0%, #0F172A 100%)',
  },
];

export type AccessStatus =
  | 'admitter'
  | 'blocked'
  | 'maintenance'
  | 'pending_admission'
  | 'active';

export interface AccessEvaluation {
  status: AccessStatus;
  canAccessApp: boolean;
  canViewGallery: boolean;
  canUploadPhotos: boolean;
  canUploadVideoAudio: boolean;
  canPostFeed: boolean;
  canUsePrivateVault: boolean;
  canDownloadMedia: boolean;
  reason: string;
}

export function normalizePermissions(
  raw?: Partial<UserPermissions> | null,
  fallback: UserPermissions = RESTRICTED_USER_PERMISSIONS
): UserPermissions {
  return {
    canViewGallery:
      typeof raw?.canViewGallery === 'boolean' ? raw.canViewGallery : fallback.canViewGallery,
    canUploadPhotos:
      typeof raw?.canUploadPhotos === 'boolean' ? raw.canUploadPhotos : fallback.canUploadPhotos,
    canUploadVideoAudio:
      typeof raw?.canUploadVideoAudio === 'boolean'
        ? raw.canUploadVideoAudio
        : fallback.canUploadVideoAudio,
    canPostFeed:
      typeof raw?.canPostFeed === 'boolean' ? raw.canPostFeed : fallback.canPostFeed,
    canUsePrivateVault:
      typeof raw?.canUsePrivateVault === 'boolean'
        ? raw.canUsePrivateVault
        : fallback.canUsePrivateVault,
    canDownloadMedia:
      typeof raw?.canDownloadMedia === 'boolean'
        ? raw.canDownloadMedia
        : fallback.canDownloadMedia,
  };
}

export function evaluateUserAccess(
  user: Pick<UserPublic, 'role' | 'isApproved' | 'isBlocked' | 'blockedReason' | 'permissions'>,
  settings: Pick<AppSettings, 'maintenanceMode' | 'maintenanceMessage' | 'allowMemberDownloads'>
): AccessEvaluation {
  if (user.role === 'admitter') {
    return {
      status: 'admitter',
      canAccessApp: true,
      canViewGallery: true,
      canUploadPhotos: true,
      canUploadVideoAudio: true,
      canPostFeed: true,
      canUsePrivateVault: true,
      canDownloadMedia: true,
      reason: 'मुख्य एडमिटर पूर्ण नियंत्रण',
    };
  }

  if (user.isBlocked) {
    return {
      status: 'blocked',
      canAccessApp: false,
      canViewGallery: false,
      canUploadPhotos: false,
      canUploadVideoAudio: false,
      canPostFeed: false,
      canUsePrivateVault: false,
      canDownloadMedia: false,
      reason:
        user.blockedReason?.trim() ||
        'आपका खाता एडमिटर द्वारा ब्लॉक किया गया है। अनब्लॉक होने पर ही आप पुनः लॉगिन कर सकेंगे।',
    };
  }

  if (settings.maintenanceMode) {
    return {
      status: 'maintenance',
      canAccessApp: false,
      canViewGallery: false,
      canUploadPhotos: false,
      canUploadVideoAudio: false,
      canPostFeed: false,
      canUsePrivateVault: false,
      canDownloadMedia: false,
      reason:
        settings.maintenanceMessage?.trim() ||
        'ऐप अभी एडमिटर द्वारा अस्थायी रूप से रोका गया है।',
    };
  }

  const perms = normalizePermissions(user.permissions, RESTRICTED_USER_PERMISSIONS);
  if (!user.isApproved || !perms.canViewGallery) {
    return {
      status: 'pending_admission',
      canAccessApp: false,
      canViewGallery: false,
      canUploadPhotos: false,
      canUploadVideoAudio: false,
      canPostFeed: false,
      canUsePrivateVault: false,
      canDownloadMedia: false,
      reason: 'एडमिटर की स्वीकृति (Admission) मिलने के बाद ही गैलरी व फ़ीड खुलेगा।',
    };
  }

  return {
    status: 'active',
    canAccessApp: true,
    canViewGallery: perms.canViewGallery,
    canUploadPhotos: perms.canUploadPhotos,
    canUploadVideoAudio: perms.canUploadVideoAudio,
    canPostFeed: perms.canPostFeed,
    canUsePrivateVault: Boolean(perms.canUsePrivateVault),
    canDownloadMedia: Boolean(settings.allowMemberDownloads && perms.canDownloadMedia),
    reason: 'स्वीकृत सदस्य',
  };
}

export function stripInternalMediaSignature(url: string): string {
  const trimmed = String(url || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/api/media/') || trimmed.startsWith('/api/private-media/')) {
    return trimmed.split('?')[0];
  }
  return trimmed;
}

export function resolveAssetUrl(url: string): string {
  if (!url) return '';
  if (url.startsWith('/src/assets/') || url.startsWith('/assets/')) {
    return `.${url}`;
  }
  return url;
}

export function resolveBackgroundPresentation(
  settings: AppSettings,
  theme: 'light' | 'dark'
): {
  backgroundStyle: string;
  backgroundImageUrl: string;
  blurPx: number;
  overlayOpacity: number;
} {
  const preset =
    BACKGROUND_PRESETS.find((p) => p.id === settings.backgroundPreset) || BACKGROUND_PRESETS[0];

  const customUrl =
    settings.backgroundPreset === 'custom_image' ? settings.customBackgroundUrl.trim() : '';
  const imageUrl = resolveAssetUrl(customUrl || preset.imageUrl || '');

  return {
    backgroundStyle: theme === 'dark' ? preset.darkBg : preset.lightBg,
    backgroundImageUrl: imageUrl,
    blurPx: Math.min(24, Math.max(0, Number(settings.backgroundBlur ?? 8))),
    overlayOpacity: Math.min(95, Math.max(20, Number(settings.backgroundOverlayOpacity ?? 78))),
  };
}

export function computeCulturalMeter(
  posts: Array<Pick<PostItem, 'mediaType' | 'chhattisgarhCategory' | 'likesCount' | 'commentsCount' | 'sharesCount'>>,
  users: Array<Pick<UserPublic, 'isApproved' | 'isBlocked' | 'role'>>,
  stories: Array<Pick<StoryItem, 'id'>>,
  goal = 100
): {
  photosCount: number;
  shlokCount: number;
  audioVideoCount: number;
  admittedMembersCount: number;
  engagementCount: number;
  percent: number;
} {
  const photosCount = posts.filter((p) => p.mediaType === 'photo').length;
  const shlokCount = posts.filter((p) => p.chhattisgarhCategory === 'श्लोक अउ दोहा').length;
  const audioVideoCount = posts.filter(
    (p) => p.mediaType === 'audio' || p.mediaType === 'video'
  ).length;
  const admittedMembersCount = users.filter(
    (u) => u.role !== 'admitter' && u.isApproved && !u.isBlocked
  ).length;
  const engagementCount = posts.reduce(
    (acc, p) => acc + (p.likesCount || 0) + (p.commentsCount || 0) + (p.sharesCount || 0),
    0
  );

  const rawPoints =
    posts.length * 7 + shlokCount * 10 + stories.length * 4 + engagementCount * 2 + admittedMembersCount * 5;
  const safeGoal = Math.max(20, goal || 100);
  const percent = Math.min(100, Math.max(12, Math.round((rawPoints / safeGoal) * 100)));

  return {
    photosCount,
    shlokCount,
    audioVideoCount,
    admittedMembersCount,
    engagementCount,
    percent,
  };
}

export function sanitizeAppSettingsPatch(
  patch: Partial<AppSettings>,
  current: AppSettings
): AppSettings {
  const validPresetIds = new Set<BackgroundPresetId>(BACKGROUND_PRESETS.map((p) => p.id));
  const nextPreset =
    patch.backgroundPreset && validPresetIds.has(patch.backgroundPreset)
      ? patch.backgroundPreset
      : current.backgroundPreset;

  const allowedAccents = new Set(['#D95D24', '#146C53', '#C2820A', '#3B4CCA', '#B91C1C']);
  const nextAccent =
    patch.accentColor && allowedAccents.has(patch.accentColor)
      ? patch.accentColor
      : current.accentColor;

  return {
    appTagline: String(patch.appTagline ?? current.appTagline).trim().slice(0, 140) || current.appTagline,
    welcomeTitle:
      String(patch.welcomeTitle ?? current.welcomeTitle).trim().slice(0, 120) || current.welcomeTitle,
    announcementEnabled:
      typeof patch.announcementEnabled === 'boolean'
        ? patch.announcementEnabled
        : current.announcementEnabled,
    announcementText: String(patch.announcementText ?? current.announcementText).trim().slice(0, 300),
    backgroundPreset: nextPreset,
    customBackgroundUrl:
      typeof patch.customBackgroundUrl === 'string'
        ? stripInternalMediaSignature(patch.customBackgroundUrl).slice(0, 1000)
        : current.customBackgroundUrl,
    backgroundBlur: Math.min(
      24,
      Math.max(0, Number(patch.backgroundBlur ?? current.backgroundBlur) || 0)
    ),
    backgroundOverlayOpacity: Math.min(
      95,
      Math.max(20, Number(patch.backgroundOverlayOpacity ?? current.backgroundOverlayOpacity) || 78)
    ),
    accentColor: nextAccent,
    maintenanceMode:
      typeof patch.maintenanceMode === 'boolean' ? patch.maintenanceMode : current.maintenanceMode,
    maintenanceMessage: String(patch.maintenanceMessage ?? current.maintenanceMessage)
      .trim()
      .slice(0, 300),
    allowRegistrations:
      typeof patch.allowRegistrations === 'boolean'
        ? patch.allowRegistrations
        : current.allowRegistrations,
    requirePostApproval:
      typeof patch.requirePostApproval === 'boolean'
        ? patch.requirePostApproval
        : current.requirePostApproval,
    allowMemberDownloads:
      typeof patch.allowMemberDownloads === 'boolean'
        ? patch.allowMemberDownloads
        : current.allowMemberDownloads,
    showCulturalMeter:
      typeof patch.showCulturalMeter === 'boolean'
        ? patch.showCulturalMeter
        : current.showCulturalMeter,
    culturalMeterGoal: Math.min(
      500,
      Math.max(20, Number(patch.culturalMeterGoal ?? current.culturalMeterGoal) || 100)
    ),
    hideBundledSeeds:
      typeof patch.hideBundledSeeds === 'boolean'
        ? patch.hideBundledSeeds
        : Boolean(current.hideBundledSeeds),
    updatedAtMs: Date.now(),
    updatedBy: String(patch.updatedBy ?? current.updatedBy).slice(0, 80),
  };
}

export function parseCookieValue(cookieHeader: string | undefined, name: string): string {
  if (!cookieHeader || !name) return '';
  const prefix = `${name}=`;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed.startsWith(prefix)) continue;
    const raw = trimmed.slice(prefix.length);
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return '';
}

