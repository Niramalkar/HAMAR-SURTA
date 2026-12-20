import React, { useEffect, useState } from 'react';
import {
  apiFetch,
  downloadProtectedFile,
  formatBytes,
  formatHindiDateTime,
} from '../services/api';
import { FIELD_LIMITS, type PostComment, type PostItem, type UserPublic } from '../types';
import { inferSafeExtension } from '../utils/cloudMedia';
import { ResolvedImg, ResolvedVideo } from './ResolvedMedia';
import {
  Heart,
  MessageCircle,
  Share2,
  Download,
  Flag,
  Trash2,
  Play,
  Pause,
  Send,
  X,
  QrCode,
  Clock,
} from 'lucide-react';

interface PostCardProps {
  post: PostItem;
  currentProfile: UserPublic | null;
  isAdmin: boolean;
  playingAudioId?: string | null;
  onPlayAudio?: (post: PostItem) => void;
  onOpenUserProfile: (uid: string) => void;
  onPostDeleted: (postId: string) => void;
  onHashtagClick?: (tag: string) => void;
  onRequireAuth?: () => void;
  onOpenQr?: (post: PostItem) => void;
  canDownload?: boolean;
}

export const PostCard: React.FC<PostCardProps> = ({
  post,
  currentProfile,
  isAdmin,
  playingAudioId,
  onPlayAudio,
  onOpenUserProfile,
  onPostDeleted,
  onHashtagClick,
  onRequireAuth,
  onOpenQr,
  canDownload = true,
}) => {
  const [liked, setLiked] = useState(Boolean(post.likedByMe));
  const [likesCount, setLikesCount] = useState(post.likesCount);
  const [commentsCount, setCommentsCount] = useState(post.commentsCount);
  const [sharesCount, setSharesCount] = useState(post.sharesCount);

  const [showComments, setShowComments] = useState(false);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentText, setCommentText] = useState('');

  const [showReportModal, setShowReportModal] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [feedbackMsg, setFeedbackMsg] = useState('');

  useEffect(() => {
    setLiked(Boolean(post.likedByMe));
    setLikesCount(post.likesCount);
    setCommentsCount(post.commentsCount);
    setSharesCount(post.sharesCount);
  }, [post.likedByMe, post.likesCount, post.commentsCount, post.sharesCount]);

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
    } catch (err) {
      setFeedbackMsg(err instanceof Error ? err.message : 'लाइक करने में समस्या आई।');
      setTimeout(() => setFeedbackMsg(''), 2500);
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
      setFeedbackMsg(err instanceof Error ? err.message : 'कमेंट भेजने में त्रुटि।');
      setTimeout(() => setFeedbackMsg(''), 2500);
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

  const handleShare = async () => {
    const shareText = `${post.authorName} की पोस्ट — हमर सुरता:\n${post.caption}`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: 'हमर सुरता (HAMAR SURTA)',
          text: shareText,
          url: window.location.href,
        });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(`${shareText}\n${window.location.href}`);
      }
      if (currentProfile) {
        const res = await apiFetch<{ sharesCount: number }>(`/api/posts/${post.id}/share`, {
          method: 'POST',
        });
        setSharesCount(res.sharesCount);
      }
      setFeedbackMsg('लिंक कॉपी व शेयर किया गया!');
      setTimeout(() => setFeedbackMsg(''), 2500);
    } catch {
      // User cancelled native share
    }
  };

  const handleDownload = async () => {
    if (!post.mediaUrl) return;
    try {
      const fallbackExt = post.mediaType === 'video' ? '.mp4' : post.mediaType === 'audio' ? '.mp3' : '.jpg';
      const rawExt = inferSafeExtension(post.mediaUrl);
      const safeExt = rawExt && rawExt !== '.bin' ? rawExt : fallbackExt;
      await downloadProtectedFile(post.mediaUrl, `hamar-surta-${post.id}${safeExt}`);
      setFeedbackMsg('डाउनलोड शुरू हो गया!');
      setTimeout(() => setFeedbackMsg(''), 2500);
    } catch (err) {
      setFeedbackMsg(err instanceof Error ? err.message : 'डाउनलोड त्रुटि।');
    }
  };

  const handleDeletePost = async () => {
    if (!isAdmin) return;
    try {
      await apiFetch(`/api/posts/${post.id}`, { method: 'DELETE' });
      onPostDeleted(post.id);
    } catch (err) {
      setFeedbackMsg(err instanceof Error ? err.message : 'केवल एडमिटर ही पोस्ट हटा सकते हैं।');
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentProfile) {
      onRequireAuth?.();
      return;
    }
    const clean = reportReason.trim();
    if (!clean) return;
    try {
      await apiFetch('/api/reports', {
        method: 'POST',
        body: JSON.stringify({
          targetType: 'post',
          targetId: post.id,
          reason: clean.slice(0, FIELD_LIMITS.reportReasonMax),
        }),
      });
      setShowReportModal(false);
      setReportReason('');
      setFeedbackMsg('रिपोर्ट एडमिटर को भेज दी गई है।');
      setTimeout(() => setFeedbackMsg(''), 3000);
    } catch (err) {
      setFeedbackMsg(err instanceof Error ? err.message : 'रिपोर्ट भेजने में समस्या।');
    }
  };

  const isPlayingThisAudio = playingAudioId === post.id;

  return (
    <article className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden transition-colors">
      {/* Header */}
      <div className="px-4 py-3.5 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onOpenUserProfile(post.authorId)}
          className="flex items-center gap-3 text-left min-w-0 group"
        >
          <div className="w-10 h-10 rounded-full overflow-hidden bg-amber-100 dark:bg-amber-950/60 shrink-0 flex items-center justify-center font-bold text-[#D95D24]">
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
              स्वीकृति प्रतीक्षारत
            </span>
          )}
          {onOpenQr && post.status === 'active' && post.mediaType === 'photo' && (
            <button
              type="button"
              onClick={() => onOpenQr(post)}
              aria-label="QR कोड कार्ड"
              title="QR कोड फोटो कार्ड"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:text-[#D95D24] hover:bg-amber-50 dark:hover:bg-amber-950/40 transition-colors"
            >
              <QrCode className="w-4 h-4" />
            </button>
          )}
          {isAdmin && (
            <button
              type="button"
              onClick={handleDeletePost}
              aria-label="पोस्ट हटाएं"
              title="पोस्ट डिलीट करें (केवल एडमिटर)"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (!currentProfile) {
                onRequireAuth?.();
                return;
              }
              setShowReportModal(true);
            }}
            aria-label="पोस्ट रिपोर्ट करें"
            title="रिपोर्ट करें"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40 transition-colors"
          >
            <Flag className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Media */}
      {post.mediaType === 'photo' && post.mediaUrl && (
        <div className="bg-slate-100 dark:bg-slate-900 max-h-[540px] overflow-hidden flex items-center justify-center">
          <ResolvedImg
            src={post.mediaUrl}
            alt={post.caption || post.authorName}
            referrerPolicy="no-referrer"
            className="w-full max-h-[540px] object-cover"
          />
        </div>
      )}

      {post.mediaType === 'video' && post.mediaUrl && (
        <div className="bg-black max-h-[520px] flex items-center justify-center">
          <ResolvedVideo
            src={post.mediaUrl}
            controls
            playsInline
            preload="metadata"
            className="w-full max-h-[520px]"
          />
        </div>
      )}

      {post.mediaType === 'audio' && post.mediaUrl && (
        <div className="mx-4 my-2 p-4 rounded-2xl bg-gradient-to-r from-[#D95D24]/10 via-[#E87A2B]/10 to-[#146C53]/10 border border-slate-200/70 dark:border-slate-800 flex items-center gap-4">
          <div className="w-16 h-16 rounded-xl overflow-hidden bg-slate-200 dark:bg-slate-800 shrink-0">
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
            className="min-h-[44px] min-w-[44px] rounded-full bg-gradient-to-r from-[#D95D24] to-[#E87A2B] text-white flex items-center justify-center shrink-0 hover:opacity-95"
          >
            {isPlayingThisAudio ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
          </button>
        </div>
      )}

      {/* Caption & Actions */}
      <div className="px-4 py-3.5 space-y-3">
        {post.caption && (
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
          <p className="text-xs font-medium text-[#146C53] dark:text-emerald-400">{feedbackMsg}</p>
        )}

        <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800/80">
          <div className="flex items-center gap-1 sm:gap-3">
            <button
              type="button"
              onClick={handleToggleLike}
              className={`min-h-[44px] px-3 rounded-xl flex items-center gap-1.5 text-xs font-semibold transition-colors ${
                liked
                  ? 'text-red-600 bg-red-50 dark:bg-red-950/40'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Heart className={`w-4 h-4 ${liked ? 'fill-current' : ''}`} />
              <span className="tabular-nums">{likesCount}</span>
            </button>

            <button
              type="button"
              onClick={handleToggleComments}
              className="min-h-[44px] px-3 rounded-xl flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <MessageCircle className="w-4 h-4" />
              <span className="tabular-nums">{commentsCount}</span>
            </button>

            <button
              type="button"
              onClick={handleShare}
              className="min-h-[44px] px-3 rounded-xl flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <Share2 className="w-4 h-4" />
              <span className="tabular-nums">{sharesCount}</span>
            </button>
          </div>

          {post.mediaUrl && canDownload && (
            <button
              type="button"
              onClick={handleDownload}
              className="min-h-[44px] px-3 rounded-xl flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <Download className="w-4 h-4" />
              <span className="hidden sm:inline">डाउनलोड</span>
            </button>
          )}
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
                  className="min-h-[42px] min-w-[42px] rounded-xl bg-[#D95D24] text-white flex items-center justify-center hover:opacity-95"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => onRequireAuth?.()}
                className="w-full min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#D95D24] hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                कमेंट लिखने के लिए लॉगिन / जुड़ें
              </button>
            )}

            {loadingComments ? (
              <p className="text-xs text-slate-500">कमेंट लोड हो रहे हैं...</p>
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

      {/* Report Modal */}
      {showReportModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">पोस्ट रिपोर्ट करें</h3>
              <button
                type="button"
                onClick={() => setShowReportModal(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitReport} className="space-y-3">
              <textarea
                rows={3}
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                maxLength={FIELD_LIMITS.reportReasonMax}
                required
                placeholder="रिपोर्ट करने का कारण लिखें..."
                className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowReportModal(false)}
                  className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium"
                >
                  रद्द करें
                </button>
                <button
                  type="submit"
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-semibold"
                >
                  रिपोर्ट भेजें
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </article>
  );
};
