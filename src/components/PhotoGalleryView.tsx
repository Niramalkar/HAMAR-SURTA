import React, { useMemo, useRef, useState } from 'react';
import type { PostItem, UserPublic } from '../types';
import { ResolvedImg, ResolvedVideo } from './ResolvedMedia';
import { GalleryPinLock } from './GalleryPinLock';
import { GalleryQuickUploadModal } from './GalleryQuickUploadModal';
import { PhotoLightboxModal } from './PhotoLightboxModal';
import { ReelsViewerModal } from './ReelsViewerModal';
import { MediaActionsMenu } from './MediaActionsMenu';
import { apiFetch, downloadProtectedFile, formatBytes } from '../services/api';
import {
  DEFAULT_GALLERY_PIN,
  addHiddenBundledId,
  isGallerySessionUnlocked,
  loadHiddenBundledIds,
  resetGalleryPinToDefault,
  sanitizePinInput,
  saveCustomGalleryPin,
  setGallerySessionUnlocked,
  validateNewGalleryPin,
} from '../utils/galleryPin';
import type { MediaPreferences } from '../utils/mediaHub';
import { NSS_ALBUM_NAME, mergeGalleryPosts } from '../utils/nssGallerySeed';
import { inferSafeExtension } from '../utils/cloudMedia';
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpDown,
  Bookmark,
  Camera,
  CheckCircle2,
  Cloud,
  Download,
  Image as ImageIcon,
  KeyRound,
  LayoutGrid,
  List,
  Lock,
  Play,
  QrCode,
  Search,
  Trash2,
  Upload,
  User as UserIcon,
  Video,
  X,
} from 'lucide-react';

interface PhotoGalleryViewProps {
  posts: PostItem[];
  currentProfile: UserPublic | null;
  isAdmin: boolean;
  cloudOnly?: boolean;
  hideBundledSeeds?: boolean;
  savedIds: ReadonlySet<string>;
  mediaPrefs: MediaPreferences;
  onToggleSave: (postId: string) => void;
  onUpdateMediaPref: <K extends keyof MediaPreferences>(
    key: K,
    value: MediaPreferences[K]
  ) => void;
  onOpenPhotoComposer: () => void;
  onOpenPrivateVault: () => void;
  onOpenUserProfile: (uid: string) => void;
  onPostDeleted: (postId: string, postSnapshot?: PostItem) => void;
  onPostUpdated?: (updated: PostItem) => void;
  onGalleryUploaded?: () => void;
  onGalleryCleared?: (nextSettings: import('../types').AppSettings, includeTextPosts: boolean) => void;
  onRequireAuth?: () => void;
  onOpenQr?: (post: PostItem) => void;
  onBackHome?: () => void;
  canDownload?: boolean;
}

const ALBUM_FILTERS = [
  'सभी',
  NSS_ALBUM_NAME,
  'खास यादें',
  'त्योहार',
  'संस्कृति',
  'परिवार',
  'सामान्य',
];

const UPLOAD_ALBUMS = ALBUM_FILTERS.filter((a) => a !== 'सभी');

