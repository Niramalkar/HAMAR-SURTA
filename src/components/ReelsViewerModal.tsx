import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  ChevronDown,
  ChevronUp,
  Download,
  Film,
  Heart,
  Home,
  Maximize2,
  MessageCircle,
  Minimize2,
  Pause,
  Play,
  RefreshCw,
  Send,
  Share2,
  SlidersHorizontal,
  Trash2,
  VideoOff,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import { FIELD_LIMITS, type PostComment, type PostItem, type UserPublic } from '../types';
import { apiFetch, downloadProtectedFile, formatHindiDateTime } from '../services/api';
import { useResolvedMediaUrl } from '../hooks/useResolvedMediaUrl';
import { inferSafeExtension } from '../utils/cloudMedia';
import {
  diagnoseVideoUrlError,
  preloadCloudMediaHint,
  refreshFirebaseStorageUrl,
} from '../utils/cloudMediaCache';
import {
  type MediaPreferences,
  type PlaybackSpeed,
  type VideoQualitySetting,
  buildPostShareLink,
  buildSafeDownloadFilename,
  formatPlaybackTime,
  isDoubleTapEvent,
  nextPlaybackSpeed,
} from '../utils/mediaHub';
import {
  type NetworkTier,
  type ReelSlotRole,
  type VideoErrorDiagnosis,
  classifyVideoError,
  detectNetworkTier,
  getVisibleReelWindow,
  isFirebaseStorageUrl,
  isValidPlayableVideoUrl,
  pickDominantVisibleIndex,
  pickQualityHintLabel,
  resolveAdaptivePreloadMode,
  shouldAutoPlayReel,
} from '../utils/reelsEngine';
import { MediaActionsMenu } from './MediaActionsMenu';
import { ResolvedImg } from './ResolvedMedia';
import { ShareSheetModal } from './ShareSheetModal';

interface ReelsViewerModalProps {
  videos: PostItem[];
  initialIndex: number;
  currentProfile: UserPublic | null;
  isAdmin: boolean;
  savedIds: ReadonlySet<string>;
  prefs: MediaPreferences;
  canDownload?: boolean;
  onToggleSave: (postId: string) => void;
  onUpdatePref: <K extends keyof MediaPreferences>(key: K, value: MediaPreferences[K]) => void;
  onPostUpdated?: (updated: PostItem) => void;
  onPostDeleted?: (postId: string) => void;
  onOpenUserProfile: (uid: string) => void;
  onRequireAuth?: () => void;
  onGoHome?: () => void;
  onClose: () => void;
}

const QUALITY_CYCLE: VideoQualitySetting[] = ['auto', '1080p', '720p', '480p'];

interface ReelSlideItemProps {
  video: PostItem;
  role: ReelSlotRole;
  shouldMountVideo: boolean;
  isActive: boolean;
  isPaused: boolean;
  isMuted: boolean;
  isOffline: boolean;
  playbackSpeed: PlaybackSpeed;
  videoQuality: VideoQualitySetting;
  autoPlayReels: boolean;
  userInitiatedPlay: boolean;
  networkTier: NetworkTier;
  captionsEnabled: boolean;
  showPrivacyWatermark: boolean;
  onSurfaceClick: () => void;
  onExplicitPlay: () => void;
  onProgressUpdate: (currentTime: number, duration: number) => void;
  onReadyChange: (ready: boolean) => void;
  onBufferingChange: (buffering: boolean) => void;
  onMuteFallback: () => void;
  onPauseChange: (paused: boolean) => void;
  onRegisterVideoEl: (id: string, el: HTMLVideoElement | null) => void;
  onOpenProfile: () => void;
}

