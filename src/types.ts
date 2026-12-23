export const FIELD_LIMITS = {
  displayNameMax: 80,
  usernameMin: 2,
  usernameMax: 40,
  bioMax: 300,
  cityMax: 80,
  artistSpecialtyMax: 80,
  phoneMax: 24,
  captionMax: 2000,
  commentMax: 500,
  storyCaptionMax: 250,
  privateTitleMax: 120,
  privateCaptionMax: 500,
  reportReasonMax: 300,
  playlistTitleMax: 80,
  playlistDescMax: 300,
  linkTitleMax: 120,
  linkDescMax: 400,
  notifMessageMax: 240,
  maxHashtags: 12,
  maxPrivateViewers: 30,
} as const;

export const USERNAME_PATTERN = /^[a-zA-Z0-9_.]+$/;
export const MOBILE_PATTERN = /^[0-9+\-\s]{8,20}$/;
export const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

export type MediaType = 'photo' | 'video' | 'audio' | 'text';

export type NavTab =
  | 'home'
  | 'photos'
  | 'cloud'
  | 'videos'
  | 'audio'
  | 'links'
  | 'chhattisgarh'
  | 'friends'
  | 'private'
  | 'notifications'
  | 'profile'
  | 'admin';

export type BackgroundPresetId =
  | 'warm_terracotta'
  | 'bastar_emerald'
  | 'mahanadi_sunset'
  | 'chitrakote_mist'
  | 'kosa_ivory'
  | 'chitrakote_photo'
  | 'folk_dance_photo'
  | 'custom_image';

export interface AppSettings {
  appTagline: string;
  welcomeTitle: string;
  announcementEnabled: boolean;
  announcementText: string;
  backgroundPreset: BackgroundPresetId;
  customBackgroundUrl: string;
  backgroundBlur: number;
  backgroundOverlayOpacity: number;
  accentColor: string;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  allowRegistrations: boolean;
  requirePostApproval: boolean;
  allowMemberDownloads: boolean;
  showCulturalMeter: boolean;
  culturalMeterGoal: number;
  hideBundledSeeds?: boolean;
  updatedAtMs: number;
  updatedBy: string;
}

export interface SecurityLogItem {
  id: string;
  actorUid: string;
  actorName: string;
  action: 'admit' | 'revoke' | 'block' | 'unblock' | 'password_reset' | 'settings_update' | 'post_moderate' | 'user_delete';
  targetLabel: string;
  details: string;
  createdAtMs: number;
}

export interface UserPermissions {
  canViewGallery: boolean;
  canUploadPhotos: boolean;
  canUploadVideoAudio: boolean;
  canPostFeed: boolean;
  canUsePrivateVault?: boolean;
  canDownloadMedia?: boolean;
}

export interface UserPublic {
  uid: string;
  displayName: string;
  username: string;
  mobile?: string;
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
  permissions: UserPermissions;
  admissionNote?: string;
  approvedBy?: string;
  approvedAt?: number | null;
  followersCount: number;
  followingCount: number;
  postsCount: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface PostItem {
  id: string;
  authorId: string;
  authorName: string;
  authorUsername: string;
  authorAvatar: string;
  mediaType: MediaType;
  mediaUrl: string;
  coverUrl: string;
  caption: string;
  album: string;
  playlist: string;
  chhattisgarhCategory: string;
  hashtags: string[];
  isCloudGallery?: boolean;
  isFullSize?: boolean;
  fileSizeBytes?: number;
  likesCount: number;
  commentsCount: number;
  sharesCount: number;
  likedByMe?: boolean;
  isFeatured: boolean;
  status: 'active' | 'pending_approval' | 'removed';
  createdAtMs: number;
  updatedAtMs: number;
}

export interface PostComment {
  id: string;
  postId: string;
  authorId: string;
  authorName: string;
  authorAvatar: string;
  text: string;
  createdAtMs: number;
}

export interface StoryItem {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatar: string;
  mediaType: 'photo' | 'video';
  mediaUrl: string;
  caption: string;
  createdAtMs: number;
  expiresAtMs: number;
}

export interface StoryView {
  uid: string;
  viewerName: string;
  viewerAvatar: string;
  viewedAtMs: number;
}

export interface StoryReaction {
  uid: string;
  reactorName: string;
  reactorAvatar: string;
  emoji: string;
  createdAtMs: number;
}

export interface PrivateMediaItem {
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

export interface FollowItem {
  followerId: string;
  targetId: string;
  followerName: string;
  followerAvatar: string;
  targetName: string;
  targetAvatar: string;
  createdAtMs: number;
}

export interface FriendRequestItem {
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

export interface NotificationItem {
  id: string;
  recipientId: string;
  actorId: string;
  actorName: string;
  actorAvatar: string;
  type:
    | 'like'
    | 'comment'
    | 'follow'
    | 'friend_request'
    | 'friend_accept'
    | 'story_reaction'
    | 'post_update'
    | 'system';
  message: string;
  targetPostId: string;
  read: boolean;
  createdAtMs: number;
}

export interface ReportItem {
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

export interface PlaylistItem {
  id: string;
  ownerId: string;
  ownerName: string;
  title: string;
  category: string;
  description: string;
  createdAtMs: number;
}

export interface AdmissionRequestItem {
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

export interface LinkMemoryItem {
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
