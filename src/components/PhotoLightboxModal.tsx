import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Download,
  Heart,
  Home,
  MessageCircle,
  Send,
  Share2,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { FIELD_LIMITS, type PostComment, type PostItem, type UserPublic } from '../types';
import { apiFetch, downloadProtectedFile, formatHindiDateTime } from '../services/api';
import { useResolvedMediaUrl } from '../hooks/useResolvedMediaUrl';
import { inferSafeExtension } from '../utils/cloudMedia';
import {
  type MediaPreferences,
  buildPostShareLink,
  clampZoomScale,
  computePinchDistance,
  isDoubleTapEvent,
  nextCircularIndex,
  prevCircularIndex,
  resolveSwipeDirection,
} from '../utils/mediaHub';
import { MediaActionsMenu } from './MediaActionsMenu';
import { ShareSheetModal } from './ShareSheetModal';

interface PhotoLightboxModalProps {
  photos: PostItem[];
  initialIndex: number;
  currentProfile: UserPublic | null;
  isAdmin: boolean;
  savedIds: ReadonlySet<string>;
  prefs: MediaPreferences;
  canDownload?: boolean;
  onToggleSave: (postId: string) => void;
  onOpenQr?: (post: PostItem) => void;
  onPostUpdated?: (updated: PostItem) => void;
  onPostDeleted?: (postId: string) => void;
  onOpenUserProfile: (uid: string) => void;
  onRequireAuth?: () => void;
  onGoHome?: () => void;
  onClose: () => void;
}

