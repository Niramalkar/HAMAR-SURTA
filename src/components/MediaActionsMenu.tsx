import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  Copy,
  Download,
  Edit3,
  Flag,
  Info,
  MoreVertical,
  QrCode,
  Share2,
  SlidersHorizontal,
  Subtitles,
  Trash2,
  X,
} from 'lucide-react';
import { FIELD_LIMITS, type PostItem, type UserPublic } from '../types';
import { apiFetch, downloadProtectedFile, formatBytes, formatHindiDateTime } from '../services/api';
import { inferSafeExtension } from '../utils/cloudMedia';
import {
  type VideoQualitySetting,
  buildPostShareLink,
  canDeletePost,
  canEditPost,
  getVideoQualityLabel,
} from '../utils/mediaHub';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';
import { ShareSheetModal } from './ShareSheetModal';

interface MediaActionsMenuProps {
  post: PostItem;
  currentProfile: UserPublic | null;
  isAdmin: boolean;
  isSaved: boolean;
  onToggleSave: () => void;
  onShare?: () => void;
  onOpenQr?: (post: PostItem) => void;
  onPostUpdated?: (updated: PostItem) => void;
  onPostDeleted?: (postId: string) => void;
  onRequireAuth?: () => void;
  canDownload?: boolean;
  // Video-specific controls
  isVideo?: boolean;
  videoQuality?: VideoQualitySetting;
  onChangeVideoQuality?: (q: VideoQualitySetting) => void;
  captionsEnabled?: boolean;
  onToggleCaptions?: () => void;
  // Visual variant
  variant?: 'light' | 'darkOverlay';
  onFeedback?: (msg: string) => void;
}

const QUALITY_OPTIONS: VideoQualitySetting[] = ['auto', '1080p', '720p', '480p'];