const ReelSlideItem: React.FC<ReelSlideItemProps> = ({
  video,
  role,
  shouldMountVideo,
  isActive,
  isPaused,
  isMuted,
  isOffline,
  playbackSpeed,
  videoQuality,
  autoPlayReels,
  userInitiatedPlay,
  networkTier,
  captionsEnabled,
  showPrivacyWatermark,
  onSurfaceClick,
  onExplicitPlay,
  onProgressUpdate,
  onReadyChange,
  onBufferingChange,
  onMuteFallback,
  onPauseChange,
  onRegisterVideoEl,
  onOpenProfile,
}) => {
  const hookResolvedUrl = useResolvedMediaUrl(shouldMountVideo ? video.mediaUrl : '');
  const resolvedPosterUrl = useResolvedMediaUrl(video.coverUrl);

  const [overrideUrl, setOverrideUrl] = useState<string>('');
  const [retryKey, setRetryKey] = useState(0);
  const [hasFirstFrame, setHasFirstFrame] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [diagnosis, setDiagnosis] = useState<VideoErrorDiagnosis | null>(null);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const stallTimerRef = useRef<number | null>(null);

  const activeSrc = overrideUrl || hookResolvedUrl;
  const preloadMode = resolveAdaptivePreloadMode(role, videoQuality, networkTier);

  const clearStallTimer = useCallback(() => {
    if (stallTimerRef.current !== null) {
      window.clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    setOverrideUrl('');
    setHasFirstFrame(false);
    setDiagnosis(null);
    setBuffering(false);
    clearStallTimer();
  }, [video.id, clearStallTimer]);

  // Register video element ref and check already-buffered frame (avoids invisible opacity-0 trap!)
  useEffect(() => {
    const el = videoElRef.current;
    onRegisterVideoEl(video.id, el);
    if (el && el.readyState >= 2) {
      setHasFirstFrame(true);
      setBuffering(false);
    }
    return () => {
      onRegisterVideoEl(video.id, null);
    };
  }, [video.id, activeSrc, shouldMountVideo, retryKey, onRegisterVideoEl]);

  // Strict single-active playback control (honors manual Play even if autoPlayReels is false!)
  useEffect(() => {
    const el = videoElRef.current;
    if (!el || !shouldMountVideo || !activeSrc) return;
    el.muted = isMuted;
    el.playbackRate = playbackSpeed;

    if (el.readyState >= 2 && !hasFirstFrame) {
      setHasFirstFrame(true);
      setBuffering(false);
    }

    const canPlayNow = shouldAutoPlayReel({
      isActive,
      isPaused,
      autoPlayPref: autoPlayReels,
      userInitiatedPlay,
      isOffline,
      hasDiagnosis: Boolean(diagnosis),
    });

    if (!canPlayNow) {
      el.pause();
      clearStallTimer();
      return;
    }

    // Watchdog timer only when actively trying to load without a decoded frame yet
    if (!hasFirstFrame && el.readyState < 2) {
      clearStallTimer();
      stallTimerRef.current = window.setTimeout(() => {
        if (!videoElRef.current || videoElRef.current.readyState < 2) {
          setBuffering(false);
          onBufferingChange(false);
          setDiagnosis(
            classifyVideoError({
              isOffline: typeof navigator !== 'undefined' && !navigator.onLine,
              isStalled: true,
              url: activeSrc,
            })
          );
        }
      }, 15000);
    }

    const playPromise = el.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch((err) => {
        const name = String((err as { name?: string })?.name || '');
        // Ignore harmless AbortError caused by fast scrolling between slides
        if (name === 'AbortError') return;
        if (!el.muted) {
          el.muted = true;
          onMuteFallback();
          el.play().catch((retryErr) => {
            if (String((retryErr as { name?: string })?.name || '') !== 'AbortError') {
              onPauseChange(true);
            }
          });
        } else {
          onPauseChange(true);
        }
      });
    }

    return () => {
      clearStallTimer();
    };
  }, [
    isActive,
    isPaused,
    isMuted,
    isOffline,
    playbackSpeed,
    autoPlayReels,
    userInitiatedPlay,
    activeSrc,
    shouldMountVideo,
    diagnosis,
    hasFirstFrame,
    retryKey,
    clearStallTimer,
    onBufferingChange,
    onMuteFallback,
    onPauseChange,
  ]);

  // Release media decoder when slide leaves the mount window or unmounts
  useEffect(() => {
    const el = videoElRef.current;
    return () => {
      clearStallTimer();
      if (el) {
        try {
          el.pause();
        } catch {
          // Ignore unmount pause errors
        }
      }
    };
  }, [clearStallTimer]);

  const handleVideoError = async (e: React.SyntheticEvent<HTMLVideoElement>) => {
    clearStallTimer();
    setBuffering(false);
    onBufferingChange(false);
    const mediaErrCode = e.currentTarget.error?.code ?? null;
    const offlineNow = typeof navigator !== 'undefined' && !navigator.onLine;
    if (offlineNow) {
      setDiagnosis(classifyVideoError({ isOffline: true, url: activeSrc }));
      return;
    }
    if (!isValidPlayableVideoUrl(activeSrc)) {
      setDiagnosis(classifyVideoError({ url: activeSrc }));
      return;
    }
    const httpStatus = await diagnoseVideoUrlError(activeSrc);
    setDiagnosis(
      classifyVideoError({
        mediaErrorCode: mediaErrCode,
        isOffline: offlineNow,
        httpStatus,
        url: activeSrc,
      })
    );
  };

  const handleRetry = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setDiagnosis(null);
    setHasFirstFrame(false);
    setBuffering(true);
    onBufferingChange(true);
    if (isFirebaseStorageUrl(video.mediaUrl)) {
      const fresh = await refreshFirebaseStorageUrl(video.mediaUrl);
      if (fresh) setOverrideUrl(fresh);
    }
    setRetryKey((k) => k + 1);
  };

  const handleLoadedMetadata = (e: React.SyntheticEvent<HTMLVideoElement>) => {
    const el = e.currentTarget;
    el.playbackRate = playbackSpeed;
    if (el.readyState >= 2 || el.videoWidth > 0) {
      clearStallTimer();
      setHasFirstFrame(true);
      setBuffering(false);
    }
    if (isActive) {
      onProgressUpdate(el.currentTime || 0, el.duration || 0);
    }
  };

  const handleReady = () => {
    clearStallTimer();
    setHasFirstFrame(true);
    setBuffering(false);
    setDiagnosis(null);
    if (isActive) {
      onReadyChange(true);
      onBufferingChange(false);
    }
  };

  const showCentralPlayButton =
    isActive && !diagnosis && !isOffline && (isPaused || (!autoPlayReels && !userInitiatedPlay));

  return (
    <div
      className="relative w-full h-full flex items-center justify-center bg-black overflow-hidden touch-pan-y"
      onClick={onSurfaceClick}
    >
      {/* Subtle desktop ambient backdrop */}
      {resolvedPosterUrl && (
        <div
          aria-hidden="true"
          className="hidden sm:block absolute inset-0 bg-cover bg-center opacity-25 blur-3xl scale-110 pointer-events-none"
          style={{ backgroundImage: `url(${resolvedPosterUrl})` }}
        />
      )}

      <div className="relative w-full h-full sm:w-auto sm:h-[94%] sm:aspect-[9/16] sm:max-w-[460px] flex items-center justify-center bg-black sm:rounded-3xl sm:overflow-hidden sm:border sm:border-white/10 sm:shadow-2xl">
        {/* Fast Thumbnail Poster Layer (visible immediately until first video frame renders) */}
        {!hasFirstFrame && (
          <div className="absolute inset-0 z-0 flex items-center justify-center bg-slate-950 pointer-events-none">
            {resolvedPosterUrl ? (
              <ResolvedImg
                src={resolvedPosterUrl}
                alt={video.caption || video.authorName}
                className="w-full h-full object-cover opacity-90"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-slate-900 via-black to-slate-950">
                <Film className="w-12 h-12 text-white/20" />
              </div>
            )}
          </div>
        )}

        {/* Loading Spinner (only when actively attempting playback & waiting/buffering) */}
        {isActive &&
          !showCentralPlayButton &&
          (!activeSrc || buffering || !hasFirstFrame) &&
          !diagnosis &&
          shouldMountVideo && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-black/30 pointer-events-none gap-2.5">
              <div className="w-11 h-11 rounded-full border-[3.5px] border-white/20 border-t-[#D95D24] animate-spin" />
              <span className="text-[11px] font-medium text-white/85 drop-shadow">
                {isOffline ? 'ऑफ़लाइन — कनेक्शन की प्रतीक्षा...' : 'वीडियो लोड हो रहा है...'}
              </span>
            </div>
          )}

        {/* Explicit Play button whenever paused or autoplay blocked/disabled */}
        {showCentralPlayButton && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onExplicitPlay();
            }}
            aria-label="वीडियो चलाएं"
            data-testid="reel-center-play-btn"
            className="absolute z-[15] w-16 h-16 rounded-full bg-black/60 hover:bg-black/80 backdrop-blur-md border border-white/35 flex items-center justify-center text-white shadow-2xl transition-transform active:scale-95"
          >
            <Play className="w-8 h-8 fill-current ml-1" />
          </button>
        )}

        {/* Diagnosed Error & Retry Overlay */}
        {isActive && diagnosis && (
          <div
            className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/88 p-6 text-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <VideoOff className="w-10 h-10 text-amber-400" />
            <p className="text-sm font-bold text-white">{diagnosis.title}</p>
            <p className="text-xs text-white/75 max-w-[270px] leading-relaxed">
              {diagnosis.hint}
            </p>
            {diagnosis.canRetry && (
              <button
                type="button"
                onClick={handleRetry}
                data-testid="reel-retry-btn"
                className="hs-btn min-h-[42px] px-5 py-2 rounded-full bg-[#D95D24] hover:bg-[#c2501c] text-white text-xs font-bold inline-flex items-center gap-2 shadow-lg"
              >
                <RefreshCw className="w-4 h-4" />
                पुनः प्रयास करें
              </button>
            )}
          </div>
        )}

        {/* Windowed Real <video> Element (mounted only for prev / active / next slots) */}
        {shouldMountVideo && activeSrc && !diagnosis && (
          <video
            key={`${video.id}-${retryKey}`}
            ref={videoElRef}
            src={activeSrc}
            poster={resolvedPosterUrl || undefined}
            playsInline
            loop
            muted={isMuted}
            preload={preloadMode}
            onLoadedMetadata={handleLoadedMetadata}
            onLoadedData={handleReady}
            onCanPlay={handleReady}
            onPlaying={handleReady}
            onWaiting={() => {
              if (isActive) {
                setBuffering(true);
                onBufferingChange(true);
              }
            }}
            onError={handleVideoError}
            onTimeUpdate={(e) => {
              if (!hasFirstFrame && e.currentTarget.currentTime > 0) {
                clearStallTimer();
                setHasFirstFrame(true);
                setBuffering(false);
              }
              if (!isActive) return;
              onProgressUpdate(e.currentTarget.currentTime || 0, e.currentTarget.duration || 0);
            }}
            className={`relative z-[1] w-full h-full object-contain transition-opacity duration-200 ${
              hasFirstFrame || isPaused ? 'opacity-100' : 'opacity-0'
            }`}
          />
        )}

        {showPrivacyWatermark && (
          <div className="absolute top-20 left-4 z-10 pointer-events-none text-[11px] font-semibold text-white/35">
            हमर सुरता · @{video.authorUsername}
          </div>
        )}

        {/* Per-Slide Author & Caption Info */}
        <div
          className="absolute bottom-14 inset-x-0 z-10 px-4 pb-3 pt-10 bg-gradient-to-t from-black/80 via-black/35 to-transparent pointer-events-none"
        >
          <div className="pr-16 space-y-1.5 pointer-events-auto">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenProfile();
              }}
              className="flex items-center gap-2.5 text-left"
            >
              <div className="w-9 h-9 rounded-full overflow-hidden bg-[#D95D24] border border-white/40 shrink-0 flex items-center justify-center text-xs font-bold">
                {video.authorAvatar ? (
                  <ResolvedImg
                    src={video.authorAvatar}
                    alt={video.authorName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  video.authorName.slice(0, 1)
                )}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold leading-tight truncate drop-shadow">
                  {video.authorName}
                </p>
                <p className="text-[11px] text-white/75 truncate">
                  {formatHindiDateTime(video.createdAtMs)}
                  {video.chhattisgarhCategory ? ` · ${video.chhattisgarhCategory}` : ''}
                </p>
              </div>
            </button>

            {captionsEnabled && video.caption && (
              <p className="text-xs sm:text-sm text-white/95 line-clamp-2 leading-relaxed drop-shadow">
                {video.caption}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export const ReelsViewerModal: React.FC<ReelsViewerModalProps> = ({
  videos,
  initialIndex,
  currentProfile,
  isAdmin,
  savedIds,
  prefs,
  canDownload = true,
  onToggleSave,
  onUpdatePref,
  onPostUpdated,
  onPostDeleted,
  onOpenUserProfile,
  onRequireAuth,
  onGoHome,
  onClose,
}) => {
  const safeInitial = Math.min(Math.max(0, initialIndex), Math.max(0, videos.length - 1));
  const [activeIndex, setActiveIndex] = useState(safeInitial);
  const [isPaused, setIsPaused] = useState(!prefs.autoPlayReels);
  const [userInitiatedPlay, setUserInitiatedPlay] = useState(false);
  const [isMuted, setIsMuted] = useState(prefs.mutedByDefault);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [playbackSpeed, setPlaybackSpeed] = useState<PlaybackSpeed>(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [networkTier, setNetworkTier] = useState<NetworkTier>(() => detectNetworkTier());
  const [heartBurst, setHeartBurst] = useState(false);
  const [statusToast, setStatusToast] = useState('');
  const [downloadRetryReady, setDownloadRetryReady] = useState(false);
  const [showPlayPulse, setShowPlayPulse] = useState<'play' | 'pause' | null>(null);

  const [likedMap, setLikedMap] = useState<Record<string, { liked: boolean; count: number }>>({});
  const [commentCountMap, setCommentCountMap] = useState<Record<string, number>>({});
  const [shareCountMap, setShareCountMap] = useState<Record<string, number>>({});

  const [showComments, setShowComments] = useState(false);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [showShareSheet, setShowShareSheet] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const slideRefs = useRef<Array<HTMLDivElement | null>>([]);
  const videoElMapRef = useRef<Map<string, HTMLVideoElement>>(new Map());
  const visibilityMapRef = useRef<Map<number, number>>(new Map());
  const initialScrollSettledRef = useRef(safeInitial === 0);
  const lastTapRef = useRef(0);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const pushedHistoryRef = useRef(false);
  const closedByPopstateRef = useRef(false);

  const currentVideo = videos[activeIndex];
  const mountedWindow = useMemo(
    () => getVisibleReelWindow(activeIndex, videos.length, 1),
    [activeIndex, videos.length]
  );

  const showToast = useCallback((msg: string) => {
    setStatusToast(msg);
    window.setTimeout(() => setStatusToast((prev) => (prev === msg ? '' : prev)), 2400);
  }, []);

  const registerVideoEl = useCallback((id: string, el: HTMLVideoElement | null) => {
    if (el) videoElMapRef.current.set(id, el);
    else videoElMapRef.current.delete(id);
  }, []);

  const getActiveVideoEl = useCallback((): HTMLVideoElement | null => {
    if (!currentVideo) return null;
    return videoElMapRef.current.get(currentVideo.id) || null;
  }, [currentVideo]);

  // Body scroll lock & browser back button support
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    try {
      window.history.pushState({ ...(window.history.state || {}), hsReelsViewer: true }, '');
      pushedHistoryRef.current = true;
    } catch {
      pushedHistoryRef.current = false;
    }
    const handlePopState = () => {
      if (pushedHistoryRef.current) {
        closedByPopstateRef.current = true;
        pushedHistoryRef.current = false;
        onCloseRef.current();
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('popstate', handlePopState);
      if (pushedHistoryRef.current && !closedByPopstateRef.current) {
        pushedHistoryRef.current = false;
        try {
          if (window.history.state && window.history.state.hsReelsViewer) {
            window.history.back();
          }
        } catch {
          // Ignore history error
        }
      }
    };
  }, []);

  // Scroll immediately to the clicked Reel BEFORE letting IntersectionObserver mutate activeIndex
  useEffect(() => {
    const scroller = scrollerRef.current;
    const targetSlide = slideRefs.current[safeInitial];
    if (scroller && targetSlide) {
      scroller.scrollTop = targetSlide.offsetTop;
      const rafId = window.requestAnimationFrame(() => {
        if (scrollerRef.current && slideRefs.current[safeInitial]) {
          scrollerRef.current.scrollTop = slideRefs.current[safeInitial]!.offsetTop;
        }
        initialScrollSettledRef.current = true;
      });
      return () => window.cancelAnimationFrame(rafId);
    }
    initialScrollSettledRef.current = true;
  }, [safeInitial]);

  // Real IntersectionObserver driving which single Reel is active & auto-playing
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || typeof IntersectionObserver === 'undefined') return;
    visibilityMapRef.current.clear();

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const idxAttr = entry.target.getAttribute('data-reel-index');
          if (idxAttr === null) continue;
          const idx = Number.parseInt(idxAttr, 10);
          if (Number.isNaN(idx)) continue;
          visibilityMapRef.current.set(idx, entry.intersectionRatio);
        }
        if (!initialScrollSettledRef.current) return;
        const ratios = Array.from(visibilityMapRef.current.entries()).map(([index, ratio]) => ({
          index,
          ratio,
        }));
        const dominant = pickDominantVisibleIndex(ratios, 0.55);
        if (dominant !== null) {
          setActiveIndex((prev) => (prev === dominant ? prev : dominant));
        }
      },
      {
        root: scroller,
        threshold: [0.25, 0.55, 0.85],
      }
    );

    slideRefs.current.forEach((node) => {
      if (node) observer.observe(node);
    });
    return () => observer.disconnect();
  }, [videos.length]);

  // Warm up next Reel virtual URL only when network is NOT slow / data-saver
  useEffect(() => {
    if (networkTier === 'slow' || prefs.videoQuality === '480p') return;
    const nextIdx = activeIndex + 1;
    if (nextIdx < videos.length) {
      preloadCloudMediaHint(videos[nextIdx].mediaUrl);
    }
  }, [activeIndex, videos, networkTier, prefs.videoQuality]);

  // Reset UI state when active Reel changes (without flickering already-mounted video!)
  useEffect(() => {
    setIsPaused(!prefs.autoPlayReels);
    setUserInitiatedPlay(false);
    setProgress(0);
    setCurrentTime(0);
    setDuration(0);
    setDownloadRetryReady(false);
    setShowComments(false);
    setComments([]);
  }, [currentVideo?.id, prefs.autoPlayReels]);

  // Track tab visibility, fullscreen changes, online/offline, and connection quality
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.hidden) {
        videoElMapRef.current.forEach((el) => el.pause());
        setIsPaused(true);
      }
    };
    const onFullscreenChange = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      setIsFullscreen(Boolean(doc.fullscreenElement || doc.webkitFullscreenElement));
    };
    const onOffline = () => {
      setIsOffline(true);
      videoElMapRef.current.forEach((el) => el.pause());
    };
    const onOnline = () => {
      setIsOffline(false);
      setNetworkTier(detectNetworkTier());
    };
    const conn = (navigator as Navigator & {
      connection?: { addEventListener?: (t: string, cb: () => void) => void; removeEventListener?: (t: string, cb: () => void) => void };
    }).connection;
    const onConnChange = () => setNetworkTier(detectNetworkTier());

    document.addEventListener('visibilitychange', onVisibilityChange);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange as EventListener);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    conn?.addEventListener?.('change', onConnChange);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', onFullscreenChange as EventListener);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      conn?.removeEventListener?.('change', onConnChange);
    };
  }, []);

  useEffect(() => {
    if (videos.length === 0) onClose();
    else if (activeIndex >= videos.length) setActiveIndex(videos.length - 1);
  }, [videos.length, activeIndex, onClose]);

  const scrollToIndex = useCallback(
    (nextIdx: number) => {
      const clamped = Math.min(Math.max(0, nextIdx), videos.length - 1);
      const slide = slideRefs.current[clamped];
      if (slide && scrollerRef.current) {
        scrollerRef.current.scrollTo({ top: slide.offsetTop, behavior: 'smooth' });
      }
      setActiveIndex(clamped);
    },
    [videos.length]
  );

  const goNext = useCallback(() => {
    if (activeIndex + 1 < videos.length) scrollToIndex(activeIndex + 1);
  }, [activeIndex, videos.length, scrollToIndex]);

  const goPrev = useCallback(() => {
    if (activeIndex > 0) scrollToIndex(activeIndex - 1);
  }, [activeIndex, scrollToIndex]);

  const seekBySeconds = useCallback(
    (deltaSec: number) => {
      const el = getActiveVideoEl();
      if (!el || !Number.isFinite(el.duration) || el.duration <= 0) return;
      const nextTime = Math.min(el.duration, Math.max(0, el.currentTime + deltaSec));
      el.currentTime = nextTime;
      setCurrentTime(nextTime);
      setProgress((nextTime / el.duration) * 100);
    },
    [getActiveVideoEl]
  );

  const toggleFullscreen = useCallback(async () => {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const container = containerRef.current as (HTMLDivElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    }) | null;
    const videoEl = getActiveVideoEl() as (HTMLVideoElement & {
      webkitEnterFullscreen?: () => void;
    }) | null;

    try {
      const activeFs = doc.fullscreenElement || doc.webkitFullscreenElement;
      if (!activeFs) {
        if (container?.requestFullscreen) {
          await container.requestFullscreen();
        } else if (container?.webkitRequestFullscreen) {
          await container.webkitRequestFullscreen();
        } else if (videoEl?.webkitEnterFullscreen) {
          videoEl.webkitEnterFullscreen();
        } else {
          showToast('इस ब्राउज़र में फुल स्क्रीन उपलब्ध नहीं है।');
        }
      } else if (doc.exitFullscreen) {
        await doc.exitFullscreen();
      } else if (doc.webkitExitFullscreen) {
        await doc.webkitExitFullscreen();
      }
    } catch {
      if (videoEl?.webkitEnterFullscreen) {
        try {
          videoEl.webkitEnterFullscreen();
          return;
        } catch {
          // Ignore iOS fallback error
        }
      }
      showToast('फुल स्क्रीन उपलब्ध नहीं है।');
    }
  }, [getActiveVideoEl, showToast]);

  // PC Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        if (e.key === 'Escape' && showComments) setShowComments(false);
        return;
      }
      if (showComments) {
        if (e.key === 'Escape') setShowComments(false);
        return;
      }
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'j' || e.key === 'J') seekBySeconds(-5);
      else if (e.key === 'l' || e.key === 'L') seekBySeconds(5);
      else if (e.key === 'f' || e.key === 'F') void toggleFullscreen();
      else if (e.key === 'm' || e.key === 'M') {
        setIsMuted((prev) => {
          const next = !prev;
          onUpdatePref('mutedByDefault', next);
          return next;
        });
      } else if (e.key === ' ') {
        e.preventDefault();
        setIsPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goNext, goPrev, onClose, onUpdatePref, seekBySeconds, showComments, toggleFullscreen]);

  if (!currentVideo) return null;

  const likedState = likedMap[currentVideo.id] || {
    liked: Boolean(currentVideo.likedByMe),
    count: currentVideo.likesCount,
  };
  const commentsCount = commentCountMap[currentVideo.id] ?? currentVideo.commentsCount;
  const sharesCount = shareCountMap[currentVideo.id] ?? currentVideo.sharesCount;
  const isSaved = savedIds.has(currentVideo.id);
  const qualityBadgeLabel = pickQualityHintLabel(prefs.videoQuality, networkTier);

  const handleToggleLike = async (forceLike = false) => {
    if (!currentProfile) {
      onRequireAuth?.();
      return;
    }
    if (forceLike && likedState.liked) {
      setHeartBurst(true);
      window.setTimeout(() => setHeartBurst(false), 740);
      return;
    }
    if (forceLike) {
      setHeartBurst(true);
      window.setTimeout(() => setHeartBurst(false), 740);
    }
    try {
      const res = await apiFetch<{ liked: boolean; likesCount: number }>(
        `/api/posts/${currentVideo.id}/like`,
        { method: 'POST' }
      );
      setLikedMap((prev) => ({
        ...prev,
        [currentVideo.id]: { liked: res.liked, count: res.likesCount },
      }));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'लाइक करने में समस्या आई।');
    }
  };

  const handleExplicitPlay = useCallback(() => {
    setUserInitiatedPlay(true);
    setIsPaused(false);
    setShowPlayPulse('play');
    window.setTimeout(() => setShowPlayPulse(null), 420);
  }, []);

  const handleVideoSurfaceClick = () => {
    const now = Date.now();
    if (isDoubleTapEvent(lastTapRef.current, now)) {
      lastTapRef.current = 0;
      void handleToggleLike(true);
      return;
    }
    lastTapRef.current = now;
    setIsPaused((prev) => {
      const next = !prev;
      if (!next) setUserInitiatedPlay(true);
      setShowPlayPulse(next ? 'pause' : 'play');
      window.setTimeout(() => setShowPlayPulse(null), 480);
      return next;
    });
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const pct = Number(e.target.value);
    const el = getActiveVideoEl();
    if (!el || !duration) return;
    el.currentTime = (pct / 100) * duration;
    setProgress(pct);
  };

  const handleCycleQuality = () => {
    const idx = QUALITY_CYCLE.indexOf(prefs.videoQuality);
    const next = QUALITY_CYCLE[(idx + 1) % QUALITY_CYCLE.length];
    onUpdatePref('videoQuality', next);
    showToast(`क्वालिटी: ${pickQualityHintLabel(next, networkTier)}`);
  };

  const handleOpenComments = async () => {
    setShowComments(true);
    if (!currentProfile) return;
    setLoadingComments(true);
    try {
      const res = await apiFetch<{ comments: PostComment[] }>(
        `/api/posts/${currentVideo.id}/comments`
      );
      setComments(res.comments);
    } catch {
      // Ignore load error
    } finally {
      setLoadingComments(false);
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentProfile) {
      onRequireAuth?.();
      return;
    }
    const clean = commentText.trim();
    if (!clean) return;
    try {
      const res = await apiFetch<{ comment: PostComment; commentsCount: number }>(
        `/api/posts/${currentVideo.id}/comments`,
        {
          method: 'POST',
          body: JSON.stringify({ text: clean.slice(0, FIELD_LIMITS.commentMax) }),
        }
      );
      setCommentText('');
      setComments((prev) => [res.comment, ...prev]);
      setCommentCountMap((prev) => ({ ...prev, [currentVideo.id]: res.commentsCount }));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'कमेंट भेजने में त्रुटि।');
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    try {
      const res = await apiFetch<{ commentsCount: number }>(
        `/api/posts/${currentVideo.id}/comments/${commentId}`,
        { method: 'DELETE' }
      );
      setComments((prev) => prev.filter((c) => c.id !== commentId));
      setCommentCountMap((prev) => ({ ...prev, [currentVideo.id]: res.commentsCount }));
    } catch {
      // Ignore
    }
  };

  const handleShare = () => {
    setShowShareSheet(true);
    if (currentProfile) {
      void apiFetch<{ sharesCount: number }>(`/api/posts/${currentVideo.id}/share`, {
        method: 'POST',
      })
        .then((res) =>
          setShareCountMap((prev) => ({ ...prev, [currentVideo.id]: res.sharesCount }))
        )
        .catch(() => {});
    }
  };

  const handleDownload = async () => {
    if (!currentVideo.mediaUrl) return;
    setDownloadRetryReady(false);
    try {
      const rawExt = inferSafeExtension(currentVideo.mediaUrl);
      const safeExt = rawExt && rawExt !== '.bin' ? rawExt : '.mp4';
      const filename = buildSafeDownloadFilename(currentVideo.id, safeExt);
      const mode = await downloadProtectedFile(currentVideo.mediaUrl, filename);
      showToast(
        mode === 'blob'
          ? 'वीडियो सफलतापूर्वक डाउनलोड शुरू!'
          : 'वीडियो डाउनलोड के लिए खोला गया!'
      );
    } catch (err) {
      setDownloadRetryReady(true);
      showToast(err instanceof Error ? err.message : 'डाउनलोड में समस्या आई। पुनः प्रयास करें।');
    }
  };

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-[70] bg-black text-white flex flex-col select-none"
      role="dialog"
      aria-modal="true"
      aria-label="Reels वीडियो व्यूअर"
      data-testid="reels-viewer-modal"
    >
      {/* Top Overlay Control Bar */}
      <div className="absolute top-0 inset-x-0 z-30 px-3 sm:px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-6 bg-gradient-to-b from-black/85 via-black/50 to-transparent flex items-center justify-between gap-2 pointer-events-none">
        <div className="flex items-center gap-2 pointer-events-auto min-w-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="वापस जाएं"
            data-testid="reels-back-btn"
            className="hs-btn min-h-[40px] px-3 rounded-full bg-black/70 hover:bg-black/90 backdrop-blur-md flex items-center gap-1.5 border border-white/30 shadow-lg text-white text-xs font-bold shrink-0"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>वापस</span>
          </button>
          {onGoHome && (
            <button
              type="button"
              onClick={onGoHome}
              aria-label="होम पेज पर जाएं"
              data-testid="reels-home-btn"
              className="hs-btn min-h-[40px] px-2.5 rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-md flex items-center gap-1 border border-white/25 shadow-lg text-white text-xs font-semibold shrink-0"
            >
              <Home className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">होम</span>
            </button>
          )}
          <div className="min-w-0 pl-0.5 hidden xs:block">
            <p className="text-xs sm:text-sm font-bold leading-tight truncate">Reels</p>
            <p className="text-[11px] text-white/80 tabular-nums truncate">
              {activeIndex + 1} / {videos.length}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 pointer-events-auto">
          <button
            type="button"
            onClick={handleCycleQuality}
            aria-label="वीडियो क्वालिटी बदलें"
            data-testid="reels-quality-btn"
            className="hs-btn hidden sm:inline-flex min-h-[38px] px-2.5 rounded-full bg-black/50 hover:bg-black/75 backdrop-blur-md items-center gap-1 border border-white/20 text-[11px] font-semibold"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>{qualityBadgeLabel}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const next = nextPlaybackSpeed(playbackSpeed);
              setPlaybackSpeed(next);
              showToast(`स्पीड: ${next}x`);
            }}
            aria-label={`प्लेबैक स्पीड बदलें (${playbackSpeed}x)`}
            data-testid="reels-speed-btn"
            className="hs-btn min-h-[40px] min-w-[44px] px-2.5 rounded-full bg-black/50 hover:bg-black/75 backdrop-blur-md flex items-center justify-center border border-white/20 text-[11px] font-bold tabular-nums"
          >
            {playbackSpeed}x
          </button>

          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            aria-label={isFullscreen ? 'फुल स्क्रीन बंद करें' : 'फुल स्क्रीन खोलें'}
            data-testid="reels-fullscreen-btn"
            className="hs-btn flex min-h-[40px] min-w-[40px] rounded-full bg-black/50 hover:bg-black/75 backdrop-blur-md items-center justify-center border border-white/20"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => {
              const next = !isMuted;
              setIsMuted(next);
              onUpdatePref('mutedByDefault', next);
            }}
            aria-label={isMuted ? 'आवाज़ चालू करें' : 'म्यूट करें'}
            className="hs-btn min-h-[40px] min-w-[40px] rounded-full bg-black/45 hover:bg-black/65 backdrop-blur-md flex items-center justify-center border border-white/15"
          >
            {isMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
          </button>

          <MediaActionsMenu
            post={currentVideo}
            currentProfile={currentProfile}
            isAdmin={isAdmin}
            isSaved={isSaved}
            onToggleSave={() => {
              onToggleSave(currentVideo.id);
              showToast(isSaved ? 'सेव से हटाया गया।' : 'वीडियो सेव किया गया!');
            }}
            onShare={handleShare}
            onPostUpdated={onPostUpdated}
            onPostDeleted={(id) => onPostDeleted?.(id)}
            onRequireAuth={onRequireAuth}
            canDownload={canDownload}
            isVideo={true}
            videoQuality={prefs.videoQuality}
            onChangeVideoQuality={(q: VideoQualitySetting) => onUpdatePref('videoQuality', q)}
            captionsEnabled={prefs.captionsEnabled}
            onToggleCaptions={() => onUpdatePref('captionsEnabled', !prefs.captionsEnabled)}
            variant="darkOverlay"
            onFeedback={showToast}
          />
        </div>
      </div>

      {/* Offline Status Notice inside Reels */}
      {isOffline && (
        <div className="absolute top-[max(4rem,env(safe-area-inset-top))] inset-x-0 z-30 flex justify-center px-4 pointer-events-none">
          <div className="px-3.5 py-1.5 rounded-full bg-amber-600/95 text-white text-[11px] font-semibold flex items-center gap-1.5 shadow-lg">
            <WifiOff className="w-3.5 h-3.5" />
            <span>ऑफ़लाइन मोड — इंटरनेट जुड़ते ही वीडियो फिर से चलेगा</span>
          </div>
        </div>
      )}

      {/* Windowed Native Vertical Scroll-Snap Reels Feed */}
      <div
        ref={scrollerRef}
        data-testid="reels-scroll-feed"
        className="flex-1 min-h-0 w-full h-full overflow-y-scroll snap-y snap-mandatory no-scrollbar overscroll-y-contain touch-pan-y"
      >
        {videos.map((vid, idx) => {
          const isActive = idx === activeIndex;
          const role: ReelSlotRole = isActive
            ? 'active'
            : idx === activeIndex + 1
              ? 'next'
              : idx === activeIndex - 1
                ? 'prev'
                : 'far';
          const shouldMountVideo = mountedWindow.has(idx);

          return (
            <div
              key={vid.id}
              data-reel-index={idx}
              ref={(el) => {
                slideRefs.current[idx] = el;
              }}
              className="w-full h-full snap-start snap-always relative shrink-0"
            >
              <ReelSlideItem
                video={vid}
                role={role}
                shouldMountVideo={shouldMountVideo}
                isActive={isActive}
                isPaused={isPaused}
                isMuted={isMuted}
                isOffline={isOffline}
                playbackSpeed={playbackSpeed}
                videoQuality={prefs.videoQuality}
                autoPlayReels={prefs.autoPlayReels}
                userInitiatedPlay={userInitiatedPlay}
                networkTier={networkTier}
                captionsEnabled={prefs.captionsEnabled}
                showPrivacyWatermark={prefs.showPrivacyWatermark}
                onSurfaceClick={handleVideoSurfaceClick}
                onExplicitPlay={handleExplicitPlay}
                onProgressUpdate={(cur, dur) => {
                  setCurrentTime(cur);
                  setDuration(dur);
                  setProgress(dur > 0 ? (cur / dur) * 100 : 0);
                }}
                onReadyChange={() => {}}
                onBufferingChange={() => {}}
                onMuteFallback={() => setIsMuted(true)}
                onPauseChange={(paused) => {
                  if (isActive) setIsPaused(paused);
                }}
                onRegisterVideoEl={registerVideoEl}
                onOpenProfile={() => {
                  onClose();
                  onOpenUserProfile(vid.authorId);
                }}
              />
            </div>
          );
        })}
      </div>

      {/* Double-tap heart burst */}
      {heartBurst && (
        <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none">
          <Heart className="w-28 h-28 text-red-500 fill-red-500 hs-heart-burst drop-shadow-2xl" />
        </div>
      )}

      {/* Tap pause/play pulse */}
      {showPlayPulse && (
        <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none">
          <div className="w-16 h-16 rounded-full bg-black/55 backdrop-blur-md flex items-center justify-center border border-white/20">
            {showPlayPulse === 'pause' ? (
              <Pause className="w-7 h-7 text-white" />
            ) : (
              <Play className="w-7 h-7 text-white ml-1" />
            )}
          </div>
        </div>
      )}

      {/* Toast Feedback */}
      {statusToast && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute top-20 left-1/2 -translate-x-1/2 z-30 px-4 py-2 rounded-full bg-black/80 backdrop-blur-md text-xs font-semibold text-white border border-white/15 shadow-xl flex items-center gap-2.5 max-w-[90vw]"
        >
          <span className="truncate">{statusToast}</span>
          {downloadRetryReady && (
            <button
              type="button"
              onClick={handleDownload}
              className="px-2.5 py-0.5 rounded-full bg-[#D95D24] text-white text-[11px] font-bold shrink-0"
            >
              फिर प्रयास
            </button>
          )}
        </div>
      )}

      {/* Desktop Prev-Next quick buttons */}
      {videos.length > 1 && (
        <div className="hidden sm:flex flex-col gap-2 absolute left-4 top-1/2 -translate-y-1/2 z-20">
          <button
            type="button"
            disabled={activeIndex === 0}
            onClick={(e) => {
              e.stopPropagation();
              goPrev();
            }}
            aria-label="पिछला वीडियो"
            className="hs-btn min-h-[42px] min-w-[42px] rounded-full bg-black/45 hover:bg-black/70 backdrop-blur-md border border-white/15 flex items-center justify-center disabled:opacity-35"
          >
            <ChevronUp className="w-5 h-5" />
          </button>
          <button
            type="button"
            disabled={activeIndex >= videos.length - 1}
            onClick={(e) => {
              e.stopPropagation();
              goNext();
            }}
            aria-label="अगला वीडियो"
            className="hs-btn min-h-[42px] min-w-[42px] rounded-full bg-black/45 hover:bg-black/70 backdrop-blur-md border border-white/15 flex items-center justify-center disabled:opacity-35"
          >
            <ChevronDown className="w-5 h-5" />
          </button>
        </div>
      )}

      {/* Right-Side Action Rail */}
      <div
        className="absolute right-3 bottom-20 z-20 flex flex-col items-center gap-3.5"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => void handleToggleLike(false)}
          aria-label="लाइक करें"
          className="hs-btn flex flex-col items-center gap-1"
        >
          <span
            className={`w-12 h-12 rounded-full backdrop-blur-md flex items-center justify-center border border-white/15 shadow-lg ${
              likedState.liked ? 'bg-red-600 text-white hs-like-pop' : 'bg-black/45 text-white'
            }`}
          >
            <Heart className={`w-6 h-6 ${likedState.liked ? 'fill-current' : ''}`} />
          </span>
          <span className="text-[11px] font-bold tabular-nums drop-shadow">{likedState.count}</span>
        </button>

        <button
          type="button"
          onClick={handleOpenComments}
          aria-label="कमेंट देखें"
          className="hs-btn flex flex-col items-center gap-1"
        >
          <span className="w-12 h-12 rounded-full bg-black/45 backdrop-blur-md flex items-center justify-center border border-white/15 shadow-lg">
            <MessageCircle className="w-6 h-6" />
          </span>
          <span className="text-[11px] font-bold tabular-nums drop-shadow">{commentsCount}</span>
        </button>

        <button
          type="button"
          onClick={handleShare}
          aria-label="शेयर करें"
          className="hs-btn flex flex-col items-center gap-1"
        >
          <span className="w-12 h-12 rounded-full bg-black/45 backdrop-blur-md flex items-center justify-center border border-white/15 shadow-lg">
            <Share2 className="w-5 h-5" />
          </span>
          <span className="text-[11px] font-bold tabular-nums drop-shadow">{sharesCount}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            onToggleSave(currentVideo.id);
            showToast(isSaved ? 'सेव से हटाया गया।' : 'वीडियो सेव किया गया!');
          }}
          aria-label={isSaved ? 'सेव से हटाएं' : 'सेव करें'}
          className="hs-btn flex flex-col items-center gap-1"
        >
          <span
            className={`w-12 h-12 rounded-full backdrop-blur-md flex items-center justify-center border border-white/15 shadow-lg ${
              isSaved ? 'bg-[#D95D24] text-white' : 'bg-black/45 text-white'
            }`}
          >
            <Bookmark className={`w-5 h-5 ${isSaved ? 'fill-current' : ''}`} />
          </span>
          <span className="text-[10px] font-semibold drop-shadow">
            {isSaved ? 'सेव्ड' : 'सेव'}
          </span>
        </button>

        {canDownload && currentVideo.mediaUrl && (
          <button
            type="button"
            onClick={handleDownload}
            aria-label="डाउनलोड करें"
            className="hs-btn flex flex-col items-center gap-1"
          >
            <span className="w-11 h-11 rounded-full bg-black/45 backdrop-blur-md flex items-center justify-center border border-white/15 shadow-lg">
              <Download className="w-5 h-5" />
            </span>
          </button>
        )}
      </div>

      {/* Bottom Seekable Progress & Quick Controls Bar */}
      <div
        className="absolute bottom-0 inset-x-0 z-20 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 bg-gradient-to-t from-black/90 to-transparent"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="max-w-[460px] mx-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (isPaused) handleExplicitPlay();
              else setIsPaused(true);
            }}
            aria-label={isPaused ? 'प्ले करें' : 'पॉज़ करें'}
            className="text-white shrink-0 p-1"
          >
            {isPaused ? <Play className="w-4 h-4 fill-current" /> : <Pause className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => seekBySeconds(-5)}
            aria-label="5 सेकंड पीछे करें"
            className="text-[10px] font-bold text-white/85 hover:text-white px-1.5 py-0.5 rounded bg-white/10 shrink-0 tabular-nums"
          >
            -5s
          </button>
          <input
            type="range"
            min={0}
            max={100}
            step={0.1}
            value={progress}
            onChange={handleSeek}
            aria-label="वीडियो प्रोग्रेस बार"
            className="flex-1 h-1.5 accent-[#D95D24] cursor-pointer rounded-full"
          />
          <button
            type="button"
            onClick={() => seekBySeconds(5)}
            aria-label="5 सेकंड आगे करें"
            className="text-[10px] font-bold text-white/85 hover:text-white px-1.5 py-0.5 rounded bg-white/10 shrink-0 tabular-nums"
          >
            +5s
          </button>
          <span className="text-[11px] font-medium tabular-nums text-white/80 shrink-0 min-w-[70px] text-right">
            {formatPlaybackTime(currentTime)} / {formatPlaybackTime(duration)}
          </span>
        </div>
      </div>

      {/* Slide-up Comments Drawer */}
      {showComments && (
        <div
          className="fixed inset-0 z-[80] bg-black/50 flex items-end sm:items-center justify-center"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowComments(false);
          }}
        >
          <div className="hs-modal-pop bg-white dark:bg-[#171A21] text-slate-900 dark:text-white rounded-t-3xl sm:rounded-3xl w-full max-w-md max-h-[72vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold tabular-nums">कमेंट्स ({commentsCount})</h3>
              <button
                type="button"
                onClick={() => setShowComments(false)}
                className="hs-btn min-h-[36px] min-w-[36px] rounded-xl flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
              {loadingComments ? (
                <div className="space-y-2.5">
                  <div className="h-12 rounded-xl hs-skeleton" />
                  <div className="h-12 rounded-xl hs-skeleton" />
                </div>
              ) : comments.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-6">
                  अभी कोई कमेंट नहीं है। पहला कमेंट करें!
                </p>
              ) : (
                comments.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-start justify-between gap-2 text-xs bg-slate-50 dark:bg-[#11141B] rounded-xl p-3"
                  >
                    <div className="min-w-0">
                      <span className="font-bold mr-1.5">{c.authorName}</span>
                      <span className="text-slate-700 dark:text-slate-300 break-words">{c.text}</span>
                    </div>
                    {currentProfile && (c.authorId === currentProfile.uid || isAdmin) && (
                      <button
                        type="button"
                        onClick={() => handleDeleteComment(c.id)}
                        aria-label="कमेंट हटाएं"
                        className="text-slate-400 hover:text-red-500 shrink-0 p-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
            <div className="p-3 border-t border-slate-200 dark:border-slate-800">
              {currentProfile ? (
                <form onSubmit={handleAddComment} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    maxLength={FIELD_LIMITS.commentMax}
                    placeholder="कमेंट लिखें..."
                    className="flex-1 min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm"
                  />
                  <button
                    type="submit"
                    aria-label="कमेंट भेजें"
                    className="hs-btn min-h-[42px] min-w-[42px] rounded-xl bg-[#D95D24] text-white flex items-center justify-center shadow-sm"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => onRequireAuth?.()}
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#D95D24]"
                >
                  कमेंट लिखने के लिए लॉगिन करें
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {showShareSheet && (
        <ShareSheetModal
          title="वीडियो शेयर करें"
          shareText={`${currentVideo.authorName} का वीडियो — हमर सुरता:\n${currentVideo.caption}`.trim()}
          shareUrl={buildPostShareLink(currentVideo.id)}
          onClose={() => setShowShareSheet(false)}
          onFeedback={showToast}
        />
      )}
    </div>
  );
};
