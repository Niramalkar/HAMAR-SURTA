import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  apiFetch,
  downloadProtectedFile,
  formatBytes,
  formatHindiDateTime,
  openLiveEventStream,
  setAuthToken,
} from './services/api';
import {
  hasSavedFirebaseCloudSession,
  isFirebaseCloudMode,
  restoreFirebaseCloudSession,
  signOutFirebaseCloud,
} from './services/firebaseCloudBridge';
import {
  DEFAULT_APP_SETTINGS,
  computeCulturalMeter,
  evaluateUserAccess,
  resolveBackgroundPresentation,
} from './utils/accessControl';
import { isNssGalleryPost } from './utils/nssGallerySeed';
import { removeHiddenBundledId } from './utils/galleryPin';
import {
  type MediaPreferences,
  clearLocalTrashEntries,
  computeNextVisibleCount,
  loadMediaPreferences,
  loadSavedPostIds,
  pushLocalTrashEntry,
  removeLocalTrashEntry,
  toggleSavedPostId,
  updateMediaPreference,
} from './utils/mediaHub';
import {
  type AppSettings,
  type FollowItem,
  type FriendRequestItem,
  type LinkMemoryItem,
  type MediaType,
  type NavTab,
  type NotificationItem,
  type PlaylistItem,
  type PostItem,
  type StoryItem,
  type UserPublic,
} from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { BrandLogo } from './components/BrandLogo';
import { AuthGate } from './components/AuthGate';
import { StoriesBar } from './components/StoriesBar';
import { PostCard } from './components/PostCard';
import { ComposerModal } from './components/ComposerModal';
import { StoryCreatorModal } from './components/StoryCreatorModal';
import { AdmissionGateBanner } from './components/AdmissionGateBanner';
import { QrPhotoModal } from './components/QrPhotoModal';

const PhotoGalleryView = lazy(() =>
  import('./components/PhotoGalleryView').then((m) => ({ default: m.PhotoGalleryView }))
);
const VideoSectionView = lazy(() =>
  import('./components/VideoSectionView').then((m) => ({ default: m.VideoSectionView }))
);
const AudioSectionView = lazy(() =>
  import('./components/AudioSectionView').then((m) => ({ default: m.AudioSectionView }))
);
const ChhattisgarhHubView = lazy(() =>
  import('./components/ChhattisgarhHubView').then((m) => ({ default: m.ChhattisgarhHubView }))
);
const FriendsFollowView = lazy(() =>
  import('./components/FriendsFollowView').then((m) => ({ default: m.FriendsFollowView }))
);
const PrivateVaultView = lazy(() =>
  import('./components/PrivateVaultView').then((m) => ({ default: m.PrivateVaultView }))
);
const NotificationsView = lazy(() =>
  import('./components/NotificationsView').then((m) => ({ default: m.NotificationsView }))
);
const ProfileView = lazy(() =>
  import('./components/ProfileView').then((m) => ({ default: m.ProfileView }))
);
const AdminPanelView = lazy(() =>
  import('./components/AdminPanelView').then((m) => ({ default: m.AdminPanelView }))
);
const LinkMemoriesView = lazy(() =>
  import('./components/LinkMemoriesView').then((m) => ({ default: m.LinkMemoriesView }))
);
import { PhotoLightboxModal } from './components/PhotoLightboxModal';
import { ReelsViewerModal } from './components/ReelsViewerModal';
import { UploadStatusBanner } from './components/UploadStatusBanner';
import { isReelPost } from './utils/reelsEngine';
import { ResolvedImg } from './components/ResolvedMedia';
import { useResolvedMediaUrl } from './hooks/useResolvedMediaUrl';
import { resolvePlayableMediaUrl } from './utils/cloudMediaCache';
import {
  Home,
  Image as ImageIcon,
  Cloud,
  Video,
  Music,
  Link2,
  Sparkles,
  Users,
  Lock,
  Bell,
  User as UserIcon,
  ShieldCheck,
  Search,
  Plus,
  Sun,
  Moon,
  Pause,
  Play,
  X,
  Ban,
  Gauge,
  LogOut,
  Download,
  QrCode,
  AlertCircle,
  BookOpen,
  WifiOff,
  RefreshCw,
} from 'lucide-react';

const THEME_KEY = 'hamar_surta_theme';

interface FeedResponse {
  approved: boolean;
  maintenanceMode?: boolean;
  appSettings?: AppSettings;
  user: UserPublic;
  posts: PostItem[];
  stories: StoryItem[];
  users: UserPublic[];
  playlists: PlaylistItem[];
  links: LinkMemoryItem[];
  following: FollowItem[];
  followers: FollowItem[];
  friendRequests: FriendRequestItem[];
  notifications: NotificationItem[];
}