export const MediaActionsMenu: React.FC<MediaActionsMenuProps> = ({
  post,
  currentProfile,
  isAdmin,
  isSaved,
  onToggleSave,
  onShare,
  onOpenQr,
  onPostUpdated,
  onPostDeleted,
  onRequireAuth,
  canDownload = true,
  isVideo = post.mediaType === 'video',
  videoQuality = 'auto',
  onChangeVideoQuality,
  captionsEnabled = true,
  onToggleCaptions,
  variant = 'light',
  onFeedback,
}) => {
  const [open, setOpen] = useState(false);
  const [showQualitySubmenu, setShowQualitySubmenu] = useState(false);
  const [showInfoModal, setShowInfoModal] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showShareSheet, setShowShareSheet] = useState(false);

  const [reportReason, setReportReason] = useState('');
  const [editCaption, setEditCaption] = useState(post.caption);
  const [editAlbum, setEditAlbum] = useState(post.album || 'सामान्य');
  const [editCategory, setEditCategory] = useState(post.chhattisgarhCategory || 'सामान्य');
  const [busy, setBusy] = useState(false);

  const menuRef = useRef<HTMLDivElement>(null);
  const allowedToEdit = canEditPost(post, currentProfile, isAdmin);
  const allowedToDelete = canDeletePost(post, currentProfile, isAdmin);

  useEffect(() => {
    setEditCaption(post.caption);
    setEditAlbum(post.album || 'सामान्य');
    setEditCategory(post.chhattisgarhCategory || 'सामान्य');
  }, [post.id, post.caption, post.album, post.chhattisgarhCategory]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
        setShowQualitySubmenu(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        setShowQualitySubmenu(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const notify = (msg: string) => {
    onFeedback?.(msg);
  };

  const handleCopyLink = async () => {
    const link = buildPostShareLink(post.id);
    try {
      await navigator.clipboard.writeText(link);
      notify('लिंक कॉपी हो गया!');
    } catch {
      notify(link);
    }
    setOpen(false);
  };

  const handleDownload = async () => {
    setOpen(false);
    if (!post.mediaUrl) return;
    try {
      const fallbackExt =
        post.mediaType === 'video' ? '.mp4' : post.mediaType === 'audio' ? '.mp3' : '.jpg';
      const rawExt = inferSafeExtension(post.mediaUrl);
      const safeExt = rawExt && rawExt !== '.bin' ? rawExt : fallbackExt;
      await downloadProtectedFile(post.mediaUrl, `hamar-surta-${post.id}${safeExt}`);
      notify('डाउनलोड शुरू हो गया!');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'डाउनलोड में समस्या आई।');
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
    setBusy(true);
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
      notify('रिपोर्ट एडमिटर को भेज दी गई है।');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'रिपोर्ट भेजने में त्रुटि।');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allowedToEdit) return;
    setBusy(true);
    try {
      if (post.id.startsWith('nss_2026_')) {
        onPostUpdated?.({
          ...post,
          caption: editCaption.trim(),
          album: editAlbum.trim() || 'सामान्य',
          chhattisgarhCategory: editCategory.trim() || 'सामान्य',
          updatedAtMs: Date.now(),
        });
        setShowEditModal(false);
        notify('विवरण अपडेट हो गया!');
        return;
      }
      const res = await apiFetch<{ post: PostItem }>(`/api/posts/${post.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          caption: editCaption.trim().slice(0, FIELD_LIMITS.captionMax),
          album: editAlbum.trim().slice(0, 60) || 'सामान्य',
          chhattisgarhCategory: editCategory.trim().slice(0, 60) || 'सामान्य',
        }),
      });
      onPostUpdated?.(res.post);
      setShowEditModal(false);
      notify('पोस्ट सफलतापूर्वक अपडेट हो गई!');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'अपडेट करने में समस्या आई।');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmSoftDelete = async () => {
    if (!allowedToDelete) return;
    setBusy(true);
    try {
      if (!post.id.startsWith('nss_2026_')) {
        await apiFetch(`/api/posts/${post.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'removed' }),
        });
      }
      setShowDeleteConfirm(false);
      onPostDeleted?.(post.id);
      notify('पोस्ट "हाल ही में हटाए गए" में भेजी गई — आप इसे Restore कर सकते हैं।');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'पोस्ट हटाने की अनुमति नहीं मिली।');
    } finally {
      setBusy(false);
    }
  };

  const triggerClass =
    variant === 'darkOverlay'
      ? 'hs-btn min-h-[42px] min-w-[42px] rounded-full bg-black/45 hover:bg-black/65 backdrop-blur-md text-white flex items-center justify-center shadow-md border border-white/15'
      : 'hs-btn min-h-[40px] min-w-[40px] rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center';

  return (
    <div ref={menuRef} className="relative">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
          setShowQualitySubmenu(false);
        }}
        aria-label="अधिक विकल्प"
        aria-expanded={open}
        title="अधिक विकल्प"
        data-testid="media-actions-trigger"
        className={triggerClass}
      >
        <MoreVertical className="w-5 h-5" />
      </button>

      {open && (
        <div
          role="menu"
          onClick={(e) => e.stopPropagation()}
          className="hs-modal-pop absolute right-0 top-full mt-1.5 w-60 max-w-[82vw] z-50 bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl py-1.5 overflow-hidden text-slate-800 dark:text-slate-100"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onToggleSave();
              setOpen(false);
            }}
            className="w-full min-h-[42px] px-3.5 py-2 text-left text-xs font-semibold flex items-center gap-2.5 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Bookmark
              className={`w-4 h-4 shrink-0 ${isSaved ? 'fill-[#D95D24] text-[#D95D24]' : 'text-slate-500'}`}
            />
            <span>{isSaved ? 'सेव से हटाएं' : isVideo ? 'वीडियो सेव करें' : 'फ़ोटो सेव करें'}</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              if (onShare) {
                onShare();
              } else {
                setShowShareSheet(true);
              }
            }}
            className="w-full min-h-[42px] px-3.5 py-2 text-left text-xs font-semibold flex items-center gap-2.5 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Share2 className="w-4 h-4 shrink-0 text-slate-500" />
            <span>{isVideo ? 'वीडियो शेयर करें' : 'शेयर करें'}</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={handleCopyLink}
            className="w-full min-h-[42px] px-3.5 py-2 text-left text-xs font-semibold flex items-center gap-2.5 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Copy className="w-4 h-4 shrink-0 text-slate-500" />
            <span>लिंक कॉपी करें</span>
          </button>

          {canDownload && post.mediaUrl && (
            <button
              type="button"
              role="menuitem"
              onClick={handleDownload}
              className="w-full min-h-[42px] px-3.5 py-2 text-left text-xs font-semibold flex items-center gap-2.5 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Download className="w-4 h-4 shrink-0 text-slate-500" />
              <span>डाउनलोड करें</span>
            </button>
          )}

          {onOpenQr && post.mediaType === 'photo' && post.status === 'active' && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onOpenQr(post);
              }}
              className="w-full min-h-[42px] px-3.5 py-2 text-left text-xs font-semibold flex items-center gap-2.5 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <QrCode className="w-4 h-4 shrink-0 text-[#D95D24]" />
              <span>QR कोड कार्ड</span>
            </button>
          )}

          {isVideo && (
            <>
              <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
              <button
                type="button"
                role="menuitem"
                onClick={() => setShowQualitySubmenu((v) => !v)}
                className="w-full min-h-[42px] px-3.5 py-2 text-left text-xs font-semibold flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <span className="flex items-center gap-2.5">
                  <SlidersHorizontal className="w-4 h-4 shrink-0 text-slate-500" />
                  <span>वीडियो क्वालिटी</span>
                </span>
                <span className="text-[11px] text-[#D95D24] font-bold">
                  {getVideoQualityLabel(videoQuality)}
                </span>
              </button>

              {showQualitySubmenu && (
                <div className="bg-slate-50 dark:bg-[#11141B] py-1">
                  {QUALITY_OPTIONS.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => {
                        onChangeVideoQuality?.(opt);
                        notify(`क्वालिटी सेट: ${getVideoQualityLabel(opt)}`);
                        setShowQualitySubmenu(false);
                        setOpen(false);
                      }}
                      className="w-full min-h-[36px] px-6 py-1.5 text-left text-xs flex items-center justify-between hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <span>{getVideoQualityLabel(opt)}</span>
                      {videoQuality === opt && <Check className="w-3.5 h-3.5 text-[#146C53]" />}
                    </button>
                  ))}
                </div>
              )}

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onToggleCaptions?.();
                  notify(captionsEnabled ? 'कैप्शन बंद किए गए।' : 'कैप्शन चालू किए गए।');
                  setOpen(false);
                }}
                className="w-full min-h-[42px] px-3.5 py-2 text-left text-xs font-semibold flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <span className="flex items-center gap-2.5">
                  <Subtitles className="w-4 h-4 shrink-0 text-slate-500" />
                  <span>कैप्शन</span>
                </span>
                <span
                  className={`text-[11px] font-bold ${
                    captionsEnabled ? 'text-[#146C53] dark:text-emerald-400' : 'text-slate-400'
                  }`}
                >
                  {captionsEnabled ? 'चालू' : 'बंद'}
                </span>
              </button>
            </>
          )}

          <div className="my-1 border-t border-slate-100 dark:border-slate-800" />

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              setShowInfoModal(true);
            }}
            className="w-full min-h-[42px] px-3.5 py-2 text-left text-xs font-semibold flex items-center gap-2.5 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Info className="w-4 h-4 shrink-0 text-slate-500" />
            <span>{isVideo ? 'वीडियो की जानकारी' : 'मीडिया जानकारी'}</span>
          </button>

          {allowedToEdit && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                setShowEditModal(true);
              }}
              className="w-full min-h-[42px] px-3.5 py-2 text-left text-xs font-semibold flex items-center gap-2.5 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Edit3 className="w-4 h-4 shrink-0 text-[#146C53]" />
              <span>एडिट करें</span>
            </button>
          )}

          {allowedToDelete && (
            <button
              type="button"
              role="menuitem"
              data-testid="menu-delete-action"
              onClick={() => {
                setOpen(false);
                setShowDeleteConfirm(true);
              }}
              className="w-full min-h-[42px] px-3.5 py-2 text-left text-xs font-semibold flex items-center gap-2.5 text-slate-700 dark:text-slate-200 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-600 dark:hover:text-red-400"
            >
              <Trash2 className="w-4 h-4 shrink-0 text-slate-500" />
              <span>डिलीट करें</span>
            </button>
          )}

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              if (!currentProfile) {
                onRequireAuth?.();
                return;
              }
              setShowReportModal(true);
            }}
            className="w-full min-h-[42px] px-3.5 py-2 text-left text-xs font-semibold flex items-center gap-2.5 hover:bg-amber-50 dark:hover:bg-amber-950/30 text-amber-700 dark:text-amber-400"
          >
            <Flag className="w-4 h-4 shrink-0" />
            <span>रिपोर्ट करें</span>
          </button>
        </div>
      )}

      {/* Info Modal */}
      {showInfoModal && (
        <div
          className="fixed inset-0 z-[85] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowInfoModal(false);
          }}
        >
          <div className="hs-modal-pop bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-3xl max-w-sm w-full p-5 space-y-4 shadow-2xl text-slate-900 dark:text-white">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold flex items-center gap-2">
                <Info className="w-4 h-4 text-[#D95D24]" />
                {isVideo ? 'वीडियो की जानकारी' : 'मीडिया जानकारी'}
              </h3>
              <button
                type="button"
                onClick={() => setShowInfoModal(false)}
                className="hs-btn min-h-[36px] min-w-[36px] rounded-xl flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <dl className="space-y-2.5 text-xs">
              <div className="flex justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2">
                <dt className="text-slate-500">अपलोडर</dt>
                <dd className="font-semibold text-right">{post.authorName}</dd>
              </div>
              <div className="flex justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2">
                <dt className="text-slate-500">तारीख</dt>
                <dd className="font-semibold text-right">{formatHindiDateTime(post.createdAtMs)}</dd>
              </div>
              <div className="flex justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2">
                <dt className="text-slate-500">एल्बम / श्रेणी</dt>
                <dd className="font-semibold text-right">
                  {post.album || 'सामान्य'} · {post.chhattisgarhCategory || 'सामान्य'}
                </dd>
              </div>
              <div className="flex justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2">
                <dt className="text-slate-500">फ़ाइल आकार</dt>
                <dd className="font-semibold text-right tabular-nums">
                  {post.fileSizeBytes ? formatBytes(post.fileSizeBytes) : 'सामान्य संग्रह'}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">पसंद / कमेंट / शेयर</dt>
                <dd className="font-semibold text-right tabular-nums">
                  {post.likesCount} · {post.commentsCount} · {post.sharesCount}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      )}

      {/* Report Modal */}
      {showReportModal && (
        <div
          className="fixed inset-0 z-[85] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowReportModal(false);
          }}
        >
          <div className="hs-modal-pop bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-3xl max-w-md w-full p-5 space-y-4 shadow-2xl text-slate-900 dark:text-white">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold flex items-center gap-2">
                <Flag className="w-4 h-4 text-amber-600" />
                पोस्ट रिपोर्ट करें
              </h3>
              <button
                type="button"
                onClick={() => setShowReportModal(false)}
                className="hs-btn min-h-[36px] min-w-[36px] rounded-xl flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800"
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
                  className="hs-btn min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                >
                  रद्द करें
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="hs-btn min-h-[42px] px-4 rounded-xl bg-red-600 text-white text-xs font-semibold shadow-sm"
                >
                  रिपोर्ट भेजें
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Modal (Owner / Admin) */}
      {showEditModal && (
        <div
          className="fixed inset-0 z-[85] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowEditModal(false);
          }}
        >
          <div className="hs-modal-pop bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-3xl max-w-md w-full p-5 space-y-4 shadow-2xl text-slate-900 dark:text-white">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold flex items-center gap-2">
                <Edit3 className="w-4 h-4 text-[#146C53]" />
                पोस्ट एडिट करें
              </h3>
              <button
                type="button"
                onClick={() => setShowEditModal(false)}
                className="hs-btn min-h-[36px] min-w-[36px] rounded-xl flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="space-y-3">
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 space-y-1">
                <span>कैप्शन</span>
                <textarea
                  rows={3}
                  value={editCaption}
                  onChange={(e) => setEditCaption(e.target.value)}
                  maxLength={FIELD_LIMITS.captionMax}
                  className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm"
                />
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 space-y-1">
                  <span>एल्बम</span>
                  <input
                    type="text"
                    value={editAlbum}
                    onChange={(e) => setEditAlbum(e.target.value)}
                    maxLength={60}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-xs"
                  />
                </label>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 space-y-1">
                  <span>श्रेणी</span>
                  <input
                    type="text"
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value)}
                    maxLength={60}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-xs"
                  />
                </label>
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowEditModal(false)}
                  className="hs-btn min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                >
                  रद्द करें
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="hs-btn min-h-[42px] px-4 rounded-xl bg-[#146C53] text-white text-xs font-semibold shadow-sm disabled:opacity-60"
                >
                  {busy ? 'सहेज रहे हैं...' : 'सहेजें'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Safe Share Sheet Modal */}
      {showShareSheet && (
        <ShareSheetModal
          title={isVideo ? 'वीडियो शेयर करें' : post.mediaType === 'audio' ? 'गीत शेयर करें' : 'फ़ोटो / पोस्ट शेयर करें'}
          shareText={post.caption || `हमर सुरता — ${post.authorName}`}
          shareUrl={buildPostShareLink(post.id)}
          onClose={() => setShowShareSheet(false)}
          onFeedback={notify}
        />
      )}

      {/* Safe Delete Confirmation Modal */}
      {showDeleteConfirm && (
        <ConfirmDeleteModal
          title={
            isVideo
              ? 'क्या आप वाकई इस वीडियो को डिलीट करना चाहते हैं?'
              : post.mediaType === 'audio'
                ? 'क्या आप वाकई इस गीत को डिलीट करना चाहते हैं?'
                : 'क्या आप वाकई इस फ़ोटो / पोस्ट को डिलीट करना चाहते हैं?'
          }
          itemLabel={post.caption ? post.caption.slice(0, 60) : post.authorName}
          requireDoubleConfirm={false}
          busy={busy}
          onCancel={() => setShowDeleteConfirm(false)}
          onConfirm={handleConfirmSoftDelete}
        />
      )}
    </div>
  );
};