export const PhotoLightboxModal: React.FC<PhotoLightboxModalProps> = ({
  photos,
  initialIndex,
  currentProfile,
  isAdmin,
  savedIds,
  prefs,
  canDownload = true,
  onToggleSave,
  onOpenQr,
  onPostUpdated,
  onPostDeleted,
  onOpenUserProfile,
  onRequireAuth,
  onGoHome,
  onClose,
}) => {
  const [activeIndex, setActiveIndex] = useState(
    Math.min(Math.max(0, initialIndex), Math.max(0, photos.length - 1))
  );
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [imgLoaded, setImgLoaded] = useState(false);
  const [statusToast, setStatusToast] = useState('');
  const [heartBurst, setHeartBurst] = useState(false);

  const [likedMap, setLikedMap] = useState<Record<string, { liked: boolean; count: number }>>({});
  const [commentCountMap, setCommentCountMap] = useState<Record<string, number>>({});
  const [shareCountMap, setShareCountMap] = useState<Record<string, number>>({});

  const [showComments, setShowComments] = useState(false);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [showShareSheet, setShowShareSheet] = useState(false);

  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const pinchStartRef = useRef<{ dist: number; scale: number } | null>(null);
  const panStartRef = useRef<{ x: number; y: number; originX: number; originY: number } | null>(
    null
  );
  const lastTapRef = useRef(0);

  const currentPhoto = photos[activeIndex];
  const resolvedUrl = useResolvedMediaUrl(currentPhoto?.mediaUrl);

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
      window.history.pushState({ ...(window.history.state || {}), hsPhotoLightbox: true }, '');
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
          if (window.history.state && window.history.state.hsPhotoLightbox) {
            window.history.back();
          }
        } catch {
          // Ignore history errors
        }
      }
    };
  }, []);

  useEffect(() => {
    if (photos.length === 0) {
      onClose();
      return;
    }
    if (activeIndex >= photos.length) {
      setActiveIndex(photos.length - 1);
    }
  }, [photos.length, activeIndex, onClose]);

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setImgLoaded(false);
    setShowComments(false);
    setComments([]);
  }, [currentPhoto?.id]);

  const goNext = useCallback(() => {
    if (photos.length <= 1) return;
    setActiveIndex((idx) => nextCircularIndex(idx, photos.length));
  }, [photos.length]);

  const goPrev = useCallback(() => {
    if (photos.length <= 1) return;
    setActiveIndex((idx) => prevCircularIndex(idx, photos.length));
  }, [photos.length]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showComments) {
        if (e.key === 'Escape') setShowComments(false);
        return;
      }
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') goNext();
      else if (e.key === 'ArrowLeft') goPrev();
      else if (e.key === '+' || e.key === '=') setZoom((z) => clampZoomScale(z + 0.5));
      else if (e.key === '-') {
        setZoom((z) => {
          const next = clampZoomScale(z - 0.5);
          if (next === 1) setPan({ x: 0, y: 0 });
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goNext, goPrev, onClose, showComments]);

  if (!currentPhoto) return null;

  const likedState = likedMap[currentPhoto.id] || {
    liked: Boolean(currentPhoto.likedByMe),
    count: currentPhoto.likesCount,
  };
  const commentsCount = commentCountMap[currentPhoto.id] ?? currentPhoto.commentsCount;
  const sharesCount = shareCountMap[currentPhoto.id] ?? currentPhoto.sharesCount;
  const isSaved = savedIds.has(currentPhoto.id);

  const toggleDoubleTapZoom = () => {
    if (zoom > 1.05) {
      setZoom(1);
      setPan({ x: 0, y: 0 });
    } else {
      setZoom(2.5);
    }
  };

  const handleImageClick = () => {
    const now = Date.now();
    if (isDoubleTapEvent(lastTapRef.current, now)) {
      lastTapRef.current = 0;
      toggleDoubleTapZoom();
      return;
    }
    lastTapRef.current = now;
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (showComments) return;
    if (e.touches.length === 2) {
      pinchStartRef.current = {
        dist: computePinchDistance(
          { x: e.touches[0].clientX, y: e.touches[0].clientY },
          { x: e.touches[1].clientX, y: e.touches[1].clientY }
        ),
        scale: zoom,
      };
      touchStartRef.current = null;
      return;
    }
    if (e.touches.length === 1) {
      if (zoom > 1.05) {
        panStartRef.current = {
          x: e.touches[0].clientX,
          y: e.touches[0].clientY,
          originX: pan.x,
          originY: pan.y,
        };
      } else {
        touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      }
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (showComments) return;
    if (e.touches.length === 2 && pinchStartRef.current) {
      const dist = computePinchDistance(
        { x: e.touches[0].clientX, y: e.touches[0].clientY },
        { x: e.touches[1].clientX, y: e.touches[1].clientY }
      );
      if (pinchStartRef.current.dist > 0) {
        const nextScale = clampZoomScale(
          (dist / pinchStartRef.current.dist) * pinchStartRef.current.scale
        );
        setZoom(nextScale);
        if (nextScale <= 1.02) setPan({ x: 0, y: 0 });
      }
      return;
    }
    if (e.touches.length === 1 && panStartRef.current && zoom > 1.05) {
      const dx = e.touches[0].clientX - panStartRef.current.x;
      const dy = e.touches[0].clientY - panStartRef.current.y;
      setPan({
        x: Math.max(-240, Math.min(240, panStartRef.current.originX + dx)),
        y: Math.max(-240, Math.min(240, panStartRef.current.originY + dy)),
      });
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    pinchStartRef.current = null;
    panStartRef.current = null;
    if (touchStartRef.current && zoom <= 1.05) {
      const end = e.changedTouches[0];
      const dir = resolveSwipeDirection(
        end.clientX - touchStartRef.current.x,
        end.clientY - touchStartRef.current.y,
        52
      );
      touchStartRef.current = null;
      if (dir === 'left') goNext();
      else if (dir === 'right') goPrev();
    } else {
      touchStartRef.current = null;
    }
  };

  const handleToggleLike = async () => {
    if (!currentProfile) {
      onRequireAuth?.();
      return;
    }
    try {
      const res = await apiFetch<{ liked: boolean; likesCount: number }>(
        `/api/posts/${currentPhoto.id}/like`,
        { method: 'POST' }
      );
      setLikedMap((prev) => ({
        ...prev,
        [currentPhoto.id]: { liked: res.liked, count: res.likesCount },
      }));
      if (res.liked) {
        setHeartBurst(true);
        setTimeout(() => setHeartBurst(false), 680);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'लाइक करने में समस्या आई।');
    }
  };

  const handleOpenComments = async () => {
    setShowComments(true);
    if (!currentProfile) return;
    setLoadingComments(true);
    try {
      const res = await apiFetch<{ comments: PostComment[] }>(
        `/api/posts/${currentPhoto.id}/comments`
      );
      setComments(res.comments);
    } catch {
      // Ignore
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
        `/api/posts/${currentPhoto.id}/comments`,
        {
          method: 'POST',
          body: JSON.stringify({ text: clean.slice(0, FIELD_LIMITS.commentMax) }),
        }
      );
      setCommentText('');
      setComments((prev) => [res.comment, ...prev]);
      setCommentCountMap((prev) => ({ ...prev, [currentPhoto.id]: res.commentsCount }));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'कमेंट भेजने में त्रुटि।');
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    try {
      const res = await apiFetch<{ commentsCount: number }>(
        `/api/posts/${currentPhoto.id}/comments/${commentId}`,
        { method: 'DELETE' }
      );
      setComments((prev) => prev.filter((c) => c.id !== commentId));
      setCommentCountMap((prev) => ({ ...prev, [currentPhoto.id]: res.commentsCount }));
    } catch {
      // Ignore
    }
  };

  const handleShare = () => {
    setShowShareSheet(true);
    if (currentProfile) {
      void apiFetch<{ sharesCount: number }>(`/api/posts/${currentPhoto.id}/share`, {
        method: 'POST',
      })
        .then((res) =>
          setShareCountMap((prev) => ({ ...prev, [currentPhoto.id]: res.sharesCount }))
        )
        .catch(() => {
          // Ignore share counter error
        });
    }
  };

  const handleDownload = async () => {
    if (!currentPhoto.mediaUrl) return;
    try {
      const rawExt = inferSafeExtension(currentPhoto.mediaUrl);
      const safeExt = rawExt && rawExt !== '.bin' ? rawExt : '.jpg';
      await downloadProtectedFile(currentPhoto.mediaUrl, `hamar-surta-${currentPhoto.id}${safeExt}`);
      showToast('फ़ोटो डाउनलोड शुरू!');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'डाउनलोड त्रुटि।');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/96 text-white flex flex-col select-none"
      role="dialog"
      aria-modal="true"
      aria-label="फ़ुल स्क्रीन फ़ोटो व्यूअर"
      data-testid="photo-lightbox-modal"
    >
      {/* Top Bar */}
      <div className="px-3 sm:px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 flex items-center justify-between gap-2 bg-gradient-to-b from-black/90 via-black/65 to-transparent z-30">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="वापस जाएं"
            data-testid="lightbox-close-btn"
            className="hs-btn min-h-[40px] px-3 rounded-full bg-black/70 hover:bg-black/90 border border-white/30 backdrop-blur-md shadow-lg text-white flex items-center gap-1.5 shrink-0 text-xs font-bold"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>वापस</span>
          </button>
          {onGoHome && (
            <button
              type="button"
              onClick={onGoHome}
              aria-label="होम पेज पर जाएं"
              data-testid="lightbox-home-btn"
              className="hs-btn min-h-[40px] px-2.5 rounded-full bg-black/65 hover:bg-black/85 border border-white/25 backdrop-blur-md shadow-lg text-white flex items-center gap-1 shrink-0 text-xs font-semibold"
            >
              <Home className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">होम</span>
            </button>
          )}
          <div className="min-w-0 pl-0.5">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenUserProfile(currentPhoto.authorId);
              }}
              className="text-xs sm:text-sm font-bold truncate block hover:underline"
            >
              {currentPhoto.authorName}
            </button>
            <p className="text-[11px] text-white/80 tabular-nums truncate">
              {activeIndex + 1} / {photos.length} · {formatHindiDateTime(currentPhoto.createdAtMs)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setZoom((z) => {
                const next = clampZoomScale(z > 1.05 ? z - 0.5 : z + 0.75);
                if (next === 1) setPan({ x: 0, y: 0 });
                return next;
              });
            }}
            aria-label={zoom > 1.05 ? 'ज़ूम आउट करें' : 'ज़ूम इन करें'}
            className="hs-btn min-h-[42px] min-w-[42px] rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center"
          >
            {zoom > 1.05 ? <ZoomOut className="w-5 h-5" /> : <ZoomIn className="w-5 h-5" />}
          </button>

          <MediaActionsMenu
            post={currentPhoto}
            currentProfile={currentProfile}
            isAdmin={isAdmin}
            isSaved={isSaved}
            onToggleSave={() => {
              onToggleSave(currentPhoto.id);
              showToast(isSaved ? 'सेव से हटाया गया।' : 'फ़ोटो सेव हो गई!');
            }}
            onShare={handleShare}
            onOpenQr={onOpenQr}
            onPostUpdated={onPostUpdated}
            onPostDeleted={(id) => onPostDeleted?.(id)}
            onRequireAuth={onRequireAuth}
            canDownload={canDownload}
            isVideo={false}
            variant="darkOverlay"
            onFeedback={showToast}
          />
        </div>
      </div>

      {/* Main Zoomable / Swipeable Image Stage */}
      <div
        className="relative flex-1 flex items-center justify-center overflow-hidden touch-none"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onClick={handleImageClick}
      >
        {!imgLoaded && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="w-11 h-11 rounded-full border-4 border-white/20 border-t-[#D95D24] animate-spin" />
          </div>
        )}

        {resolvedUrl && (
          <img
            key={currentPhoto.id}
            src={resolvedUrl}
            alt={currentPhoto.caption || currentPhoto.authorName}
            draggable={false}
            onLoad={() => setImgLoaded(true)}
            style={{
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
              transition: pinchStartRef.current || panStartRef.current ? 'none' : 'transform 180ms ease-out',
            }}
            className="max-w-full max-h-full object-contain cursor-zoom-in"
          />
        )}

        {heartBurst && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <Heart className="w-24 h-24 text-red-500 fill-red-500 hs-heart-burst" />
          </div>
        )}

        {prefs.showPrivacyWatermark && (
          <div className="absolute bottom-4 left-4 pointer-events-none text-[11px] font-semibold text-white/35">
            हमर सुरता · @{currentPhoto.authorUsername}
          </div>
        )}

        {statusToast && (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 px-4 py-2 rounded-full bg-black/80 text-xs font-semibold text-white border border-white/15 shadow-lg pointer-events-none">
            {statusToast}
          </div>
        )}

        {/* Prev / Next Buttons */}
        {photos.length > 1 && (
          <>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                goPrev();
              }}
              aria-label="पिछली फ़ोटो"
              data-testid="lightbox-prev-btn"
              className="hs-btn absolute left-3 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] rounded-full bg-black/50 hover:bg-black/75 border border-white/15 flex items-center justify-center"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                goNext();
              }}
              aria-label="अगली फ़ोटो"
              data-testid="lightbox-next-btn"
              className="hs-btn absolute right-3 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] rounded-full bg-black/50 hover:bg-black/75 border border-white/15 flex items-center justify-center"
            >
              <ChevronRight className="w-6 h-6" />
            </button>
          </>
        )}

        {zoom > 1.05 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
            className="hs-btn absolute bottom-3 right-3 px-3 py-1.5 rounded-full bg-black/70 text-[11px] font-semibold border border-white/20"
          >
            रीसेट ({zoom.toFixed(1)}x)
          </button>
        )}
      </div>

      {/* Bottom Caption & Action Bar */}
      <div className="px-4 py-3 bg-gradient-to-t from-black/90 via-black/75 to-transparent space-y-2.5 z-20">
        {currentPhoto.caption && (
          <p className="text-xs sm:text-sm text-white/90 line-clamp-2 leading-relaxed">
            {currentPhoto.caption}
          </p>
        )}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleToggleLike}
              className={`hs-btn min-h-[42px] px-3.5 rounded-full flex items-center gap-1.5 text-xs font-semibold ${
                likedState.liked
                  ? 'bg-red-600 text-white shadow-md'
                  : 'bg-white/12 hover:bg-white/20 text-white'
              }`}
            >
              <Heart className={`w-4 h-4 ${likedState.liked ? 'fill-current' : ''}`} />
              <span className="tabular-nums">{likedState.count}</span>
            </button>
            <button
              type="button"
              onClick={handleOpenComments}
              className="hs-btn min-h-[42px] px-3.5 rounded-full bg-white/12 hover:bg-white/20 text-white flex items-center gap-1.5 text-xs font-semibold"
            >
              <MessageCircle className="w-4 h-4" />
              <span className="tabular-nums">{commentsCount}</span>
            </button>
            <button
              type="button"
              onClick={handleShare}
              className="hs-btn min-h-[42px] px-3.5 rounded-full bg-white/12 hover:bg-white/20 text-white flex items-center gap-1.5 text-xs font-semibold"
            >
              <Share2 className="w-4 h-4" />
              <span className="tabular-nums">{sharesCount}</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onToggleSave(currentPhoto.id);
                showToast(isSaved ? 'सेव से हटाया गया।' : 'फ़ोटो सेव हो गई!');
              }}
              aria-label={isSaved ? 'सेव से हटाएं' : 'फ़ोटो सेव करें'}
              className={`hs-btn min-h-[42px] px-3 rounded-full flex items-center gap-1.5 text-xs font-semibold ${
                isSaved
                  ? 'bg-[#D95D24] text-white'
                  : 'bg-white/12 hover:bg-white/20 text-white'
              }`}
            >
              <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} />
              <span className="hidden sm:inline">{isSaved ? 'सेव्ड' : 'सेव'}</span>
            </button>
            {canDownload && currentPhoto.mediaUrl && (
              <button
                type="button"
                onClick={handleDownload}
                aria-label="फ़ोटो डाउनलोड करें"
                className="hs-btn min-h-[42px] px-3 rounded-full bg-white/12 hover:bg-white/20 text-white flex items-center gap-1.5 text-xs font-semibold"
              >
                <Download className="w-4 h-4" />
                <span className="hidden sm:inline">डाउनलोड</span>
              </button>
            )}
          </div>
        </div>
        <p className="text-[11px] text-white/55 text-center sm:hidden">
          बाएं/दाएं स्वाइप करें · डबल टैप या पिंच करके ज़ूम करें
        </p>
      </div>

      {/* Comments Drawer */}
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
          title="फ़ोटो शेयर करें"
          shareText={`${currentPhoto.authorName} की फ़ोटो — हमर सुरता:\n${currentPhoto.caption}`.trim()}
          shareUrl={buildPostShareLink(currentPhoto.id)}
          onClose={() => setShowShareSheet(false)}
          onFeedback={showToast}
        />
      )}
    </div>
  );
};
