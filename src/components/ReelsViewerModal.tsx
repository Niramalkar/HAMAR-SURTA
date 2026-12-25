import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  ChevronDown,
  ChevronUp,
  Download,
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
  Trash2,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { FIELD_LIMITS, type PostComment, type PostItem, type UserPublic } from '../types';
import { apiFetch, downloadProtectedFile, formatHindiDateTime } from '../services/api';
import { useResolvedMediaUrl } from '../hooks/useResolvedMediaUrl';
import { inferSafeExtension } from '../utils/cloudMedia';
import {
  type MediaPreferences,
  type PlaybackSpeed,
  type VideoQualitySetting,
  buildPostShareLink,
  buildSafeDownloadFilename,
  formatPlaybackTime,
  getVideoPreloadForQuality,
  isDoubleTapEvent,
  nextCircularIndex,
  nextPlaybackSpeed,
  prevCircularIndex,
  resolveSwipeDirection,
} from '../utils/mediaHub';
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
  const [activeIndex, setActiveIndex] = useState(
    Math.min(Math.max(0, initialIndex), Math.max(0, videos.length - 1))
  );
  const [isPaused, setIsPaused] = useState(false);
  const [isMuted, setIsMuted] = useState(prefs.mutedByDefault);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [buffering, setBuffering] = useState(true);
  const [videoError, setVideoError] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const [playbackSpeed, setPlaybackSpeed] = useState<PlaybackSpeed>(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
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
  const videoRef = useRef<HTMLVideoElement>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const lastTapRef = useRef(0);
  const wheelLockRef = useRef(0);

  const currentVideo = videos[activeIndex];
  const nextVideo = videos.length > 1 ? videos[nextCircularIndex(activeIndex, videos.length)] : null;
  const resolvedVideoUrl = useResolvedMediaUrl(currentVideo?.mediaUrl);
  const resolvedNextUrl = useResolvedMediaUrl(nextVideo?.mediaUrl);
  const resolvedPosterUrl = useResolvedMediaUrl(currentVideo?.coverUrl);

  const showToast = useCallback((msg: string) => {
    setStatusToast(msg);
    setTimeout(() => setStatusToast((prev) => (prev === msg ? '' : prev)), 2400);
  }, []);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const pushedHistoryRef = useRef(false);
  const closedByPopstateRef = useRef(false);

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
          // Ignore history errors
        }
      }
    };
  }, []);

  useEffect(() => {
    if (videos.length === 0) {
      onClose();
      return;
    }
    if (activeIndex >= videos.length) {
      setActiveIndex(videos.length - 1);
    }
  }, [videos.length, activeIndex, onClose]);

  useEffect(() => {
    setIsPaused(false);
    setProgress(0);
    setCurrentTime(0);
    setDuration(0);
    setBuffering(true);
    setVideoError(false);
    setDownloadRetryReady(false);
    setShowComments(false);
    setComments([]);
  }, [currentVideo?.id]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.hidden) {
        videoRef.current?.pause();
        setIsPaused(true);
      }
    };
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
    };
  }, []);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !resolvedVideoUrl) return;
    el.muted = isMuted;
    el.playbackRate = playbackSpeed;
    if (isPaused || !prefs.autoPlayReels || videoError) {
      el.pause();
    } else {
      el.play().catch(() => {
        // Fallback to muted autoplay if browser blocks audio autoplay
        if (!el.muted) {
          el.muted = true;
          setIsMuted(true);
          el.play().catch(() => setIsPaused(true));
        }
      });
    }
  }, [resolvedVideoUrl, isPaused, isMuted, playbackSpeed, prefs.autoPlayReels, videoError, retryKey]);

  const seekBySeconds = useCallback((deltaSec: number) => {
    const el = videoRef.current;
    if (!el || !Number.isFinite(el.duration) || el.duration <= 0) return;
    const nextTime = Math.min(el.duration, Math.max(0, el.currentTime + deltaSec));
    el.currentTime = nextTime;
    setCurrentTime(nextTime);
    setProgress((nextTime / el.duration) * 100);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const container = containerRef.current as (HTMLDivElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    }) | null;
    const videoEl = videoRef.current as (HTMLVideoElement & {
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
          // iOS Safari native video fullscreen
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
          // Fallback message below
        }
      }
      showToast('फुल स्क्रीन उपलब्ध नहीं है।');
    }
  }, [showToast]);

  const goNext = useCallback(() => {
    if (videos.length <= 1) return;
    setActiveIndex((idx) => nextCircularIndex(idx, videos.length));
  }, [videos.length]);

  const goPrev = useCallback(() => {
    if (videos.length <= 1) return;
    setActiveIndex((idx) => prevCircularIndex(idx, videos.length));
  }, [videos.length]);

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
      else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') goNext();
      else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') goPrev();
      else if (e.key === 'j' || e.key === 'J') seekBySeconds(-5);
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

  const handleToggleLike = async (forceLike = false) => {
    if (!currentProfile) {
      onRequireAuth?.();
      return;
    }
    if (forceLike && likedState.liked) {
      setHeartBurst(true);
      setTimeout(() => setHeartBurst(false), 740);
      return;
    }
    if (forceLike) {
      setHeartBurst(true);
      setTimeout(() => setHeartBurst(false), 740);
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
      setShowPlayPulse(next ? 'pause' : 'play');
      setTimeout(() => setShowPlayPulse(null), 500);
      return next;
    });
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1 || showComments) return;
    touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (!touchStartRef.current || showComments) return;
    const end = e.changedTouches[0];
    const dir = resolveSwipeDirection(
      end.clientX - touchStartRef.current.x,
      end.clientY - touchStartRef.current.y,
      58
    );
    touchStartRef.current = null;
    if (dir === 'up') goNext();
    else if (dir === 'down') goPrev();
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (showComments) return;
    const now = Date.now();
    if (now - wheelLockRef.current < 420) return;
    if (Math.abs(e.deltaY) > 36) {
      wheelLockRef.current = now;
      if (e.deltaY > 0) goNext();
      else goPrev();
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const pct = Number(e.target.value);
    const el = videoRef.current;
    if (!el || !duration) return;
    el.currentTime = (pct / 100) * duration;
    setProgress(pct);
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
        .catch(() => {
          // Ignore share counter error
        });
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
      onWheel={handleWheel}
    >
      {/* Top Minimal Overlay Bar */}
      <div className="absolute top-0 inset-x-0 z-30 px-3 sm:px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-6 bg-gradient-to-b from-black/85 via-black/55 to-transparent flex items-center justify-between gap-2 pointer-events-none">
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
          <div className="min-w-0 pl-0.5">
            <p className="text-xs sm:text-sm font-bold leading-tight truncate">Reels वीडियो</p>
            <p className="text-[11px] text-white/80 tabular-nums truncate">
              {activeIndex + 1} / {videos.length} · ऊपर/नीचे स्वाइप करें
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 pointer-events-auto">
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
            onPostDeleted={(id) => {
              onPostDeleted?.(id);
            }}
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

      {/* Main Full-Screen / Desktop 9:16 Video Stage */}
      <div
        className="relative flex-1 flex items-center justify-center overflow-hidden bg-black touch-pan-x"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onClick={handleVideoSurfaceClick}
      >
        {/* Subtle ambient backdrop on desktop */}
        {resolvedPosterUrl && (
          <div
            aria-hidden="true"
            className="hidden sm:block absolute inset-0 bg-cover bg-center opacity-25 blur-3xl scale-110 pointer-events-none"
            style={{ backgroundImage: `url(${resolvedPosterUrl})` }}
          />
        )}

        <div className="relative w-full h-full sm:w-auto sm:h-[94dvh] sm:aspect-[9/16] sm:max-w-[460px] flex items-center justify-center bg-black sm:rounded-3xl sm:overflow-hidden sm:border sm:border-white/10 sm:shadow-2xl">
          {(!resolvedVideoUrl || buffering) && !videoError && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-black/45 pointer-events-none gap-3">
              <div className="w-12 h-12 rounded-full border-4 border-white/20 border-t-[#D95D24] animate-spin" />
              <span className="text-xs text-white/85 font-medium">वीडियो लोड हो रहा है...</span>
            </div>
          )}

          {videoError && (
            <div
              className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/85 p-6 text-center gap-3"
              onClick={(e) => e.stopPropagation()}
            >
              <VideoOff className="w-10 h-10 text-amber-400" />
              <p className="text-sm font-semibold text-white">वीडियो चलने में समस्या आई</p>
              <p className="text-xs text-white/70 max-w-[260px]">
                अपना इंटरनेट कनेक्शन जांचें और दोबारा कोशिश करें।
              </p>
              <button
                type="button"
                onClick={() => {
                  setVideoError(false);
                  setBuffering(true);
                  setRetryKey((k) => k + 1);
                }}
                className="hs-btn min-h-[42px] px-5 py-2 rounded-full bg-[#D95D24] hover:bg-[#c2501c] text-white text-xs font-bold inline-flex items-center gap-2 shadow-lg"
              >
                <RefreshCw className="w-4 h-4" />
                पुनः प्रयास करें
              </button>
            </div>
          )}

          {resolvedVideoUrl && (
            <video
              key={`${currentVideo.id}-${retryKey}`}
              ref={videoRef}
              src={resolvedVideoUrl}
              poster={resolvedPosterUrl || undefined}
              playsInline
              loop
              muted={isMuted}
              preload={getVideoPreloadForQuality(prefs.videoQuality)}
              onCanPlay={() => {
                setBuffering(false);
                setVideoError(false);
              }}
              onWaiting={() => setBuffering(true)}
              onPlaying={() => {
                setBuffering(false);
                setVideoError(false);
              }}
              onError={() => {
                setBuffering(false);
                setVideoError(true);
              }}
              onLoadedMetadata={(e) => {
                e.currentTarget.playbackRate = playbackSpeed;
                setDuration(e.currentTarget.duration || 0);
              }}
              onTimeUpdate={(e) => {
                const cur = e.currentTarget.currentTime || 0;
                const dur = e.currentTarget.duration || 0;
                setCurrentTime(cur);
                setProgress(dur > 0 ? (cur / dur) * 100 : 0);
              }}
              className="w-full h-full object-contain"
            />
          )}

          {/* Light metadata preload for next Reel to make vertical swipe smoother */}
          {resolvedNextUrl && nextVideo && nextVideo.id !== currentVideo.id && (
            <video
              key={`preload-${nextVideo.id}`}
              src={resolvedNextUrl}
              preload="metadata"
              muted
              playsInline
              aria-hidden="true"
              className="hidden"
            />
          )}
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

        {/* Optional subtle privacy watermark */}
        {prefs.showPrivacyWatermark && (
          <div className="absolute top-20 left-4 z-10 pointer-events-none text-[11px] font-semibold text-white/35">
            हमर सुरता · @{currentVideo.authorUsername}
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

        {/* Right Desktop/Mobile Prev-Next quick buttons */}
        {videos.length > 1 && (
          <div className="hidden sm:flex flex-col gap-2 absolute left-4 top-1/2 -translate-y-1/2 z-20">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                goPrev();
              }}
              aria-label="पिछला वीडियो"
              className="hs-btn min-h-[42px] min-w-[42px] rounded-full bg-black/45 hover:bg-black/70 backdrop-blur-md border border-white/15 flex items-center justify-center"
            >
              <ChevronUp className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                goNext();
              }}
              aria-label="अगला वीडियो"
              className="hs-btn min-h-[42px] min-w-[42px] rounded-full bg-black/45 hover:bg-black/70 backdrop-blur-md border border-white/15 flex items-center justify-center"
            >
              <ChevronDown className="w-5 h-5" />
            </button>
          </div>
        )}

        {/* Right-Side Instagram Reels Action Rail */}
        <div
          className="absolute right-3 bottom-24 z-20 flex flex-col items-center gap-3.5"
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

        {/* Bottom Caption & Progress Bar */}
        <div
          className="absolute bottom-0 inset-x-0 z-20 px-4 pb-4 pt-12 bg-gradient-to-t from-black/85 via-black/40 to-transparent space-y-2.5"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="pr-16 space-y-1.5">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenUserProfile(currentVideo.authorId);
              }}
              className="flex items-center gap-2.5 text-left"
            >
              <div className="w-9 h-9 rounded-full overflow-hidden bg-[#D95D24] border border-white/40 shrink-0 flex items-center justify-center text-xs font-bold">
                {currentVideo.authorAvatar ? (
                  <ResolvedImg
                    src={currentVideo.authorAvatar}
                    alt={currentVideo.authorName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  currentVideo.authorName.slice(0, 1)
                )}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold leading-tight truncate drop-shadow">
                  {currentVideo.authorName}
                </p>
                <p className="text-[11px] text-white/75 truncate">
                  {formatHindiDateTime(currentVideo.createdAtMs)}
                  {currentVideo.chhattisgarhCategory
                    ? ` · ${currentVideo.chhattisgarhCategory}`
                    : ''}
                </p>
              </div>
            </button>

            {prefs.captionsEnabled && currentVideo.caption && (
              <p className="text-xs sm:text-sm text-white/95 line-clamp-2 leading-relaxed drop-shadow">
                {currentVideo.caption}
              </p>
            )}
          </div>

          {/* Seekable Progress Bar */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsPaused((p) => !p)}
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