export const PhotoGalleryView: React.FC<PhotoGalleryViewProps> = ({
  posts,
  currentProfile,
  isAdmin,
  cloudOnly = false,
  hideBundledSeeds = false,
  savedIds,
  mediaPrefs,
  onToggleSave,
  onUpdateMediaPref,
  onOpenPhotoComposer,
  onOpenPrivateVault,
  onOpenUserProfile,
  onPostDeleted,
  onPostUpdated,
  onGalleryUploaded,
  onGalleryCleared,
  onRequireAuth,
  onOpenQr,
  onBackHome,
  canDownload = true,
}) => {
  const [unlocked, setUnlocked] = useState<boolean>(() => isGallerySessionUnlocked());
  const [hiddenSeedIds, setHiddenSeedIds] = useState<Set<string>>(() => loadHiddenBundledIds());

  const [mediaFilter, setMediaFilter] = useState<'all' | 'photo' | 'video' | 'mine' | 'saved'>('all');
  const [albumFilter, setAlbumFilter] = useState('सभी');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [searchTerm, setSearchTerm] = useState('');
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [reelIndex, setReelIndex] = useState<number | null>(null);
  const [showQuickUpload, setShowQuickUpload] = useState(false);
  const [galleryToast, setGalleryToast] = useState('');
  const savedScrollYRef = useRef<number>(0);

  // Admin PIN management modal state
  const [showPinModal, setShowPinModal] = useState(false);
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [pinMsg, setPinMsg] = useState('');
  const [pinError, setPinError] = useState('');

  // Admin one-click Clear Gallery modal state
  const [showClearModal, setShowClearModal] = useState(false);
  const [clearIncludeText, setClearIncludeText] = useState(false);
  const [clearingGallery, setClearingGallery] = useState(false);

  const allGalleryItems = useMemo(() => {
    const merged = mergeGalleryPosts(posts, hiddenSeedIds, hideBundledSeeds);
    return merged.filter((p) => {
      if (p.mediaType !== 'photo' && p.mediaType !== 'video') return false;
      if (cloudOnly && p.mediaType === 'photo' && !p.isCloudGallery) return false;
      return true;
    });
  }, [posts, hiddenSeedIds, hideBundledSeeds, cloudOnly]);

  const counts = useMemo(() => {
    let photos = 0;
    let videos = 0;
    let nssCount = 0;
    let mine = 0;
    let saved = 0;
    for (const item of allGalleryItems) {
      if (item.mediaType === 'video') videos += 1;
      else photos += 1;
      if (item.album === NSS_ALBUM_NAME) nssCount += 1;
      if (currentProfile?.uid && item.authorId === currentProfile.uid) mine += 1;
      if (savedIds.has(item.id)) saved += 1;
    }
    return { total: allGalleryItems.length, photos, videos, nssCount, mine, saved };
  }, [allGalleryItems, currentProfile?.uid, savedIds]);

  const filteredItems = useMemo(() => {
    const list = allGalleryItems.filter((p) => {
      if (mediaFilter === 'photo' && p.mediaType !== 'photo') return false;
      if (mediaFilter === 'video' && p.mediaType !== 'video') return false;
      if (mediaFilter === 'mine' && (!currentProfile?.uid || p.authorId !== currentProfile.uid)) {
        return false;
      }
      if (mediaFilter === 'saved' && !savedIds.has(p.id)) return false;
      if (
        albumFilter !== 'सभी' &&
        p.album !== albumFilter &&
        p.chhattisgarhCategory !== albumFilter
      ) {
        return false;
      }
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        return (
          p.caption.toLowerCase().includes(q) ||
          p.authorName.toLowerCase().includes(q) ||
          p.album.toLowerCase().includes(q)
        );
      }
      return true;
    });
    return [...list].sort((a, b) =>
      sortOrder === 'newest'
        ? (b.createdAtMs || 0) - (a.createdAtMs || 0)
        : (a.createdAtMs || 0) - (b.createdAtMs || 0)
    );
  }, [allGalleryItems, mediaFilter, albumFilter, searchTerm, sortOrder, currentProfile?.uid, savedIds]);

  const filteredPhotos = useMemo(
    () => filteredItems.filter((i) => i.mediaType === 'photo'),
    [filteredItems]
  );
  const filteredVideos = useMemo(
    () => filteredItems.filter((i) => i.mediaType === 'video'),
    [filteredItems]
  );

  const notify = (msg: string) => {
    setGalleryToast(msg);
    setTimeout(() => setGalleryToast((prev) => (prev === msg ? '' : prev)), 2600);
  };

  const handleOpenItem = (item: PostItem) => {
    savedScrollYRef.current = window.scrollY;
    if (item.mediaType === 'video') {
      const vIdx = filteredVideos.findIndex((v) => v.id === item.id);
      setReelIndex(vIdx >= 0 ? vIdx : 0);
    } else {
      const pIdx = filteredPhotos.findIndex((p) => p.id === item.id);
      setLightboxIndex(pIdx >= 0 ? pIdx : 0);
    }
  };

  const handleCloseViewer = () => {
    setLightboxIndex(null);
    setReelIndex(null);
    // Restore user's exact scroll position where they clicked the photo/video
    const targetY = savedScrollYRef.current;
    requestAnimationFrame(() => {
      window.scrollTo({ top: targetY, behavior: 'auto' });
    });
  };

  const handleUnlock = () => {
    setGallerySessionUnlocked(true);
    setUnlocked(true);
  };

  const handleLockGallery = () => {
    setLightboxIndex(null);
    setReelIndex(null);
    setShowQuickUpload(false);
    setShowPinModal(false);
    setGallerySessionUnlocked(false);
    setUnlocked(false);
  };

  const handleSaveNewPin = (e: React.FormEvent) => {
    e.preventDefault();
    setPinError('');
    setPinMsg('');
    const check = validateNewGalleryPin(newPin, confirmPin);
    if (!check.ok) {
      setPinError(check.error);
      return;
    }
    saveCustomGalleryPin(check.cleanPin);
    setNewPin('');
    setConfirmPin('');
    setPinMsg('गैलरी PIN सफलतापूर्वक अपडेट हो गया।');
    setTimeout(() => {
      setShowPinModal(false);
      setPinMsg('');
    }, 800);
  };

  const handleResetPin = () => {
    resetGalleryPinToDefault();
    setPinError('');
    setPinMsg(`PIN रीसेट होकर डिफ़ॉल्ट (${DEFAULT_GALLERY_PIN}) हो गया।`);
    setTimeout(() => {
      setShowPinModal(false);
      setPinMsg('');
    }, 900);
  };

  const handleItemDeleted = (id: string) => {
    const snapshot = allGalleryItems.find((i) => i.id === id);
    if (id.startsWith('nss_2026_')) {
      setHiddenSeedIds(addHiddenBundledId(id));
    }
    onPostDeleted(id, snapshot);
  };

  const handleOpenQuickUpload = () => {
    if (!currentProfile) {
      onRequireAuth?.();
      return;
    }
    setShowQuickUpload(true);
  };

  const handleConfirmClearGallery = async () => {
    if (!isAdmin) return;
    setClearingGallery(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        deletedPostsCount: number;
        deletedStoriesCount: number;
        appSettings: import('../types').AppSettings;
      }>('/api/admitter/clear-gallery', {
        method: 'POST',
        body: JSON.stringify({
          includeTextPosts: clearIncludeText,
          includeStories: true,
        }),
      });
      setShowClearModal(false);
      onGalleryCleared?.(res.appSettings, clearIncludeText);
      notify(`गैलरी पूरी तरह खाली हो गई (${res.deletedPostsCount} पोस्ट, ${res.deletedStoriesCount} स्टोरी हटाई गईं)। अब आपके नए अपलोड हमेशा सुरक्षित रहेंगे।`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'गैलरी खाली करने में समस्या आई।');
    } finally {
      setClearingGallery(false);
    }
  };

  if (!unlocked) {
    return (
      <div className="py-2 sm:py-4">
        <GalleryPinLock
          title={cloudOnly ? 'क्लाउड फुल-साइज गैलरी' : 'फ़ोटो व वीडियो गैलरी'}
          itemCount={counts.total}
          cloudOnly={cloudOnly}
          onUnlock={handleUnlock}
          onBackHome={onBackHome}
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="bg-white/95 dark:bg-[#171A21]/95 backdrop-blur-md border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-1.5">
            {onBackHome && (
              <button
                type="button"
                onClick={onBackHome}
                data-testid="gallery-back-home-btn"
                className="hs-btn min-h-[34px] px-3 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                <span>होम पर वापस जाएं</span>
              </button>
            )}
            <h2 className="text-xl font-bold flex items-center gap-2 text-slate-900 dark:text-white">
              {cloudOnly && <Cloud className="w-5 h-5 text-[#146C53]" />}
              {cloudOnly ? 'क्लाउड फुल-साइज गैलरी' : 'फ़ोटो व वीडियो गैलरी'}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              PIN से सुरक्षित संग्रह — {counts.photos} फ़ोटो व {counts.videos} वीडियो (NSS शिविर 2026: {counts.nssCount})। फ़ोटो पर क्लिक करके बाएं/दाएं स्वाइप व ज़ूम करें।
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleLockGallery}
              className="hs-btn min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Lock className="w-3.5 h-3.5 text-[#D95D24]" />
              गैलरी लॉक करें
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  setPinError('');
                  setPinMsg('');
                  setNewPin('');
                  setConfirmPin('');
                  setShowPinModal(true);
                }}
                className="hs-btn min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <KeyRound className="w-3.5 h-3.5 text-[#146C53]" />
                PIN बदलें
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={handleOpenQuickUpload}
            className="hs-btn min-h-[44px] px-4 py-2 rounded-xl bg-gradient-to-r from-[#D95D24] to-[#E87A2B] text-white text-xs sm:text-sm font-semibold flex items-center gap-2 shadow-md hover:opacity-95 whitespace-nowrap"
          >
            <Upload className="w-4 h-4" />
            फ़ोटो / वीडियो जोड़ें
          </button>
          <button
            type="button"
            onClick={onOpenPhotoComposer}
            className="hs-btn min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-2 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Camera className="w-4 h-4 text-[#D95D24]" />
            फ़ोटो क्रॉप / सिंगल
          </button>
          <button
            type="button"
            onClick={onOpenPrivateVault}
            className="hs-btn min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-2 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Lock className="w-4 h-4 text-[#146C53]" />
            प्राइवेट गैलरी
          </button>
          {isAdmin && (counts.total > 0 || !hideBundledSeeds) && (
            <button
              type="button"
              data-testid="clear-gallery-btn"
              onClick={() => {
                setClearIncludeText(false);
                setShowClearModal(true);
              }}
              className="hs-btn min-h-[44px] px-4 py-2 rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50/70 dark:bg-red-950/30 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-2 hover:bg-red-100 dark:hover:bg-red-950/50 whitespace-nowrap"
            >
              <Trash2 className="w-4 h-4" />
              एक क्लिक में खाली करें
            </button>
          )}
        </div>
      </div>

      {galleryToast && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 text-xs font-semibold">
          {galleryToast}
        </div>
      )}

      {/* Media Type, Sort, View Toggle & Search Row */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
          <div
            className="flex items-center gap-1 p-1 bg-white/90 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-800 rounded-xl overflow-x-auto no-scrollbar max-w-full"
            role="tablist"
            aria-label="मीडिया प्रकार फ़िल्टर"
          >
            {[
              { id: 'all' as const, label: `सभी (${counts.total})` },
              { id: 'photo' as const, label: `फ़ोटो (${counts.photos})`, icon: ImageIcon },
              { id: 'video' as const, label: `वीडियो (${counts.videos})`, icon: Video },
              { id: 'mine' as const, label: `मेरी अपलोड (${counts.mine})`, icon: UserIcon },
              { id: 'saved' as const, label: `पसंदीदा (${counts.saved})`, icon: Bookmark },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = mediaFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setMediaFilter(tab.id)}
                  className={`hs-btn min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                    active
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {Icon && <Icon className="w-3.5 h-3.5 shrink-0" />}
                  <span className="tabular-nums">{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
            <button
              type="button"
              onClick={() => setSortOrder((s) => (s === 'newest' ? 'oldest' : 'newest'))}
              aria-label="क्रम बदलें"
              data-testid="gallery-sort-btn"
              className="hs-btn min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#171A21] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
            >
              <ArrowUpDown className="w-3.5 h-3.5 text-[#D95D24]" />
              <span>{sortOrder === 'newest' ? 'नया पहले' : 'पुराना पहले'}</span>
            </button>
            <div className="flex items-center p-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#171A21]">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                aria-label="ग्रिड व्यू"
                aria-pressed={viewMode === 'grid'}
                className={`p-1.5 rounded-lg transition-colors ${
                  viewMode === 'grid'
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                aria-label="लिस्ट व्यू"
                aria-pressed={viewMode === 'list'}
                className={`p-1.5 rounded-lg transition-colors ${
                  viewMode === 'list'
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <List className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        <div className="relative w-full">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="फ़ोटो, वीडियो, सदस्य या कैप्शन खोजें..."
            aria-label="गैलरी खोजें"
            className="w-full min-h-[42px] pl-10 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#171A21] text-sm"
          />
        </div>
      </div>

      {/* Album Filter Bar */}
      <div className="flex items-center gap-1 p-1 bg-slate-100/90 dark:bg-slate-800/80 rounded-xl overflow-x-auto no-scrollbar">
        {ALBUM_FILTERS.map((alb) => (
          <button
            key={alb}
            type="button"
            onClick={() => setAlbumFilter(alb)}
            className={`hs-btn min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 ${
              albumFilter === alb
                ? 'bg-white dark:bg-[#171A21] text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {alb}
          </button>
        ))}
      </div>

      {filteredItems.length === 0 ? (
        <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-3 shadow-sm">
          <p className="text-sm text-slate-600 dark:text-slate-400">
            इस एल्बम या फ़िल्टर में अभी कोई फ़ोटो/वीडियो नहीं मिला।
          </p>
          <button
            type="button"
            onClick={handleOpenQuickUpload}
            className="hs-btn min-h-[44px] px-5 py-2.5 rounded-xl bg-[#D95D24] text-white text-sm font-semibold inline-flex items-center gap-2 shadow-md"
          >
            <Upload className="w-4 h-4" />
            नई फ़ोटो / वीडियो अपलोड करें
          </button>
        </div>
      ) : viewMode === 'list' ? (
        <div
          data-testid="gallery-list"
          className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800 overflow-visible shadow-sm"
        >
          {filteredItems.map((item) => {
            const isVideo = item.mediaType === 'video';
            return (
              <div
                key={item.id}
                data-testid="gallery-card"
                className="p-3 sm:p-3.5 flex items-center justify-between gap-3"
              >
                <button
                  type="button"
                  onClick={() => handleOpenItem(item)}
                  className="flex items-center gap-3 min-w-0 flex-1 text-left"
                >
                  <div className={`relative w-16 h-16 rounded-xl overflow-hidden shrink-0 ${isVideo ? 'bg-slate-950' : 'bg-slate-100 dark:bg-slate-900'}`}>
                    {isVideo ? (
                      <>
                        <ResolvedVideo
                          src={item.mediaUrl}
                          preload="metadata"
                          muted
                          playsInline
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-black/30 flex items-center justify-center">
                          <Play className="w-5 h-5 text-white fill-current" />
                        </div>
                      </>
                    ) : (
                      <ResolvedImg
                        src={item.mediaUrl}
                        alt={item.caption || item.authorName}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    )}
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {item.caption || item.album || (isVideo ? 'वीडियो याद' : 'फ़ोटो याद')}
                    </p>
                    <p className="text-xs text-slate-500 truncate">
                      {item.authorName} · {item.album || 'सामान्य'}
                      {item.fileSizeBytes ? ` · ${formatBytes(item.fileSizeBytes)}` : ''}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {isVideo ? 'वीडियो / Reel' : 'फ़ोटो'} ·{' '}
                      {item.createdAtMs
                        ? new Date(item.createdAtMs).toLocaleDateString('hi-IN')
                        : ''}
                    </p>
                  </div>
                </button>
                <div className="flex items-center gap-0.5 shrink-0 text-slate-500">
                  {canDownload && (
                    <button
                      type="button"
                      onClick={() => {
                        const rawExt = inferSafeExtension(item.mediaUrl);
                        const safeExt = rawExt && rawExt !== '.bin' ? rawExt : isVideo ? '.mp4' : '.jpg';
                        downloadProtectedFile(item.mediaUrl, `hamar-surta-${item.id}${safeExt}`);
                      }}
                      aria-label={isVideo ? 'वीडियो डाउनलोड करें' : 'फ़ोटो डाउनलोड करें'}
                      className="hs-btn p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Download className="w-4 h-4" />
                    </button>
                  )}
                  <MediaActionsMenu
                    post={item}
                    currentProfile={currentProfile}
                    isAdmin={isAdmin}
                    isSaved={savedIds.has(item.id)}
                    onToggleSave={() => {
                      onToggleSave(item.id);
                      notify(savedIds.has(item.id) ? 'सेव से हटाया गया।' : 'गैलरी में सेव हुआ!');
                    }}
                    onOpenQr={onOpenQr}
                    onPostUpdated={onPostUpdated}
                    onPostDeleted={handleItemDeleted}
                    onRequireAuth={onRequireAuth}
                    canDownload={canDownload}
                    isVideo={isVideo}
                    videoQuality={mediaPrefs.videoQuality}
                    onChangeVideoQuality={(q) => onUpdateMediaPref('videoQuality', q)}
                    captionsEnabled={mediaPrefs.captionsEnabled}
                    onToggleCaptions={() =>
                      onUpdateMediaPref('captionsEnabled', !mediaPrefs.captionsEnabled)
                    }
                    onFeedback={notify}
                  />
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div
          data-testid="gallery-grid"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
        >
          {filteredItems.map((item) => {
            const isVideo = item.mediaType === 'video';
            return (
              <div
                key={item.id}
                data-testid="gallery-card"
                className="group relative bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-visible shadow-sm flex flex-col"
              >
                <button
                  type="button"
                  onClick={() => handleOpenItem(item)}
                  aria-label={item.caption || `${isVideo ? 'वीडियो' : 'फ़ोटो'} खोलें`}
                  className={`relative aspect-[4/3] w-full overflow-hidden rounded-t-2xl ${isVideo ? 'bg-slate-950' : 'bg-slate-100 dark:bg-slate-900'}`}
                >
                  {isVideo ? (
                    <>
                      <ResolvedVideo
                        src={item.mediaUrl}
                        preload="metadata"
                        muted
                        playsInline
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute inset-0 bg-black/25 flex items-center justify-center group-hover:bg-black/35 transition-colors">
                        <span className="w-12 h-12 rounded-full bg-white/90 text-[#D95D24] flex items-center justify-center shadow-md">
                          <Play className="w-5 h-5 ml-0.5 fill-current" />
                        </span>
                      </div>
                      <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md bg-black/70 text-white text-[11px] font-semibold flex items-center gap-1">
                        <Video className="w-3 h-3" />
                        Reel
                      </span>
                    </>
                  ) : (
                    <ResolvedImg
                      src={item.mediaUrl}
                      alt={item.caption || item.authorName}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end p-3 text-left pointer-events-none">
                    <p className="text-xs text-white line-clamp-2">{item.caption}</p>
                  </div>
                </button>

                <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => onOpenUserProfile(item.authorId)}
                      className="font-semibold text-slate-800 dark:text-slate-200 truncate hover:text-[#D95D24] block max-w-full"
                    >
                      {item.album || item.authorName}
                    </button>
                    {item.fileSizeBytes ? (
                      <span className="text-[11px] text-slate-500">{formatBytes(item.fileSizeBytes)}</span>
                    ) : (
                      <span className="text-[11px] text-slate-500 truncate block">
                        {isVideo ? 'वीडियो याद' : item.authorName}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0 text-slate-500">
                    {onOpenQr && item.status === 'active' && !isVideo && (
                      <button
                        type="button"
                        onClick={() => onOpenQr(item)}
                        aria-label="QR कोड"
                        className="hs-btn p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-[#D95D24]"
                      >
                        <QrCode className="w-4 h-4" />
                      </button>
                    )}
                    {canDownload && (
                      <button
                        type="button"
                        onClick={() => {
                          const rawExt = inferSafeExtension(item.mediaUrl);
                          const safeExt = rawExt && rawExt !== '.bin' ? rawExt : isVideo ? '.mp4' : '.jpg';
                          downloadProtectedFile(item.mediaUrl, `hamar-surta-${item.id}${safeExt}`);
                        }}
                        aria-label={isVideo ? 'वीडियो डाउनलोड करें' : 'फ़ोटो डाउनलोड करें'}
                        className="hs-btn p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Download className="w-4 h-4" />
                      </button>
                    )}
                    <MediaActionsMenu
                      post={item}
                      currentProfile={currentProfile}
                      isAdmin={isAdmin}
                      isSaved={savedIds.has(item.id)}
                      onToggleSave={() => {
                        onToggleSave(item.id);
                        notify(savedIds.has(item.id) ? 'सेव से हटाया गया।' : 'गैलरी में सेव हुआ!');
                      }}
                      onOpenQr={onOpenQr}
                      onPostUpdated={onPostUpdated}
                      onPostDeleted={handleItemDeleted}
                      onRequireAuth={onRequireAuth}
                      canDownload={canDownload}
                      isVideo={isVideo}
                      videoQuality={mediaPrefs.videoQuality}
                      onChangeVideoQuality={(q) => onUpdateMediaPref('videoQuality', q)}
                      captionsEnabled={mediaPrefs.captionsEnabled}
                      onToggleCaptions={() =>
                        onUpdateMediaPref('captionsEnabled', !mediaPrefs.captionsEnabled)
                      }
                      onFeedback={notify}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Full-Screen Photo Lightbox with Swipe & Pinch/Double-Tap Zoom */}
      {lightboxIndex !== null && filteredPhotos.length > 0 && (
        <PhotoLightboxModal
          photos={filteredPhotos}
          initialIndex={lightboxIndex}
          currentProfile={currentProfile}
          isAdmin={isAdmin}
          savedIds={savedIds}
          prefs={mediaPrefs}
          canDownload={canDownload}
          onToggleSave={onToggleSave}
          onOpenQr={onOpenQr}
          onPostUpdated={onPostUpdated}
          onPostDeleted={handleItemDeleted}
          onOpenUserProfile={onOpenUserProfile}
          onRequireAuth={onRequireAuth}
          onGoHome={
            onBackHome
              ? () => {
                  setLightboxIndex(null);
                  onBackHome();
                }
              : undefined
          }
          onClose={handleCloseViewer}
        />
      )}

      {/* Full-Screen Reels Video Viewer */}
      {reelIndex !== null && filteredVideos.length > 0 && (
        <ReelsViewerModal
          videos={filteredVideos}
          initialIndex={reelIndex}
          currentProfile={currentProfile}
          isAdmin={isAdmin}
          savedIds={savedIds}
          prefs={mediaPrefs}
          canDownload={canDownload}
          onToggleSave={onToggleSave}
          onUpdatePref={onUpdateMediaPref}
          onPostUpdated={onPostUpdated}
          onPostDeleted={handleItemDeleted}
          onOpenUserProfile={onOpenUserProfile}
          onRequireAuth={onRequireAuth}
          onGoHome={
            onBackHome
              ? () => {
                  setReelIndex(null);
                  onBackHome();
                }
              : undefined
          }
          onClose={handleCloseViewer}
        />
      )}

      {/* Multi-file Photo & Video Upload Modal */}
      {showQuickUpload && currentProfile && (
        <GalleryQuickUploadModal
          profile={currentProfile}
          defaultAlbum={albumFilter !== 'सभी' ? albumFilter : NSS_ALBUM_NAME}
          albums={UPLOAD_ALBUMS}
          onClose={() => setShowQuickUpload(false)}
          onUploaded={() => {
            onGalleryUploaded?.();
          }}
        />
      )}

      {/* Admin Change Gallery PIN Modal */}
      {showPinModal && isAdmin && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="गैलरी PIN बदलें"
        >
          <div className="hs-modal-pop bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-3xl max-w-sm w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#146C53]" />
                गैलरी PIN बदलें
              </h3>
              <button
                type="button"
                onClick={() => setShowPinModal(false)}
                aria-label="बंद करें"
                className="hs-btn p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {pinError && (
              <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{pinError}</span>
              </div>
            )}
            {pinMsg && (
              <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 text-xs flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{pinMsg}</span>
              </div>
            )}

            <form onSubmit={handleSaveNewPin} className="space-y-3">
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 space-y-1">
                <span>नया PIN (4-8 अंक)</span>
                <input
                  type="password"
                  inputMode="numeric"
                  value={newPin}
                  onChange={(e) => setNewPin(sanitizePinInput(e.target.value))}
                  placeholder="उदा: 2026"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm tabular-nums"
                />
              </label>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 space-y-1">
                <span>PIN दोबारा दर्ज करें</span>
                <input
                  type="password"
                  inputMode="numeric"
                  value={confirmPin}
                  onChange={(e) => setConfirmPin(sanitizePinInput(e.target.value))}
                  placeholder="नया PIN दोबारा लिखें"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm tabular-nums"
                />
              </label>
              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleResetPin}
                  className="hs-btn min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  डिफ़ॉल्ट ({DEFAULT_GALLERY_PIN})
                </button>
                <button
                  type="submit"
                  className="hs-btn min-h-[40px] px-4 rounded-xl bg-[#146C53] text-white text-xs font-semibold shadow-sm hover:opacity-95"
                >
                  PIN सहेजें
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Admin One-Click Clear Gallery Modal */}
      {showClearModal && isAdmin && (
        <div
          className="fixed inset-0 z-[90] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="पूरी गैलरी खाली करें"
          onClick={(e) => {
            if (e.target === e.currentTarget && !clearingGallery) setShowClearModal(false);
          }}
        >
          <div className="hs-modal-pop bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Trash2 className="w-5 h-5 text-red-600" />
                  पूरी गैलरी खाली करें?
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  सभी फ़ोटो, वीडियो, गाना/ऑडियो, स्टोरी और डिफ़ॉल्ट 50 NSS फ़ोटो एक क्लिक में हट जाएंगे।
                </p>
              </div>
              <button
                type="button"
                disabled={clearingGallery}
                onClick={() => setShowClearModal(false)}
                className="hs-btn p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-2xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-200 leading-relaxed">
              आपके यूजर अकाउंट, लॉगिन, PIN लॉक (`2026`) और ऐप सेटिंग्स पूरी तरह सुरक्षित रहेंगे। इसके बाद आप जो भी फ़ोटो, वीडियो या गाना अपलोड करेंगे, वह स्थायी रूप से सेव रहेगा।
            </div>

            <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={clearIncludeText}
                onChange={(e) => setClearIncludeText(e.target.checked)}
                className="rounded border-slate-300 accent-red-600"
              />
              <span>साथ में सभी टेक्स्ट / श्लोक पोस्ट भी हटाएं</span>
            </label>

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                disabled={clearingGallery}
                onClick={() => setShowClearModal(false)}
                className="hs-btn flex-1 min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
              >
                रद्द करें
              </button>
              <button
                type="button"
                disabled={clearingGallery}
                data-testid="confirm-clear-gallery-btn"
                onClick={handleConfirmClearGallery}
                className="hs-btn flex-1 min-h-[44px] px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {clearingGallery ? 'खाली हो रहा है...' : 'हां, सब खाली करें'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