function MainApp() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem(THEME_KEY);
        if (saved === 'dark' || saved === 'light') return saved;
      } catch {
        // Ignore storage errors
      }
    }
    return 'light';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  const toggleTheme = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'));

  const [appSettings, setAppSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);

  useEffect(() => {
    let active = true;
    (async () => {
      let loadedSettings = false;
      try {
        const applySessionUser = (u: UserPublic, token?: string) => {
          if (token) setAuthToken(token);
          setProfile(u);
          setFeedApproved(
            u.role === 'admitter' ||
              (u.isApproved && Boolean(u.permissions?.canViewGallery))
          );
        };

        const cloudUser = await restoreFirebaseCloudSession();
        if (!active) return;
        if (cloudUser) {
          applySessionUser(cloudUser);
        } else if (!hasSavedFirebaseCloudSession()) {
          const session = await apiFetch<{
            authenticated?: boolean;
            token?: string;
            user?: UserPublic | null;
            appSettings?: AppSettings;
          }>('/api/auth/session').catch(() => null);
          if (!active) return;
          if (session?.appSettings) {
            setAppSettings(session.appSettings);
            loadedSettings = true;
          }
          if (session?.authenticated && session.user) {
            applySessionUser(session.user, session.token);
            return;
          }
        }
      } catch {
        // Ignore session restoration failures on unauthenticated load
      }
      if (!active || loadedSettings) return;
      try {
        const res = await apiFetch<{ appSettings: AppSettings }>('/api/app-settings');
        if (active && res.appSettings) setAppSettings(res.appSettings);
      } catch {
        // Ignore app-settings fallback error
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Public QR Photo View state (?photo=...&qrSig=...)
  const [qrSharedPost, setQrSharedPost] = useState<PostItem | null>(null);
  const [qrSharedLoading, setQrSharedLoading] = useState(false);
  const [qrSharedError, setQrSharedError] = useState('');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const photoId = params.get('photo');
    const qrSig = params.get('qrSig');
    if (!photoId || !qrSig) return;

    setQrSharedLoading(true);
    apiFetch<{ post: PostItem }>(
      `/api/qr-photo/${encodeURIComponent(photoId)}?qrSig=${encodeURIComponent(qrSig)}`
    )
      .then((res) => {
        setQrSharedPost(res.post);
      })
      .catch((err) => {
        setQrSharedError(err instanceof Error ? err.message : 'QR फ़ोटो लोड नहीं हो सका।');
      })
      .finally(() => {
        setQrSharedLoading(false);
      });
  }, []);

  const closeQrSharedView = () => {
    setQrSharedPost(null);
    setQrSharedError('');
    if (window.location.search) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  };

  // Auth & Feed state
  const [profile, setProfile] = useState<UserPublic | null>(null);
  const [feedApproved, setFeedApproved] = useState<boolean>(false);
  const [pendingAdmissionsCount, setPendingAdmissionsCount] = useState<number>(0);
  const isAdmin = profile?.role === 'admitter';

  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [viewedUserUid, setViewedUserUid] = useState<string | null>(null);

  const [posts, setPosts] = useState<PostItem[]>([]);
  const [stories, setStories] = useState<StoryItem[]>([]);
  const [users, setUsers] = useState<UserPublic[]>([]);
  const [playlists, setPlaylists] = useState<PlaylistItem[]>([]);
  const [links, setLinks] = useState<LinkMemoryItem[]>([]);
  const [followingList, setFollowingList] = useState<FollowItem[]>([]);
  const [followersList, setFollowersList] = useState<FollowItem[]>([]);
  const [friendRequests, setFriendRequests] = useState<FriendRequestItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  const [globalSearch, setGlobalSearch] = useState('');
  const [homeFeedFilter, setHomeFeedFilter] = useState<
    'all' | 'photo' | 'shlok' | 'video' | 'audio' | 'cg'
  >('all');
  const [visiblePostCount, setVisiblePostCount] = useState(8);
  const feedSentinelRef = useRef<HTMLDivElement>(null);
  const [loadingFeed, setLoadingFeed] = useState(false);
  const [feedError, setFeedError] = useState('');
  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  useEffect(() => {
    const handleOffline = () => setIsOffline(true);
    const handleOnline = () => {
      setIsOffline(false);
      loadAllData();
    };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Saved posts, media preferences, Undo toast & global full-screen viewers
  const [savedIds, setSavedIds] = useState<Set<string>>(() => new Set());
  const [mediaPrefs, setMediaPrefs] = useState<MediaPreferences>(() => loadMediaPreferences());
  const [homeLightboxIndex, setHomeLightboxIndex] = useState<number | null>(null);
  const [homeReelIndex, setHomeReelIndex] = useState<number | null>(null);
  const [undoToast, setUndoToast] = useState<{ message: string; post?: PostItem } | null>(null);
  const savedHomeScrollRef = useRef<number>(0);

  useEffect(() => {
    setSavedIds(loadSavedPostIds(profile?.uid));
  }, [profile?.uid]);

  const handleToggleSave = useCallback(
    (postId: string) => {
      const res = toggleSavedPostId(profile?.uid, postId);
      setSavedIds(res.ids);
    },
    [profile?.uid]
  );

  const handleUpdateMediaPref = useCallback(
    <K extends keyof MediaPreferences>(key: K, value: MediaPreferences[K]) => {
      setMediaPrefs(updateMediaPreference(key, value));
    },
    []
  );

  const handlePostUpdated = useCallback((updated: PostItem) => {
    setPosts((prev) => prev.map((p) => (p.id === updated.id ? { ...p, ...updated } : p)));
  }, []);

  const handleGalleryCleared = useCallback((nextSettings: AppSettings, includeTextPosts: boolean) => {
    setAppSettings(nextSettings);
    setPosts((prev) =>
      includeTextPosts
        ? []
        : prev.filter((p) => p.mediaType === 'text')
    );
    setStories([]);
    setCurrentTrack(null);
    setIsAudioPlaying(false);
    clearLocalTrashEntries();
  }, []);

  const handlePostDeleted = useCallback(
    (postId: string, snapshot?: PostItem) => {
      const target = snapshot || posts.find((p) => p.id === postId);
      if (target) {
        pushLocalTrashEntry(target, profile?.uid || '', target.id.startsWith('nss_2026_'));
      }
      setPosts((prev) =>
        prev.map((p) => (p.id === postId ? { ...p, status: 'removed' as const } : p))
      );
      setUndoToast({
        message: 'पोस्ट "हाल ही में हटाए गए" में भेजी गई।',
        post: target,
      });
      setTimeout(() => {
        setUndoToast((cur) => (cur?.post?.id === postId ? null : cur));
      }, 6500);
    },
    [posts, profile?.uid]
  );

  const handleRestorePost = useCallback(async (post: PostItem) => {
    if (post.id.startsWith('nss_2026_')) {
      removeHiddenBundledId(post.id);
      removeLocalTrashEntry(post.id);
      setUndoToast(null);
      return;
    }
    try {
      await apiFetch(`/api/posts/${post.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'active' }),
      });
      removeLocalTrashEntry(post.id);
      setPosts((prev) => {
        const exists = prev.some((p) => p.id === post.id);
        if (exists) {
          return prev.map((p) => (p.id === post.id ? { ...p, status: 'active' as const } : p));
        }
        return [{ ...post, status: 'active' as const }, ...prev];
      });
      setUndoToast({ message: 'पोस्ट सफलतापूर्वक वापस आ गई!' });
      setTimeout(() => setUndoToast(null), 2600);
    } catch (err) {
      setUndoToast({
        message: err instanceof Error ? err.message : 'Restore करने में समस्या आई।',
      });
      setTimeout(() => setUndoToast(null), 3000);
    }
  }, []);

  const handlePermanentDeletePost = useCallback(async (post: PostItem) => {
    if (post.id.startsWith('nss_2026_')) {
      removeLocalTrashEntry(post.id);
      setUndoToast({ message: 'चयनित संदर्भ सूची से हटाया गया।' });
      setTimeout(() => setUndoToast(null), 2600);
      return;
    }
    try {
      await apiFetch(`/api/posts/${post.id}`, { method: 'DELETE' });
      removeLocalTrashEntry(post.id);
      setPosts((prev) => prev.filter((p) => p.id !== post.id));
      setUndoToast({ message: 'पोस्ट स्थायी रूप से हटाई गई।' });
      setTimeout(() => setUndoToast(null), 2600);
    } catch (err) {
      setUndoToast({
        message: err instanceof Error ? err.message : 'केवल एडमिटर स्थायी रूप से हटा सकते हैं।',
      });
      setTimeout(() => setUndoToast(null), 3000);
    }
  }, []);

  const [composerOpen, setComposerOpen] = useState(false);
  const [composerMode, setComposerMode] = useState<'post' | 'story'>('post');
  const [composerMediaType, setComposerMediaType] = useState<MediaType>('photo');
  const [showAdmissionModal, setShowAdmissionModal] = useState(false);
  const [qrPost, setQrPost] = useState<PostItem | null>(null);

  // Persistent Audio Player state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioLoadTokenRef = useRef(0);
  const [currentTrack, setCurrentTrack] = useState<PostItem | null>(null);
  const [isAudioPlaying, setIsAudioPlaying] = useState(false);
  const [audioVolume, setAudioVolume] = useState(0.85);
  const [audioTime, setAudioTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);

  const handleLogout = useCallback(() => {
    audioLoadTokenRef.current += 1;
    if (!isFirebaseCloudMode()) {
      void apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    }
    setAuthToken(null);
    void signOutFirebaseCloud();
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
    }
    setCurrentTrack(null);
    setIsAudioPlaying(false);
    setProfile(null);
    setFeedApproved(false);
    setPosts([]);
    setStories([]);
    setUsers([]);
    setPlaylists([]);
    setLinks([]);
    setFollowingList([]);
    setFollowersList([]);
    setFriendRequests([]);
    setNotifications([]);
    setViewedUserUid(null);
    setComposerOpen(false);
    setShowAdmissionModal(false);
    setQrPost(null);
    setQrSharedPost(null);
    setQrSharedError('');
    setGlobalSearch('');
    setHomeFeedFilter('all');
    setFeedError('');
    setActiveTab('home');
  }, []);

  const loadAllData = useCallback(async () => {
    if (!profile?.uid) return;
    setLoadingFeed(true);
    try {
      const data = await apiFetch<FeedResponse>('/api/feed');
      setFeedError('');
      setFeedApproved(Boolean(data.approved));
      if (data.appSettings) setAppSettings(data.appSettings);
      if (data.user) setProfile(data.user);
      setPosts(data.posts || []);
      setStories(data.stories || []);
      setUsers(data.users || []);
      setPlaylists(data.playlists || []);
      setLinks(data.links || []);
      setFollowingList(data.following || []);
      setFollowersList(data.followers || []);
      setFriendRequests(data.friendRequests || []);
      setNotifications(data.notifications || []);
    } catch (err) {
      setFeedError(
        err instanceof Error
          ? err.message
          : 'डेटा सिंक होने में समस्या आई। कृपया पुनः प्रयास करें।'
      );
    } finally {
      setLoadingFeed(false);
    }
  }, [profile?.uid]);

  useEffect(() => {
    if (profile?.uid) {
      loadAllData();
    }
  }, [profile?.uid, loadAllData]);

  // Refresh feed automatically when phone returns from sleep/background or periodically
  useEffect(() => {
    if (!profile?.uid || profile.isBlocked) return;
    const handleWake = () => {
      if (document.visibilityState === 'visible') {
        loadAllData();
      }
    };
    document.addEventListener('visibilitychange', handleWake);
    window.addEventListener('focus', handleWake);
    const pollMs = isFirebaseCloudMode() ? 120000 : 15000;
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadAllData();
      }
    }, pollMs);
    return () => {
      document.removeEventListener('visibilitychange', handleWake);
      window.removeEventListener('focus', handleWake);
      window.clearInterval(interval);
    };
  }, [profile?.uid, profile?.isBlocked, loadAllData]);

  // Listen to immediate forced block or expired session events from API calls
  useEffect(() => {
    const onBlocked = (ev: Event) => {
      const reason = (ev as CustomEvent<{ reason?: string }>).detail?.reason || '';
      setAuthToken(null);
      if (audioRef.current) {
        audioRef.current.pause();
      }
      setIsAudioPlaying(false);
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              isBlocked: true,
              blockedReason:
                reason ||
                'आपका खाता एडमिटर द्वारा ब्लॉक किया गया है। अनब्लॉक होने पर ही आप लॉगिन कर सकेंगे।',
            }
          : null
      );
    };
    const onExpired = () => {
      handleLogout();
    };
    window.addEventListener('hs:user-blocked', onBlocked);
    window.addEventListener('hs:auth-expired', onExpired);
    return () => {
      window.removeEventListener('hs:user-blocked', onBlocked);
      window.removeEventListener('hs:auth-expired', onExpired);
    };
  }, [handleLogout]);

  // Live SSE / Firestore real-time stream (updates settings, admission/block status, Admin requests & feed live)
  useEffect(() => {
    const closeStream = openLiveEventStream({
      isAdmin,
      onConnected: (payload) => {
        if (payload.appSettings) setAppSettings(payload.appSettings);
      },
      onSettingsUpdated: (next) => {
        setAppSettings(next);
        if (profile?.uid) loadAllData();
      },
      onUserStatusChanged: (status) => {
        if (!profile || status.uid !== profile.uid) return;
        if (status.isBlocked) {
          setAuthToken(null);
          if (audioRef.current) audioRef.current.pause();
          setIsAudioPlaying(false);
          setProfile((prev) =>
            prev
              ? {
                  ...prev,
                  isBlocked: true,
                  blockedReason:
                    status.blockedReason ||
                    'आपका खाता एडमिटर द्वारा ब्लॉक किया गया है।',
                }
              : null
          );
        } else {
          setProfile((prev) =>
            prev
              ? {
                  ...prev,
                  isBlocked: false,
                  blockedReason: '',
                  isApproved: status.isApproved,
                }
              : null
          );
          loadAllData();
        }
      },
      onAdmissionUpdated: ({ pendingCount, newPendingNames }) => {
        setPendingAdmissionsCount(pendingCount);
        if (newPendingNames && newPendingNames.length > 0) {
          setUndoToast({
            message: `नया सदस्य अनुरोध आया: ${newPendingNames.join(', ')}`,
          });
          setTimeout(() => setUndoToast(null), 4000);
        }
      },
      onAdmissionStatusChanged: (status) => {
        if (status === 'approved') {
          setUndoToast({ message: 'बधाई हो! आपका एडमिशन एडमिटर द्वारा स्वीकार कर लिया गया।' });
          setTimeout(() => setUndoToast(null), 4500);
          loadAllData();
        } else if (status === 'rejected') {
          setUndoToast({ message: 'आपका एडमिशन अनुरोध अभी एडमिटर द्वारा रोका गया है।' });
          setTimeout(() => setUndoToast(null), 4500);
        }
      },
      onFeedUpdated: () => {
        if (profile?.uid && !profile.isBlocked) {
          loadAllData();
        }
      },
    });
    return closeStream;
  }, [profile?.uid, profile?.isBlocked, isAdmin, loadAllData]);

  // Global Audio Element bindings
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = audioVolume;
  }, [audioVolume]);

  const handleSelectAudioTrack = async (track: PostItem) => {
    const audio = audioRef.current;
    if (!audio) return;
    if (currentTrack?.id === track.id && audio.src) {
      if (isAudioPlaying) {
        audio.pause();
        setIsAudioPlaying(false);
      } else {
        audio.play().catch(() => {});
        setIsAudioPlaying(true);
      }
      return;
    }
    const token = ++audioLoadTokenRef.current;
    setCurrentTrack(track);
    setIsAudioPlaying(true);
    try {
      const playableUrl = await resolvePlayableMediaUrl(track.mediaUrl);
      if (audioLoadTokenRef.current !== token || !audioRef.current) return;
      if (!playableUrl) {
        setIsAudioPlaying(false);
        return;
      }
      audioRef.current.src = playableUrl;
      await audioRef.current.play().catch(() => {
        if (audioLoadTokenRef.current === token) {
          setIsAudioPlaying(false);
        }
      });
    } catch {
      if (audioLoadTokenRef.current === token) {
        setIsAudioPlaying(false);
      }
    }
  };

  const handleToggleAudioPlay = () => {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;
    if (isAudioPlaying) {
      audio.pause();
      setIsAudioPlaying(false);
    } else {
      audio.play().catch(() => {});
      setIsAudioPlaying(true);
    }
  };

  const openComposer = (mode: 'post' | 'story' = 'post', type: MediaType = 'photo') => {
    if (!profile) return;
    if (!isAdmin) {
      if (!profile.isApproved) {
        setShowAdmissionModal(true);
        return;
      }
      const hasPerm =
        mode === 'story'
          ? profile.permissions?.canPostFeed
          : type === 'photo'
            ? profile.permissions?.canUploadPhotos
            : type === 'video' || type === 'audio'
              ? profile.permissions?.canUploadVideoAudio
              : profile.permissions?.canPostFeed;
      if (!hasPerm) {
        setShowAdmissionModal(true);
        return;
      }
    }
    setComposerMode(mode);
    setComposerMediaType(type);
    setComposerOpen(true);
  };

  const handleSelectTab = (tab: NavTab) => {
    if (tab === 'profile') setViewedUserUid(null);
    setActiveTab(tab);
  };

  const handleOpenUserProfile = (uid: string) => {
    if (profile && uid === profile.uid) {
      setViewedUserUid(null);
    } else {
      setViewedUserUid(uid);
    }
    setActiveTab('profile');
  };

  const activePosts = useMemo(() => posts.filter((p) => p.status !== 'removed'), [posts]);
  const deletedPosts = useMemo(() => posts.filter((p) => p.status === 'removed'), [posts]);

  const filteredHomePosts = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    return activePosts.filter((p) => {
      // Keep bulk NSS शिविर 2026 ceremony photos tucked inside the PIN-locked Gallery unless searched
      if (!q && isNssGalleryPost(p)) return false;
      if (homeFeedFilter === 'photo' && p.mediaType !== 'photo') return false;
      if (homeFeedFilter === 'shlok' && p.chhattisgarhCategory !== 'श्लोक अउ दोहा' && p.mediaType !== 'text')
        return false;
      if (homeFeedFilter === 'video' && p.mediaType !== 'video') return false;
      if (homeFeedFilter === 'audio' && p.mediaType !== 'audio') return false;
      if (homeFeedFilter === 'cg' && p.chhattisgarhCategory === 'सामान्य' && !p.isFeatured) return false;
      if (!q) return true;
      return (
        p.caption.toLowerCase().includes(q) ||
        p.authorName.toLowerCase().includes(q) ||
        p.authorUsername.toLowerCase().includes(q) ||
        p.chhattisgarhCategory.toLowerCase().includes(q) ||
        p.hashtags.some((h) => h.toLowerCase().includes(q))
      );
    });
  }, [activePosts, homeFeedFilter, globalSearch]);

  const visibleHomePosts = useMemo(
    () => filteredHomePosts.slice(0, visiblePostCount),
    [filteredHomePosts, visiblePostCount]
  );
  const hasMoreHomePosts = visibleHomePosts.length < filteredHomePosts.length;

  useEffect(() => {
    setVisiblePostCount(8);
  }, [homeFeedFilter, globalSearch]);

  useEffect(() => {
    if (activeTab !== 'home' || !hasMoreHomePosts) return;
    const node = feedSentinelRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisiblePostCount((prev) => computeNextVisibleCount(prev, filteredHomePosts.length, 8));
        }
      },
      { rootMargin: '320px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [activeTab, hasMoreHomePosts, filteredHomePosts.length]);

  const homePhotos = useMemo(
    () => filteredHomePosts.filter((p) => p.mediaType === 'photo' && Boolean(p.mediaUrl)),
    [filteredHomePosts]
  );
  const homeVideos = useMemo(
    () => filteredHomePosts.filter((p) => isReelPost(p)),
    [filteredHomePosts]
  );

  const matchingUsers = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    if (!q) return [];
    return users.filter(
      (u) =>
        u.displayName.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        u.city.toLowerCase().includes(q)
    );
  }, [users, globalSearch]);

  const trendingHashtags = useMemo(() => {
    const counts = new Map<string, number>();
    posts.forEach((p) => {
      p.hashtags.forEach((h) => counts.set(h, (counts.get(h) || 0) + 1));
    });
    const list = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([tag]) => tag);
    return list.length > 0
      ? list
      : ['#हमरसुरता', '#छत्तीसगढ़', '#बस्तर', '#हरेली', '#ददरिया'];
  }, [posts]);

  const unreadNotifCount = notifications.filter((n) => !n.read).length;
  const bgPresentation = resolveBackgroundPresentation(appSettings, theme);
  const resolvedBgUrl = useResolvedMediaUrl(bgPresentation.backgroundImageUrl);

  const renderBackgroundLayer = () =>
    resolvedBgUrl ? (
      <>
        <div
          aria-hidden="true"
          className="fixed inset-0 bg-cover bg-center pointer-events-none scale-105 z-0"
          style={{
            backgroundImage: `url(${resolvedBgUrl})`,
            filter: `blur(${bgPresentation.blurPx}px)`,
          }}
        />
        <div
          aria-hidden="true"
          className="fixed inset-0 pointer-events-none z-0"
          style={{
            backgroundColor:
              theme === 'dark'
                ? `rgba(12, 14, 20, ${bgPresentation.overlayOpacity / 100})`
                : `rgba(250, 246, 240, ${bgPresentation.overlayOpacity / 100})`,
          }}
        />
      </>
    ) : null;

  // 1. Public QR Photo Card Preview (?photo=...&qrSig=...)
  if (qrSharedLoading || qrSharedPost || qrSharedError) {
    return (
      <div
        className="min-h-screen relative text-slate-900 dark:text-slate-100 p-4 sm:p-8 flex items-center justify-center"
        style={{ background: bgPresentation.backgroundStyle }}
      >
        {renderBackgroundLayer()}
        <div className="relative z-10 max-w-xl w-full bg-white/95 dark:bg-[#171A21]/95 backdrop-blur-xl border border-slate-200 dark:border-slate-800 rounded-3xl overflow-hidden shadow-xl">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <QrCode className="w-5 h-5 text-[#D95D24]" />
              <BrandLogo size="sm" />
            </div>
            <button
              type="button"
              onClick={closeQrSharedView}
              className="min-h-[38px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
            >
              मुख्य ऐप पर जाएं
            </button>
          </div>

          {qrSharedLoading ? (
            <div className="p-10 text-center text-sm text-slate-500">QR फ़ोटो लोड हो रहा है...</div>
          ) : qrSharedError ? (
            <div className="p-8 text-center space-y-3">
              <AlertCircle className="w-10 h-10 text-red-500 mx-auto" />
              <p className="text-sm text-red-600 dark:text-red-400">{qrSharedError}</p>
            </div>
          ) : qrSharedPost ? (
            <div className="space-y-4">
              {qrSharedPost.mediaType === 'photo' && qrSharedPost.mediaUrl && (
                <div className="bg-black flex items-center justify-center">
                  <ResolvedImg
                    src={qrSharedPost.mediaUrl}
                    alt={qrSharedPost.caption || 'QR फोटो'}
                    className="w-full max-h-[70vh] object-contain"
                  />
                </div>
              )}
              <div className="p-5 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <p className="text-sm font-bold">{qrSharedPost.authorName}</p>
                    <p className="text-xs text-slate-500">{formatHindiDateTime(qrSharedPost.createdAtMs)}</p>
                  </div>
                  {qrSharedPost.fileSizeBytes ? (
                    <span className="text-xs font-semibold text-[#146C53] dark:text-emerald-400">
                      फुल-साइज · {formatBytes(qrSharedPost.fileSizeBytes)}
                    </span>
                  ) : null}
                </div>
                {qrSharedPost.caption && (
                  <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-line">
                    {qrSharedPost.caption}
                  </p>
                )}
                {qrSharedPost.mediaUrl && (
                  <button
                    type="button"
                    onClick={() =>
                      downloadProtectedFile(qrSharedPost.mediaUrl, `hamar-surta-${qrSharedPost.id}.jpg`)
                    }
                    className="w-full min-h-[44px] rounded-xl bg-gradient-to-r from-[#D95D24] to-[#E87A2B] text-white text-sm font-semibold flex items-center justify-center gap-2"
                  >
                    <Download className="w-4 h-4" />
                    फुल-साइज फ़ोटो डाउनलोड करें
                  </button>
                )}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  // 2. Auth Gate when not logged in
  if (!profile) {
    return (
      <AuthGate
        theme={theme}
        appSettings={appSettings}
        onToggleTheme={toggleTheme}
        onAuthenticated={(user, options) => {
          setProfile(user);
          setFeedApproved(
            user.role === 'admitter' ||
              (user.isApproved && Boolean(user.permissions?.canViewGallery))
          );
          const openAdmin = Boolean(options?.fromAdminEntry && user.role === 'admitter');
          setActiveTab(openAdmin ? 'admin' : 'home');
        }}
      />
    );
  }

  const accessEval = evaluateUserAccess(profile, appSettings);

  // 3. Blocked Member Gate
  if (accessEval.status === 'blocked' && !isAdmin) {
    return (
      <div
        className="min-h-screen relative flex items-center justify-center p-6 text-slate-900 dark:text-slate-100"
        style={{ background: bgPresentation.backgroundStyle }}
      >
        {renderBackgroundLayer()}
        <div className="relative z-10 max-w-md w-full bg-white/95 dark:bg-[#171A21]/95 backdrop-blur-xl border border-red-200 dark:border-red-900/70 rounded-3xl p-7 text-center space-y-4 shadow-xl">
          <div className="w-14 h-14 rounded-2xl bg-red-50 dark:bg-red-950/50 text-red-600 flex items-center justify-center mx-auto">
            <Ban className="w-7 h-7" />
          </div>
          <h2 className="text-lg font-bold">खाता प्रतिबंधित (Blocked) है</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            {accessEval.reason}
          </p>
          <p className="text-xs text-slate-500">
            जब एडमिटर आपके खाते को अनब्लॉक करेंगे, तब आप तुरंत अपनी यूजर आईडी व पासवर्ड से पुनः लॉगिन कर सकेंगे।
          </p>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full min-h-[44px] px-5 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-sm font-semibold"
          >
            लॉगिन पेज पर वापस जाएं
          </button>
        </div>
      </div>
    );
  }

  // 4. Maintenance Lock Gate (for non-admitter members when Admitter enables Maintenance Lock)
  if (accessEval.status === 'maintenance' && !isAdmin) {
    return (
      <div
        className="min-h-screen relative flex items-center justify-center p-6 text-slate-900 dark:text-slate-100"
        style={{ background: bgPresentation.backgroundStyle }}
      >
        {renderBackgroundLayer()}
        <div className="relative z-10 max-w-md w-full bg-white/95 dark:bg-[#171A21]/95 backdrop-blur-xl border border-amber-200 dark:border-amber-900/70 rounded-3xl p-7 text-center space-y-4 shadow-xl">
          <div className="w-14 h-14 rounded-2xl bg-amber-50 dark:bg-amber-950/50 text-[#D95D24] flex items-center justify-center mx-auto">
            <Lock className="w-7 h-7" />
          </div>
          <h2 className="text-lg font-bold">ऐप अस्थायी रूप से बंद है</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            {accessEval.reason}
          </p>
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={loadAllData}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-[#D95D24] text-white text-xs font-semibold"
            >
              स्थिति जांचें
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
            >
              लॉगआउट करें
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 5. Strict Gallery & App Admission Gate (without Admitter permission, no photos/posts/stories are visible)
  if (!feedApproved && !isAdmin) {
    return (
      <div
        className="min-h-screen relative text-slate-900 dark:text-slate-100"
        style={{ background: bgPresentation.backgroundStyle }}
      >
        {renderBackgroundLayer()}
        <header className="relative z-20 sticky top-0 h-14 bg-white/85 dark:bg-[#171A21]/85 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
          <div className="max-w-5xl mx-auto h-full px-4 flex items-center justify-between">
            <BrandLogo size="sm" />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleTheme}
                aria-label="थीम बदलें"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5"
              >
                <LogOut className="w-4 h-4" />
                लॉगआउट
              </button>
            </div>
          </div>
        </header>

        <main className="relative z-10 max-w-2xl mx-auto px-4 py-8 space-y-5">
          <AdmissionGateBanner profile={profile} onRefreshStatus={loadAllData} />
        </main>
      </div>
    );
  }

  const navItems: Array<{
    id: NavTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: 'home', label: 'सांस्कृतिक फ़ीड', icon: Home },
    { id: 'photos', label: 'फ़ोटो गैलरी', icon: ImageIcon },
    { id: 'cloud', label: 'क्लाउड फुल गैलरी', icon: Cloud },
    { id: 'videos', label: 'वीडियो', icon: Video },
    { id: 'audio', label: 'गाना व ऑडियो', icon: Music },
    { id: 'links', label: 'यादें लिंक संग्रह', icon: Link2 },
    { id: 'chhattisgarh', label: 'छत्तीसगढ़ विशेष', icon: Sparkles },
    { id: 'friends', label: 'संगवारी व फॉलो', icon: Users },
    ...(accessEval.canUsePrivateVault
      ? [{ id: 'private' as NavTab, label: 'प्राइवेट गैलरी', icon: Lock }]
      : []),
    { id: 'notifications', label: 'नोटिफिकेशन', icon: Bell, badge: unreadNotifCount },
    { id: 'profile', label: 'मेरी प्रोफ़ाइल', icon: UserIcon },
  ];

  if (isAdmin) {
    navItems.push({
      id: 'admin',
      label: 'एडमिटर नियंत्रण',
      icon: ShieldCheck,
      badge: pendingAdmissionsCount,
    });
  }

  const inspectedProfile =
    viewedUserUid ? users.find((u) => u.uid === viewedUserUid) || profile : profile;

  const meter = computeCulturalMeter(posts, users, stories, appSettings.culturalMeterGoal);

  return (
    <div
      className="min-h-screen relative text-slate-900 dark:text-slate-100 pb-20 lg:pb-8 transition-colors"
      style={{ background: bgPresentation.backgroundStyle }}
    >
      {renderBackgroundLayer()}

      {/* Hidden global audio element */}
      <audio
        ref={audioRef}
        onTimeUpdate={(e) => setAudioTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setAudioDuration(e.currentTarget.duration)}
        onEnded={() => setIsAudioPlaying(false)}
      />

      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 h-14 bg-white/85 dark:bg-[#171A21]/85 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800/80">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4 sm:gap-8">
          <button
            type="button"
            onClick={() => {
              setActiveTab('home');
              setViewedUserUid(null);
            }}
            className="shrink-0"
          >
            <BrandLogo size="sm" />
          </button>

          <div className="hidden sm:block flex-1 max-w-md relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5" />
            <input
              type="search"
              value={globalSearch}
              onChange={(e) => {
                setGlobalSearch(e.target.value);
                if (activeTab !== 'home' && e.target.value.trim()) {
                  setActiveTab('home');
                }
              }}
              placeholder="श्लोक, फोटो, लोकगीत, सदस्य या #हैशटैग खोजें..."
              className="w-full h-9 pl-9 pr-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/90 dark:bg-[#11141B]/90 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#D95D24]"
            />
            {globalSearch && (
              <button
                type="button"
                onClick={() => setGlobalSearch('')}
                aria-label="खोज साफ़ करें"
                className="absolute right-2 top-2 text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isAdmin && (
              <button
                type="button"
                onClick={() => handleSelectTab('admin')}
                className={`flex min-h-[40px] px-3 py-1.5 rounded-xl border text-xs font-semibold items-center gap-1.5 whitespace-nowrap ${
                  activeTab === 'admin'
                    ? 'border-[#146C53] bg-[#146C53] text-white'
                    : 'border-slate-200 dark:border-slate-700 bg-white/80 dark:bg-[#171A21]/80'
                }`}
              >
                <ShieldCheck className="w-4 h-4" />
                <span>एडमिटर</span>
                {pendingAdmissionsCount > 0 && (
                  <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#D95D24] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {pendingAdmissionsCount}
                  </span>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="थीम बदलें"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => openComposer('post', 'photo')}
              style={{ backgroundColor: appSettings.accentColor || '#D95D24' }}
              className="min-h-[40px] px-3.5 py-1.5 rounded-xl text-white text-xs font-semibold flex items-center gap-1.5 hover:opacity-95 whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span className="hidden sm:inline">नई याद / श्लोक</span>
            </button>
          </div>
        </div>
      </header>

      {isOffline && (
        <div
          role="status"
          data-testid="offline-banner"
          className="relative z-20 bg-amber-50 dark:bg-amber-950/60 border-b border-amber-200 dark:border-amber-900 px-4 py-2 text-amber-900 dark:text-amber-100"
        >
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs font-medium">
            <span className="flex items-center gap-2">
              <WifiOff className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
              आप अभी ऑफलाइन हैं — इंटरनेट जुड़ने पर लाइव सिंक फिर शुरू होगा।
            </span>
            <button
              type="button"
              onClick={() => {
                if (navigator.onLine) {
                  setIsOffline(false);
                  loadAllData();
                }
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-600 text-white font-semibold hover:bg-amber-700"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              पुनः प्रयास
            </button>
          </div>
        </div>
      )}

      {/* Main 3-Column Desktop / Responsive Layout */}
      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 pt-5 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Navigation Rail (Desktop) */}
        <aside className="hidden lg:block lg:col-span-3 sticky top-20 space-y-2">
          <nav className="bg-white/90 dark:bg-[#171A21]/90 backdrop-blur-md border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-2.5 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectTab(item.id)}
                  className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl flex items-center justify-between text-sm font-medium transition-colors ${
                    active
                      ? 'bg-gradient-to-r from-[#D95D24]/14 to-[#146C53]/12 text-[#D95D24] dark:text-[#F59E0B] font-semibold'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <span className="flex items-center gap-3 whitespace-nowrap">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </span>
                  {typeof item.badge === 'number' && item.badge > 0 && (
                    <span className="text-xs font-bold tabular-nums text-[#D95D24] dark:text-[#F59E0B]">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Center Main Workspace */}
        <main className="lg:col-span-6 space-y-5 min-w-0">
          {/* Mobile Search Bar + Secondary Section Switcher */}
          <div className="sm:hidden relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
            <input
              type="search"
              value={globalSearch}
              onChange={(e) => {
                setGlobalSearch(e.target.value);
                if (activeTab !== 'home' && e.target.value.trim()) {
                  setActiveTab('home');
                }
              }}
              placeholder="श्लोक, फोटो, लोकगीत या सदस्य खोजें..."
              className="w-full min-h-[42px] pl-10 pr-9 rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-white/90 dark:bg-[#171A21]/90 text-xs focus:outline-none focus:ring-2 focus:ring-[#D95D24]"
            />
            {globalSearch && (
              <button
                type="button"
                onClick={() => setGlobalSearch('')}
                aria-label="खोज साफ़ करें"
                className="absolute right-2.5 top-3 text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex lg:hidden items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
            {[
              ...(isAdmin ? [{ id: 'admin' as NavTab, label: 'एडमिटर नियंत्रण' }] : []),
              { id: 'cloud' as NavTab, label: 'क्लाउड गैलरी' },
              { id: 'videos' as NavTab, label: 'वीडियो' },
              { id: 'audio' as NavTab, label: 'गाना व ऑडियो' },
              { id: 'links' as NavTab, label: 'लिंक संग्रह' },
              ...(accessEval.canUsePrivateVault
                ? [{ id: 'private' as NavTab, label: 'प्राइवेट गैलरी' }]
                : []),
              { id: 'notifications' as NavTab, label: `सूचना (${unreadNotifCount})` },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectTab(item.id)}
                className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-semibold whitespace-nowrap shrink-0 ${
                  activeTab === item.id
                    ? 'border-[#D95D24] bg-[#D95D24] text-white'
                    : 'border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-[#171A21]/90 text-slate-700 dark:text-slate-300'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {feedError && (
            <div className="p-3.5 rounded-2xl bg-red-50/95 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-red-800 dark:text-red-200 text-xs flex items-center justify-between gap-3">
              <div className="flex items-start gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="leading-snug">{feedError}</span>
              </div>
              <button
                type="button"
                onClick={loadAllData}
                className="min-h-[34px] px-3 py-1 rounded-lg bg-red-600 text-white font-semibold shrink-0 hover:opacity-95"
              >
                पुनः लोड करें
              </button>
            </div>
          )}

          {activeTab === 'home' && (
            <div className="space-y-5">
              {/* Cultural Sanctuary Welcome Card */}
              <section className="bg-white/90 dark:bg-[#171A21]/90 backdrop-blur-md border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-5 space-y-3.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <p
                      className="text-[11px] font-bold tracking-wide uppercase"
                      style={{ color: appSettings.accentColor || '#D95D24' }}
                    >
                      जय जोहार · हमर छत्तीसगढ़ी सांस्कृतिक संग्रह
                    </p>
                    <h1 className="text-lg sm:text-xl font-bold leading-snug text-slate-900 dark:text-white">
                      {appSettings.welcomeTitle}
                    </h1>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      {appSettings.appTagline}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openComposer('post', 'text')}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-[#11141B]/80 text-xs font-semibold flex items-center gap-1.5 hover:border-[#D95D24]/60 whitespace-nowrap"
                    >
                      <BookOpen className="w-3.5 h-3.5 text-[#D95D24]" />
                      श्लोक लिखें
                    </button>
                    <button
                      type="button"
                      onClick={() => openComposer('post', 'photo')}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#146C53] text-white text-xs font-semibold flex items-center gap-1.5 hover:opacity-95 whitespace-nowrap"
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                      फ़ोटो जोड़ें
                    </button>
                  </div>
                </div>

                {appSettings.announcementEnabled && appSettings.announcementText && (
                  <div className="px-3.5 py-2.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900/50 text-xs text-amber-950 dark:text-amber-200 flex items-start gap-2">
                    <Sparkles className="w-3.5 h-3.5 text-[#D95D24] mt-0.5 shrink-0" />
                    <span>{appSettings.announcementText}</span>
                  </div>
                )}
              </section>

              <StoriesBar
                stories={stories}
                currentProfile={profile}
                isAdmin={isAdmin}
                onAddStory={() => openComposer('story', 'photo')}
                onStoriesUpdated={loadAllData}
              />

              {/* Quick Filter Bar */}
              <div className="flex items-center gap-1 p-1 bg-white/80 dark:bg-slate-800/80 backdrop-blur-md border border-slate-200/70 dark:border-slate-800 rounded-xl overflow-x-auto no-scrollbar">
                {[
                  { id: 'all' as const, label: 'सभी संग्रह' },
                  { id: 'photo' as const, label: 'फ़ोटो यादें' },
                  { id: 'shlok' as const, label: 'श्लोक अउ दोहा' },
                  { id: 'video' as const, label: 'वीडियो' },
                  { id: 'audio' as const, label: 'लोकगीत' },
                  { id: 'cg' as const, label: 'छत्तीसगढ़ विशेष' },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setHomeFeedFilter(f.id)}
                    className={`flex-1 min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                      homeFeedFilter === f.id
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {/* Matching Users Search Strip */}
              {globalSearch.trim() && matchingUsers.length > 0 && (
                <div className="bg-white/90 dark:bg-[#171A21]/90 backdrop-blur-md border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-2.5">
                  <p className="text-xs font-semibold text-slate-500">खोजे गए सदस्य ({matchingUsers.length})</p>
                  <div className="flex flex-wrap gap-2">
                    {matchingUsers.slice(0, 6).map((u) => (
                      <button
                        key={u.uid}
                        type="button"
                        onClick={() => handleOpenUserProfile(u.uid)}
                        className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        {u.displayName} (@{u.username})
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {loadingFeed && activePosts.length === 0 ? (
                <div className="space-y-4">
                  {[1, 2].map((n) => (
                    <div
                      key={n}
                      className="bg-white/90 dark:bg-[#171A21]/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full hs-skeleton" />
                        <div className="space-y-1.5 flex-1">
                          <div className="h-3.5 w-32 rounded hs-skeleton" />
                          <div className="h-3 w-48 rounded hs-skeleton" />
                        </div>
                      </div>
                      <div className="h-56 w-full rounded-xl hs-skeleton" />
                    </div>
                  ))}
                </div>
              ) : filteredHomePosts.length === 0 ? (
                <div className="bg-white/90 dark:bg-[#171A21]/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-4">
                  <p className="text-sm text-slate-600 dark:text-slate-400">
                    इस श्रेणी में अभी कोई पोस्ट नहीं है। अपनी सुंदर याद या छत्तीसगढ़ी श्लोक साझा करें!
                  </p>
                  <button
                    type="button"
                    onClick={() => openComposer('post', 'photo')}
                    className="hs-btn min-h-[44px] px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#D95D24] to-[#E87A2B] text-white text-xs font-semibold shadow-md"
                  >
                    पहली याद जोड़ें
                  </button>
                </div>
              ) : (
                <div className="space-y-5">
                  {visibleHomePosts.map((post) => (
                    <PostCard
                      key={post.id}
                      post={post}
                      currentProfile={profile}
                      isAdmin={isAdmin}
                      canDownload={accessEval.canDownloadMedia}
                      isSaved={savedIds.has(post.id)}
                      mediaPrefs={mediaPrefs}
                      onToggleSave={handleToggleSave}
                      onUpdateMediaPref={handleUpdateMediaPref}
                      playingAudioId={isAudioPlaying ? currentTrack?.id : null}
                      onPlayAudio={handleSelectAudioTrack}
                      onOpenUserProfile={handleOpenUserProfile}
                      onPostDeleted={(id) => handlePostDeleted(id, post)}
                      onPostUpdated={handlePostUpdated}
                      onHashtagClick={(tag) => setGlobalSearch(tag)}
                      onOpenQr={(p) => setQrPost(p)}
                      onOpenPhotoViewer={(p) => {
                        savedHomeScrollRef.current = window.scrollY;
                        const idx = homePhotos.findIndex((item) => item.id === p.id);
                        setHomeLightboxIndex(idx >= 0 ? idx : 0);
                      }}
                      onOpenReelViewer={(p) => {
                        savedHomeScrollRef.current = window.scrollY;
                        const idx = homeVideos.findIndex((item) => item.id === p.id);
                        setHomeReelIndex(idx >= 0 ? idx : 0);
                      }}
                    />
                  ))}
                  {hasMoreHomePosts && (
                    <div ref={feedSentinelRef} className="pt-2 pb-4 flex flex-col items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setVisiblePostCount((prev) =>
                            computeNextVisibleCount(prev, filteredHomePosts.length, 8)
                          )
                        }
                        className="hs-btn min-h-[42px] px-5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white/90 dark:bg-[#171A21]/90 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-[#D95D24]/60 shadow-xs"
                      >
                        और पोस्ट लोड करें ({filteredHomePosts.length - visibleHomePosts.length} शेष)
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <Suspense
            fallback={
              <div className="bg-white/90 dark:bg-[#171A21]/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 flex flex-col items-center justify-center gap-3 text-xs text-slate-500">
                <div className="w-8 h-8 rounded-full border-2 border-slate-200 dark:border-slate-700 border-t-[#D95D24] animate-spin" />
                <span>सेक्शन लोड हो रहा है...</span>
              </div>
            }
          >
          {activeTab === 'photos' && (
            <PhotoGalleryView
              posts={activePosts}
              currentProfile={profile}
              isAdmin={isAdmin}
              hideBundledSeeds={Boolean(appSettings.hideBundledSeeds)}
              canDownload={accessEval.canDownloadMedia}
              savedIds={savedIds}
              mediaPrefs={mediaPrefs}
              onToggleSave={handleToggleSave}
              onUpdateMediaPref={handleUpdateMediaPref}
              onOpenPhotoComposer={() => openComposer('post', 'photo')}
              onOpenPrivateVault={() => handleSelectTab('private')}
              onOpenUserProfile={handleOpenUserProfile}
              onPostDeleted={handlePostDeleted}
              onPostUpdated={handlePostUpdated}
              onGalleryUploaded={loadAllData}
              onGalleryCleared={handleGalleryCleared}
              onOpenQr={(p) => setQrPost(p)}
              onBackHome={() => {
                setActiveTab('home');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          )}

          {activeTab === 'cloud' && (
            <PhotoGalleryView
              posts={activePosts}
              currentProfile={profile}
              isAdmin={isAdmin}
              cloudOnly={true}
              hideBundledSeeds={Boolean(appSettings.hideBundledSeeds)}
              canDownload={accessEval.canDownloadMedia}
              savedIds={savedIds}
              mediaPrefs={mediaPrefs}
              onToggleSave={handleToggleSave}
              onUpdateMediaPref={handleUpdateMediaPref}
              onOpenPhotoComposer={() => openComposer('post', 'photo')}
              onOpenPrivateVault={() => handleSelectTab('private')}
              onOpenUserProfile={handleOpenUserProfile}
              onPostDeleted={handlePostDeleted}
              onPostUpdated={handlePostUpdated}
              onGalleryUploaded={loadAllData}
              onGalleryCleared={handleGalleryCleared}
              onOpenQr={(p) => setQrPost(p)}
              onBackHome={() => {
                setActiveTab('home');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          )}

          {activeTab === 'videos' && (
            <VideoSectionView
              posts={activePosts}
              currentProfile={profile}
              isAdmin={isAdmin}
              savedIds={savedIds}
              mediaPrefs={mediaPrefs}
              canDownload={accessEval.canDownloadMedia}
              onToggleSave={handleToggleSave}
              onUpdateMediaPref={handleUpdateMediaPref}
              onOpenVideoComposer={() => openComposer('post', 'video')}
              onOpenUserProfile={handleOpenUserProfile}
              onPostDeleted={handlePostDeleted}
              onPostUpdated={handlePostUpdated}
              onHashtagClick={(tag) => {
                setGlobalSearch(tag);
                setActiveTab('home');
              }}
              onOpenQr={(p) => setQrPost(p)}
            />
          )}

          {activeTab === 'audio' && (
            <AudioSectionView
              posts={activePosts}
              playlists={playlists}
              currentProfile={profile}
              isAdmin={isAdmin}
              savedIds={savedIds}
              canDownload={accessEval.canDownloadMedia}
              currentTrack={currentTrack}
              isPlaying={isAudioPlaying}
              volume={audioVolume}
              currentTime={audioTime}
              duration={audioDuration}
              onSelectTrack={handleSelectAudioTrack}
              onTogglePlay={handleToggleAudioPlay}
              onVolumeChange={setAudioVolume}
              onSeek={(t) => {
                if (audioRef.current) audioRef.current.currentTime = t;
                setAudioTime(t);
              }}
              onOpenAudioComposer={() => openComposer('post', 'audio')}
              onPlaylistCreated={loadAllData}
              onToggleSave={handleToggleSave}
              onPostUpdated={handlePostUpdated}
              onPostDeleted={handlePostDeleted}
            />
          )}

          {activeTab === 'links' && (
            <LinkMemoriesView
              links={links}
              currentProfile={profile}
              isAdmin={isAdmin}
              onLinksUpdated={loadAllData}
            />
          )}

          {activeTab === 'chhattisgarh' && (
            <ChhattisgarhHubView
              posts={posts}
              users={users}
              currentProfile={profile}
              isAdmin={isAdmin}
              playingAudioId={isAudioPlaying ? currentTrack?.id : null}
              onPlayAudio={handleSelectAudioTrack}
              onOpenUserProfile={handleOpenUserProfile}
              onPostDeleted={(id) => setPosts((prev) => prev.filter((p) => p.id !== id))}
              onOpenComposer={() => openComposer('post', 'text')}
              onHashtagClick={(tag) => {
                setGlobalSearch(tag);
                setActiveTab('home');
              }}
              onRequireAuth={() => {}}
              onOpenQr={(p) => setQrPost(p)}
            />
          )}

          {activeTab === 'friends' && (
            <FriendsFollowView
              currentProfile={profile}
              users={users}
              followingList={followingList}
              followersList={followersList}
              friendRequests={friendRequests}
              onOpenUserProfile={handleOpenUserProfile}
              onSocialUpdated={loadAllData}
            />
          )}

          {activeTab === 'private' && (
            <PrivateVaultView
              currentProfile={profile}
              users={users}
              isAdmin={isAdmin}
              onRefreshStatus={loadAllData}
              onBackHome={() => {
                setActiveTab('home');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          )}

          {activeTab === 'notifications' && (
            <NotificationsView
              notifications={notifications}
              onOpenUserProfile={handleOpenUserProfile}
              onNotificationsUpdated={loadAllData}
            />
          )}

          {activeTab === 'profile' && inspectedProfile && (
            <ProfileView
              profile={inspectedProfile}
              currentProfile={profile}
              posts={activePosts}
              deletedPosts={deletedPosts}
              isAdmin={isAdmin}
              savedIds={savedIds}
              mediaPrefs={mediaPrefs}
              canDownload={accessEval.canDownloadMedia}
              onToggleSave={handleToggleSave}
              onUpdateMediaPref={handleUpdateMediaPref}
              onBackToOwnProfile={
                viewedUserUid
                  ? () => {
                      setViewedUserUid(null);
                    }
                  : undefined
              }
              onOpenUserProfile={handleOpenUserProfile}
              onProfileUpdated={loadAllData}
              onPostDeleted={handlePostDeleted}
              onPostUpdated={handlePostUpdated}
              onRestorePost={handleRestorePost}
              onPermanentDeletePost={handlePermanentDeletePost}
              onLogout={handleLogout}
              onOpenQr={(p) => setQrPost(p)}
            />
          )}

          {activeTab === 'admin' && isAdmin && (
            <AdminPanelView
              currentProfile={profile}
              appSettings={appSettings}
              onSettingsUpdated={(next) => setAppSettings(next)}
              onDataMutated={loadAllData}
              onOpenComposer={(type) => openComposer('post', type)}
              onGalleryCleared={handleGalleryCleared}
            />
          )}
          </Suspense>
        </main>

        {/* Right Cultural & Community Sidebar (Desktop) */}
        <aside className="hidden lg:block lg:col-span-3 sticky top-20 space-y-5">
          {/* Persistent Mini Audio Bar if playing */}
          {currentTrack && (
            <div className="bg-white/90 dark:bg-[#171A21]/90 backdrop-blur-md border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#D95D24]">अभी चल रहा गीत</span>
                <button
                  type="button"
                  onClick={() => setActiveTab('audio')}
                  className="text-xs text-slate-500 hover:underline"
                >
                  प्लेयर खोलें
                </button>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handleToggleAudioPlay}
                  aria-label={isAudioPlaying ? 'रोकें' : 'चलाएं'}
                  className="min-h-[40px] min-w-[40px] rounded-full bg-[#D95D24] text-white flex items-center justify-center shrink-0"
                >
                  {isAudioPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                </button>
                <div className="min-w-0">
                  <p className="text-xs font-semibold truncate">{currentTrack.caption}</p>
                  <p className="text-[11px] text-slate-500 truncate">{currentTrack.authorName}</p>
                </div>
              </div>
            </div>
          )}

          {/* संस्कृति अउ समुदाय मीटर */}
          {appSettings.showCulturalMeter && (
            <div className="bg-white/90 dark:bg-[#171A21]/90 backdrop-blur-md border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <Gauge className="w-4 h-4 text-[#D95D24]" />
                  <h3 className="text-sm font-bold">संस्कृति अउ संग्रह मीटर</h3>
                </div>
                <span className="text-xs font-bold tabular-nums text-[#146C53] dark:text-emerald-400">
                  {meter.percent}%
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#D95D24] via-[#E87A2B] to-[#146C53] transition-all duration-500"
                  style={{ width: `${meter.percent}%` }}
                />
              </div>
              <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
                <div className="p-2 rounded-xl bg-slate-50/90 dark:bg-[#11141B]/90">
                  <p className="font-bold tabular-nums text-sm">{meter.shlokCount}</p>
                  <p className="text-slate-500">श्लोक</p>
                </div>
                <div className="p-2 rounded-xl bg-slate-50/90 dark:bg-[#11141B]/90">
                  <p className="font-bold tabular-nums text-sm">{meter.photosCount}</p>
                  <p className="text-slate-500">फ़ोटो</p>
                </div>
                <div className="p-2 rounded-xl bg-slate-50/90 dark:bg-[#11141B]/90">
                  <p className="font-bold tabular-nums text-sm">{meter.admittedMembersCount}</p>
                  <p className="text-slate-500">एडमिटेड</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('chhattisgarh')}
                className="w-full min-h-[36px] rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                श्लोक अउ संस्कृति केंद्र देखें
              </button>
            </div>
          )}

          <div className="bg-white/90 dark:bg-[#171A21]/90 backdrop-blur-md border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-4 space-y-3">
            <h3 className="text-sm font-bold">सांस्कृतिक हैशटैग</h3>
            <div className="flex flex-wrap gap-2">
              {trendingHashtags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => {
                    setGlobalSearch(tag);
                    setActiveTab('home');
                  }}
                  className="text-xs font-medium text-[#D95D24] dark:text-[#F59E0B] hover:underline"
                >
                  {tag}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white/90 dark:bg-[#171A21]/90 backdrop-blur-md border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">हमर संगवारी</h3>
              <button
                type="button"
                onClick={() => handleSelectTab('friends')}
                className="text-xs text-[#146C53] dark:text-emerald-400 font-medium hover:underline"
              >
                सभी देखें
              </button>
            </div>
            {users.filter((u) => u.uid !== profile.uid).length === 0 ? (
              <p className="text-xs text-slate-500">नए सदस्य जुड़ने पर यहाँ दिखेंगे।</p>
            ) : (
              <div className="space-y-2.5">
                {users
                  .filter((u) => u.uid !== profile.uid)
                  .slice(0, 5)
                  .map((u) => (
                    <button
                      key={u.uid}
                      type="button"
                      onClick={() => handleOpenUserProfile(u.uid)}
                      className="w-full flex items-center gap-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 p-1.5 rounded-xl transition-colors"
                    >
                      <div className="w-9 h-9 rounded-full overflow-hidden bg-amber-100 dark:bg-amber-950/60 shrink-0 flex items-center justify-center text-xs font-bold text-[#D95D24]">
                        {u.avatarUrl ? (
                          <ResolvedImg
                            src={u.avatarUrl}
                            alt={u.displayName}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          u.displayName.slice(0, 1)
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold truncate">{u.displayName}</p>
                        <p className="text-[11px] text-slate-500 truncate">@{u.username}</p>
                      </div>
                    </button>
                  ))}
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Mobile Fixed Instagram-style Bottom Navigation Bar */}
      <nav
        aria-label="मोबाइल नेविगेशन"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-15 bg-white/95 dark:bg-[#171A21]/95 backdrop-blur-lg border-t border-slate-200/80 dark:border-slate-800/80 shadow-[0_-4px_20px_rgba(0,0,0,0.06)] grid grid-cols-5 items-center"
      >
        {[
          { id: 'home' as NavTab, label: 'होम', icon: Home },
          { id: 'photos' as NavTab, label: 'गैलरी', icon: ImageIcon },
          { id: 'videos' as NavTab, label: 'Reels', icon: Video },
          { id: 'friends' as NavTab, label: 'संगवारी', icon: Users },
          { id: 'profile' as NavTab, label: 'प्रोफ़ाइल', icon: UserIcon },
        ].map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelectTab(item.id)}
              className={`hs-btn h-full flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors ${
                active
                  ? 'text-[#D95D24] dark:text-[#F59E0B]'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <span
                className={`p-1 rounded-xl transition-colors ${
                  active ? 'bg-[#D95D24]/12' : ''
                }`}
              >
                <Icon className="w-5 h-5" />
              </span>
              <span className="truncate max-w-[64px]">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Undo / Restore Toast */}
      {undoToast && (
        <div
          role="status"
          className="hs-modal-pop fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-[65] max-w-[92vw] px-4 py-2.5 rounded-2xl bg-slate-900/95 text-white text-xs font-semibold shadow-2xl border border-white/10 flex items-center gap-3"
        >
          <span>{undoToast.message}</span>
          {undoToast.post && (
            <button
              type="button"
              onClick={() => undoToast.post && void handleRestorePost(undoToast.post)}
              className="text-amber-400 hover:underline font-bold shrink-0"
            >
              वापस लाएं
            </button>
          )}
          <button
            type="button"
            onClick={() => setUndoToast(null)}
            aria-label="बंद करें"
            className="text-white/60 hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Global Full-Screen Photo Viewer from Home Feed */}
      {homeLightboxIndex !== null && homePhotos.length > 0 && (
        <PhotoLightboxModal
          photos={homePhotos}
          initialIndex={homeLightboxIndex}
          currentProfile={profile}
          isAdmin={isAdmin}
          savedIds={savedIds}
          prefs={mediaPrefs}
          canDownload={accessEval.canDownloadMedia}
          onToggleSave={handleToggleSave}
          onOpenQr={(p) => setQrPost(p)}
          onPostUpdated={handlePostUpdated}
          onPostDeleted={handlePostDeleted}
          onOpenUserProfile={handleOpenUserProfile}
          onGoHome={() => {
            setHomeLightboxIndex(null);
            setActiveTab('home');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onClose={() => {
            setHomeLightboxIndex(null);
            const y = savedHomeScrollRef.current;
            requestAnimationFrame(() => window.scrollTo({ top: y, behavior: 'auto' }));
          }}
        />
      )}

      {/* Global Full-Screen Reels Viewer from Home Feed */}
      {homeReelIndex !== null && homeVideos.length > 0 && (
        <ReelsViewerModal
          videos={homeVideos}
          initialIndex={homeReelIndex}
          currentProfile={profile}
          isAdmin={isAdmin}
          savedIds={savedIds}
          prefs={mediaPrefs}
          canDownload={accessEval.canDownloadMedia}
          onToggleSave={handleToggleSave}
          onUpdatePref={handleUpdateMediaPref}
          onPostUpdated={handlePostUpdated}
          onPostDeleted={handlePostDeleted}
          onOpenUserProfile={handleOpenUserProfile}
          onGoHome={() => {
            setHomeReelIndex(null);
            setActiveTab('home');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onClose={() => {
            setHomeReelIndex(null);
            const y = savedHomeScrollRef.current;
            requestAnimationFrame(() => window.scrollTo({ top: y, behavior: 'auto' }));
          }}
        />
      )}

      {/* Post & Story Composer Modals */}
      {composerOpen && composerMode === 'story' && (
        <StoryCreatorModal
          profile={profile}
          onClose={() => setComposerOpen(false)}
          onPublished={loadAllData}
        />
      )}
      {composerOpen && composerMode !== 'story' && (
        <ComposerModal
          profile={profile}
          initialMode={composerMode}
          initialMediaType={composerMediaType}
          playlists={playlists}
          requirePostApproval={appSettings.requirePostApproval}
          onClose={() => setComposerOpen(false)}
          onSuccess={loadAllData}
        />
      )}

      {/* Admission Request Modal for Unpermitted Actions */}
      {showAdmissionModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-lg w-full">
            <AdmissionGateBanner
              profile={profile}
              onClose={() => setShowAdmissionModal(false)}
              onRefreshStatus={loadAllData}
            />
          </div>
        </div>
      )}

      {/* QR Code Photo Card Modal */}
      {qrPost && <QrPhotoModal post={qrPost} onClose={() => setQrPost(null)} />}

      {/* Persistent In-Session Video Upload Progress Banner */}
      <UploadStatusBanner />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MainApp />
    </ErrorBoundary>
  );
}
