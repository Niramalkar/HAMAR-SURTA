import React, { useEffect, useRef, useState } from 'react';
import {
  apiFetch,
  downloadProtectedFile,
  formatBytes,
  formatHindiDateTime,
} from '../services/api';
import { FIELD_LIMITS, type PostComment, type PostItem, type UserPublic } from '../types';
import { inferSafeExtension } from '../utils/cloudMedia';
import {
  type MediaPreferences,
  type PlaybackSpeed,
  buildPostShareLink,
  buildSafeDownloadFilename,
  getVideoPreloadForQuality,
  loadMediaPreferences,
  loadSavedPostIds,
  nextPlaybackSpeed,
  toggleSavedPostId,
  updateMediaPreference,
} from '../utils/mediaHub';
import { ResolvedImg, ResolvedVideo } from './ResolvedMedia';
import { MediaActionsMenu } from './MediaActionsMenu';
import { ShareSheetModal } from './ShareSheetModal';
import {
  Bookmark,
  Clock,
  Download,
  Heart,
  Maximize2,
  MessageCircle,
  Pause,
  Play,
  Send,
  Share2,
  Trash2,
} from 'lucide-react';

interface PostCardProps {
  post: PostItem;
  currentProfile: UserPublic | null;
  isAdmin: boolean;
  playingAudioId?: string | null;
  onPlayAudio?: (post: PostItem) => void;
  onOpenUserProfile: (uid: string) => void;
  onPostDeleted: (postId: string) => void;
  onPostUpdated?: (updated: PostItem) => void;
  onHashtagClick?: (tag: string) => void;
  onRequireAuth?: () => void;
  onOpenQr?: (post: PostItem) => void;
  onOpenPhotoViewer?: (post: PostItem) => void;
  onOpenReelViewer?: (post: PostItem) => void;
  canDownload?: boolean;
  isSaved?: boolean;
  onToggleSave?: (postId: string) => void;
  mediaPrefs?: MediaPreferences;
  onUpdateMediaPref?: <K extends keyof MediaPreferences>(
    key: K,
    value: MediaPreferences[K]
  ) => void;
}

export const PostCard: React.FC<PostCardProps> = ({
  post,
  currentProfile,
  isAdmin,
  playingAudioId,
  onPlayAudio,
  onOpenUserProfile,
  onPostDeleted,
  onPostUpdated,
  onHashtagClick,
  onRequireAuth,
  onOpenQr,
  onOpenPhotoViewer,
  onOpenReelViewer,
  canDownload = true,
  isSaved: controlledSaved,
  onToggleSave: controlledToggleSave,
  mediaPrefs: controlledPrefs,
  onUpdateMediaPref: controlledUpdatePref,
}) => {
  const [liked, setLiked] = useState(Boolean(post.likedByMe));
  const [likeAnim, setLikeAnim] = useState(false);
  const [likesCount, setLikesCount] = useState(post.likesCount);
  const [commentsCount, setCommentsCount] = useState(post.commentsCount);
  const [sharesCount, setSharesCount] = useState(post.sharesCount);

  const [localSaved, setLocalSaved] = useState(() =>
    loadSavedPostIds(currentProfile?.uid).has(post.id)
  );
  const [localPrefs, setLocalPrefs] = useState<MediaPreferences>(() => loadMediaPreferences());

  const [showComments, setShowComments] = useState(false);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [feedbackMsg, setFeedbackMsg] = useState('');
  const [downloadFailed, setDownloadFailed] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<PlaybackSpeed>(1);
  const [showShareSheet, setShowShareSheet] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);

  const isSaved = controlledSaved ?? localSaved;
  const prefs = controlledPrefs ?? localPrefs;

  useEffect(() => {
    if (post.mediaType !== 'video') return;
    const node = videoRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting && !node.paused) {
            node.pause();
          }
        }
      },
      { threshold: 0.15 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [post.mediaType]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackSpeed;
    }
  }, [playbackSpeed]);

  useEffect(() => {
    setLiked(Boolean(post.likedByMe));
    setLikesCount(post.likesCount);
    setCommentsCount(post.commentsCount);
    setSharesCount(post.sharesCount);
  }, [post.likedByMe, post.likesCount, post.commentsCount, post.sharesCount]);

  useEffect(() => {
    if (controlledSaved === undefined) {
      setLocalSaved(loadSavedPostIds(currentProfile?.uid).has(post.id));
    }
  }, [currentProfile?.uid, post.id, controlledSaved]);

  const showToast = (msg: string) => {
    setFeedbackMsg(msg);
    setTimeout(() => setFeedbackMsg((prev) => (prev === msg ? '' : prev)), 2600);
  };

  const handleToggleSave = () => {
    if (controlledToggleSave) {
      controlledToggleSave(post.id);
      showToast(isSaved ? 'सेव से हटाया गया।' : 'पोस्ट सेव हो गई!');
      return;
    }
    const result = toggleSavedPostId(currentProfile?.uid, post.id);
    setLocalSaved(result.saved);
    showToast(result.saved ? 'पोस्ट सेव हो गई!' : 'सेव से हटाया गया।');
  };

  const handleUpdatePref = <K extends keyof MediaPreferences>(
    key: K,
    value: MediaPreferences[K]
  ) => {
    if (controlledUpdatePref) {
      controlledUpdatePref(key, value);
      return;
    }
    setLocalPrefs(updateMediaPreference(key, value));
  };

  const handleToggleLike = async () => {
    if (!currentProfile) {
      onRequireAuth?.();
      return;
    }
    try {
      const res = await apiFetch<{ liked: boolean; likesCount: number }>(
        `/api/posts/${post.id}/like`,
        { method: 'POST' }
      );
      setLiked(res.liked);
      setLikesCount(res.likesCount);
      if (res.liked) {
        setLikeAnim(true);
        setTimeout(() => setLikeAnim(false), 350);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'लाइक करने में समस्या आई।');
    }
  };

  const loadComments = async () => {
    if (!currentProfile) return;
    setLoadingComments(true);
    try {
      const res = await apiFetch<{ comments: PostComment[] }>(`/api/posts/${post.id}/comments`);
      setComments(res.comments);
    } catch {
      // Ignore
    } finally {
      setLoadingComments(false);
    }
  };

  const handleToggleComments = () => {
    const next = !showComments;
    setShowComments(next);
    if (next && currentProfile) {
      loadComments();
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
        `/api/posts/${post.id}/comments`,
        {
          method: 'POST',
          body: JSON.stringify({ text: clean.slice(0, FIELD_LIMITS.commentMax) }),
        }
      );
      setCommentText('');
      setCommentsCount(res.commentsCount);
      setComments((prev) => [res.comment, ...prev]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'कमेंट भेजने में त्रुटि।');
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    try {
      const res = await apiFetch<{ commentsCount: number }>(
        `/api/posts/${post.id}/comments/${commentId}`,
        { method: 'DELETE' }
      );
      setComments((prev) => prev.filter((c) => c.id !== commentId));
      setCommentsCount(res.commentsCount);
    } catch {
      // Ignore
    }
  };

  const handleShare = () => {
    setShowShareSheet(true);
    if (currentProfile) {
      void apiFetch<{ sharesCount: number }>(`/api/posts/${post.id}/share`, {
        method: 'POST',
      })
        .then((res) => setSharesCount(res.sharesCount))
        .catch(() => {
          // Ignore share counter errors when offline
        });
    }
  };

  const handleDownload = async () => {
    if (!post.mediaUrl) return;
    setDownloadFailed(false);
    try {
      const fallbackExt =
        post.mediaType === 'video' ? '.mp4' : post.mediaType === 'audio' ? '.mp3' : '.jpg';
      const rawExt = inferSafeExtension(post.mediaUrl);
      const safeExt = rawExt && rawExt !== '.bin' ? rawExt : fallbackExt;
      const filename = buildSafeDownloadFilename(post.id, safeExt);
      const mode = await downloadProtectedFile(post.mediaUrl, filename);
      showToast(
        mode === 'blob'
          ? 'डाउनलोड सफलतापूर्वक शुरू हो गया!'
          : 'डाउनलोड के लिए फ़ाइल खोली गई!'
      );
    } catch (err) {
      setDownloadFailed(true);
      showToast(err instanceof Error ? err.message : 'डाउनलोड त्रुटि। पुनः प्रयास करें।');
    }
  };

  const isPlayingThisAudio = playingAudioId === post.id;

  return (
    <article className="bg-white/95 dark:bg-[#171A21]/95 backdrop-blur-sm border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-sm overflow-visible transition-colors">
      {/* Header */}
      <div className="px-4 py-3.5 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onOpenUserProfile(post.authorId)}
          className="flex items-center gap-3 text-left min-w-0 group"
        >
          <div className="w-10 h-10 rounded-full overflow-hidden bg-amber-100 dark:bg-amber-950/60 shrink-0 flex items-center justify-center font-bold text-[#D95D24] ring-1 ring-slate-200 dark:ring-slate-700">
            {post.authorAvatar ? (
              <ResolvedImg
                src={post.authorAvatar}
                alt={post.authorName}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              post.authorName.slice(0, 1)
            )}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900 dark:text-white truncate group-hover:text-[#D95D24] transition-colors">
              {post.authorName}
            </p>
            <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 truncate">
              <span>@{post.authorUsername}</span>
              <span aria-hidden="true">·</span>
              <span>{formatHindiDateTime(post.createdAtMs)}</span>
              {post.chhattisgarhCategory && post.chhattisgarhCategory !== 'सामान्य' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#146C53] dark:text-emerald-400 font-medium">
                    {post.chhattisgarhCategory}
                  </span>
                </>
              )}
              {post.fileSizeBytes ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{formatBytes(post.fileSizeBytes)}</span>
                </>
              ) : null}
            </div>
          </div>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          {post.status === 'pending_approval' && (
            <span className="text-[11px] font-semibold text-amber-600 flex items-center gap-1 mr-1">
              <Clock className="w-3.5 h-3.5" />
              प्रतीक्षारत
            </span>
          )}

          {/* All secondary actions including Delete live securely inside the Three-Dot (⋮) Menu */}
          <MediaActionsMenu
            post={post}
            currentProfile={currentProfile}
            isAdmin={isAdmin}
            isSaved={isSaved}
            onToggleSave={handleToggleSave}
            onShare={handleShare}
            onOpenQr={onOpenQr}
            onPostUpdated={onPostUpdated}
            onPostDeleted={onPostDeleted}
            onRequireAuth={onRequireAuth}
            canDownload={canDownload}
            isVideo={post.mediaType === 'video'}
            videoQuality={prefs.videoQuality}
            onChangeVideoQuality={(q) => handleUpdatePref('videoQuality', q)}
            captionsEnabled={prefs.captionsEnabled}
            onToggleCaptions={() => handleUpdatePref('captionsEnabled', !prefs.captionsEnabled)}
            onFeedback={showToast}
          />
        </div>
      </div>

      {/* Media */}
      {post.mediaType === 'photo' && post.mediaUrl && (
        <div className="relative bg-slate-100 dark:bg-slate-900 max-h-[540px] overflow-hidden flex items-center justify-center group">
          {onOpenPhotoViewer ? (
            <button
              type="button"
              onClick={() => onOpenPhotoViewer(post)}
              aria-label="फ़ोटो फुल स्क्रीन में देखें"
              className="w-full block relative cursor-zoom-in"
            >
              <ResolvedImg
                src={post.mediaUrl}
                alt={post.caption || post.authorName}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                className="w-full max-h-[540px] object-cover"
              />
              <span className="absolute bottom-3 right-3 opacity-0 group-hover:opacity-100 transition-opacity px-2.5 py-1.5 rounded-xl bg-black/60 backdrop-blur-sm text-white text-[11px] font-semibold flex items-center gap-1.5 pointer-events-none">
                <Maximize2 className="w-3.5 h-3.5" />
                फुल स्क्रीन
              </span>
            </button>
          ) : (
            <ResolvedImg
              src={post.mediaUrl}
              alt={post.caption || post.authorName}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className="w-full max-h-[540px] object-cover"
            />
          )}
          {prefs.showPrivacyWatermark && (
            <span className="absolute top-3 left-3 text-[11px] font-semibold text-white/55 drop-shadow pointer-events-none">
              हमर सुरता · @{post.authorUsername}
            </span>
          )}
        </div>
      )}

      {post.mediaType === 'video' && post.mediaUrl && (
        <div className="relative bg-black max-h-[520px] flex items-center justify-center group overflow-hidden">
          <ResolvedVideo
            ref={videoRef}
            src={post.mediaUrl}
            poster={post.coverUrl || undefined}
            controls
            playsInline
            preload={getVideoPreloadForQuality(prefs.videoQuality)}
            onLoadedMetadata={(e) => {
              e.currentTarget.playbackRate = playbackSpeed;
            }}
            className="w-full max-h-[520px] object-contain"
          />
          <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2 pointer-events-none">
            {onOpenReelViewer ? (
              <button
                type="button"
                onClick={() => onOpenReelViewer(post)}
                aria-label="Reels फुल स्क्रीन में देखें"
                className="hs-btn pointer-events-auto px-3 py-1.5 rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-md text-white text-[11px] font-semibold flex items-center gap-1.5 border border-white/20 shadow-md"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Reels में देखें
              </button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-1.5 pointer-events-auto">
              <button
                type="button"
                onClick={() => {
                  const next = nextPlaybackSpeed(playbackSpeed);
                  setPlaybackSpeed(next);
                  showToast(`वीडियो स्पीड: ${next}x`);
                }}
                aria-label={`वीडियो स्पीड बदलें (${playbackSpeed}x)`}
                className="hs-btn min-h-[30px] px-2.5 py-1 rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-md text-white text-[11px] font-bold tabular-nums border border-white/20 shadow-md"
              >
                {playbackSpeed}x
              </button>
              <button
                type="button"
                onClick={() => {
                  const el = videoRef.current as (HTMLVideoElement & {
                    webkitRequestFullscreen?: () => Promise<void> | void;
                    webkitEnterFullscreen?: () => void;
                  }) | null;
                  if (!el) return;
                  if (el.requestFullscreen) {
                    el.requestFullscreen().catch(() => {
                      if (el.webkitEnterFullscreen) el.webkitEnterFullscreen();
                    });
                  } else if (el.webkitRequestFullscreen) {
                    void el.webkitRequestFullscreen();
                  } else if (el.webkitEnterFullscreen) {
                    el.webkitEnterFullscreen();
                  } else {
                    showToast('फुल स्क्रीन उपलब्ध नहीं है।');
                  }
                }}
                aria-label="वीडियो फुल स्क्रीन में देखें"
                className="hs-btn min-h-[30px] min-w-[30px] p-1.5 rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-md text-white flex items-center justify-center border border-white/20 shadow-md"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {post.mediaType === 'audio' && post.mediaUrl && (
        <div className="mx-4 my-2 p-4 rounded-2xl bg-gradient-to-r from-[#D95D24]/10 via-[#E87A2B]/10 to-[#146C53]/10 border border-slate-200/70 dark:border-slate-800 flex items-center gap-4">
          <div className="w-16 h-16 rounded-xl overflow-hidden bg-slate-200 dark:bg-slate-800 shrink-0 shadow-sm">
            <ResolvedImg
              src={post.coverUrl || './src/assets/images/cg_folk_music_1797066206089.jpg'}
              alt={post.playlist || 'ऑडियो'}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-medium text-[#D95D24] dark:text-[#F59E0B] truncate">
              {post.playlist || 'छत्तीसगढ़ी संगीत'}
            </p>
            <p className="text-sm font-semibold text-slate-900 dark:text-white line-clamp-1">
              {post.caption || 'लोकगीत'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onPlayAudio?.(post)}
            aria-label={isPlayingThisAudio ? 'रोकें' : 'चलाएं'}
            className="hs-btn min-h-[44px] min-w-[44px] rounded-full bg-gradient-to-r from-[#D95D24] to-[#E87A2B] text-white flex items-center justify-center shrink-0 shadow-md hover:opacity-95"
          >
            {isPlayingThisAudio ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
          </button>
        </div>
      )}

      {/* Caption & Actions */}
      <div className="px-4 py-3.5 space-y-3">
        {post.caption && (post.mediaType !== 'video' || prefs.captionsEnabled) && (
          <p className="text-sm text-slate-800 dark:text-slate-200 whitespace-pre-line leading-relaxed">
            {post.caption.split(/(#[\p{L}\p{N}_]+)/gu).map((part, idx) =>
              part.startsWith('#') ? (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onHashtagClick?.(part)}
                  className="text-[#D95D24] dark:text-[#F59E0B] font-medium hover:underline mx-0.5"
                >
                  {part}
                </button>
              ) : (
                <span key={idx}>{part}</span>
              )
            )}
          </p>
        )}

        {feedbackMsg && (
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#146C53] dark:text-emerald-400">
            <span>{feedbackMsg}</span>
            {downloadFailed && (
              <button
                type="button"
                onClick={handleDownload}
                className="px-2.5 py-1 rounded-lg bg-[#D95D24] text-white text-[11px] font-bold shrink-0"
              >
                फिर प्रयास करें
              </button>
            )}
          </div>
        )}

        <div className="flex items-center justify-between gap-1 pt-2 border-t border-slate-100 dark:border-slate-800/80">
          <div className="flex items-center gap-1 sm:gap-2">
            <button
              type="button"
              onClick={handleToggleLike}
              className={`hs-btn min-h-[44px] px-3 rounded-xl flex items-center gap-1.5 text-xs font-semibold shadow-xs ${
                liked
                  ? 'text-red-600 bg-red-50 dark:bg-red-950/40'
                  : 'text-slate-700 dark:text-slate-300 bg-slate-50/80 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Heart className={`w-4 h-4 ${liked ? 'fill-current' : ''} ${likeAnim ? 'hs-like-pop' : ''}`} />
              <span className="tabular-nums">{likesCount}</span>
            </button>

            <button
              type="button"
              onClick={handleToggleComments}
              className="hs-btn min-h-[44px] px-3 rounded-xl flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-50/80 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800 shadow-xs"
            >
              <MessageCircle className="w-4 h-4" />
              <span className="tabular-nums">{commentsCount}</span>
            </button>

            <button
              type="button"
              onClick={handleShare}
              className="hs-btn min-h-[44px] px-3 rounded-xl flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-50/80 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800 shadow-xs"
            >
              <Share2 className="w-4 h-4" />
              <span className="tabular-nums">{sharesCount}</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleToggleSave}
              aria-label={isSaved ? 'सेव से हटाएं' : 'पोस्ट सेव करें'}
              className={`hs-btn min-h-[44px] min-w-[44px] px-2.5 rounded-xl flex items-center justify-center gap-1.5 text-xs font-semibold shadow-xs ${
                isSaved
                  ? 'bg-[#D95D24]/12 text-[#D95D24]'
                  : 'text-slate-700 dark:text-slate-300 bg-slate-50/80 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} />
              <span className="hidden sm:inline">{isSaved ? 'सेव्ड' : 'सेव'}</span>
            </button>

            {post.mediaUrl && canDownload && (
              <button
                type="button"
                onClick={handleDownload}
                aria-label="डाउनलोड करें"
                className="hs-btn min-h-[44px] min-w-[44px] px-2.5 rounded-xl flex items-center justify-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-50/80 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800 shadow-xs"
              >
                <Download className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Comments Drawer */}
        {showComments && (
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
            {currentProfile ? (
              <form onSubmit={handleAddComment} className="flex items-center gap-2">
                <input
                  type="text"
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  maxLength={FIELD_LIMITS.commentMax}
                  placeholder="कमेंट लिखें..."
                  className="flex-1 min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm focus:outline-none focus:ring-2 focus:ring-[#D95D24]"
                />
                <button
                  type="submit"
                  aria-label="कमेंट भेजें"
                  className="hs-btn min-h-[42px] min-w-[42px] rounded-xl bg-[#D95D24] text-white flex items-center justify-center shadow-sm hover:opacity-95"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => onRequireAuth?.()}
                className="hs-btn w-full min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#D95D24] hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                कमेंट लिखने के लिए लॉगिन / जुड़ें
              </button>
            )}

            {loadingComments ? (
              <div className="space-y-2">
                <div className="h-10 rounded-xl hs-skeleton" />
                <div className="h-10 rounded-xl hs-skeleton" />
              </div>
            ) : comments.length === 0 ? (
              <p className="text-xs text-slate-500">अभी कोई कमेंट नहीं है। पहला कमेंट करें!</p>
            ) : (
              <div className="space-y-2.5 max-h-60 overflow-y-auto">
                {comments.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-start justify-between gap-2 text-xs bg-slate-50 dark:bg-[#11141B] rounded-xl p-2.5"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold text-slate-900 dark:text-white mr-1.5">
                        {c.authorName}
                      </span>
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
                ))}
              </div>
            )}
          </div>
        )}
      </div>
      {showShareSheet && (
        <ShareSheetModal
          title={
            post.mediaType === 'video'
              ? 'वीडियो शेयर करें'
              : post.mediaType === 'audio'
                ? 'गीत शेयर करें'
                : 'फ़ोटो शेयर करें'
          }
          shareText={`${post.authorName} की पोस्ट — हमर सुरता:\n${post.caption}`.trim()}
          shareUrl={buildPostShareLink(post.id)}
          onClose={() => setShowShareSheet(false)}
          onFeedback={showToast}
        />
      )}
    </article>
  );
};
