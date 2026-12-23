import React, { useEffect, useState } from 'react';
import {
  apiFetch,
  getAuthToken,
  makeId,
  uploadPrivateMediaWithProgress,
} from '../services/api';
import { validateMediaFileForType } from '../utils/mediaValidation';
import { parseVirtualMediaRef } from '../utils/cloudMedia';
import { resolvePlayableMediaUrl } from '../utils/cloudMediaCache';
import { FIELD_LIMITS, type PrivateMediaItem, type UserPublic } from '../types';
import { Lock, Upload, Shield, Trash2, Users, EyeOff, AlertCircle, MoreVertical, Info, ArrowLeft } from 'lucide-react';
import { AdmissionGateBanner } from './AdmissionGateBanner';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';

interface PrivateVaultViewProps {
  currentProfile: UserPublic;
  users: UserPublic[];
  isAdmin?: boolean;
  onRefreshStatus?: () => void;
  onBackHome?: () => void;
}

const PrivateMediaPreview: React.FC<{ item: PrivateMediaItem; isOwner: boolean }> = ({
  item,
  isOwner,
}) => {
  const [blobUrl, setBlobUrl] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    setErr('');
    if (!item.mediaUrl) {
      setBlobUrl('');
      return;
    }
    if (item.mediaUrl.startsWith('data:') || item.mediaUrl.startsWith('blob:')) {
      setBlobUrl(item.mediaUrl);
      return;
    }

    let active = true;
    let createdUrl = '';

    if (parseVirtualMediaRef(item.mediaUrl)) {
      setBlobUrl('');
      resolvePlayableMediaUrl(item.mediaUrl)
        .then((url) => {
          if (active) setBlobUrl(url);
        })
        .catch((e) => {
          if (active) setErr(e instanceof Error ? e.message : 'एक्सेस अस्वीकृत या मीडिया उपलब्ध नहीं है।');
        });
      return () => {
        active = false;
      };
    }

    setBlobUrl('');
    const token = getAuthToken();
    const headers: HeadersInit = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;

    fetch(item.mediaUrl, { headers })
      .then(async (resp) => {
        if (!resp.ok) {
          throw new Error('एक्सेस अस्वीकृत या मीडिया उपलब्ध नहीं है।');
        }
        return resp.blob();
      })
      .then((blob) => {
        createdUrl = URL.createObjectURL(blob);
        if (active) setBlobUrl(createdUrl);
      })
      .catch((e) => {
        if (active) setErr(e instanceof Error ? e.message : 'एक्सेस अस्वीकृत');
      });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [item.mediaUrl]);

  if (err) {
    return (
      <div className="aspect-[4/3] bg-slate-100 dark:bg-slate-900 flex items-center justify-center p-4 text-xs text-red-500 text-center">
        {err}
      </div>
    );
  }
  if (!blobUrl) {
    return (
      <div className="aspect-[4/3] bg-slate-100 dark:bg-slate-900 flex items-center justify-center text-xs text-slate-500">
        सुरक्षित मीडिया लोड हो रहा है...
      </div>
    );
  }

  return (
    <div
      className="relative aspect-[4/3] bg-black overflow-hidden select-none"
      onContextMenu={(e) => {
        if (!isOwner) e.preventDefault();
      }}
    >
      {item.mediaType === 'video' ? (
        <video
          src={blobUrl}
          controls
          controlsList={isOwner ? undefined : 'nodownload'}
          disablePictureInPicture={!isOwner}
          className="w-full h-full object-contain"
        />
      ) : (
        <img
          src={blobUrl}
          alt={item.title}
          draggable={false}
          className="w-full h-full object-cover pointer-events-none"
        />
      )}
      {!isOwner && (
        <div className="absolute top-2 left-2 px-2 py-1 rounded-lg bg-black/70 text-white text-[11px] flex items-center gap-1">
          <EyeOff className="w-3 h-3" />
          डाउनलोड प्रतिबंधित
        </div>
      )}
    </div>
  );
};

export const PrivateVaultView: React.FC<PrivateVaultViewProps> = ({
  currentProfile,
  users,
  isAdmin = false,
  onRefreshStatus,
  onBackHome,
}) => {
  const canUseVault = Boolean(
    isAdmin || (currentProfile.isApproved && currentProfile.permissions?.canUsePrivateVault !== false)
  );
  const canUpload = Boolean(
    isAdmin || (canUseVault && currentProfile.permissions?.canUploadPhotos)
  );
  const [myItems, setMyItems] = useState<PrivateMediaItem[]>([]);
  const [sharedItems, setSharedItems] = useState<PrivateMediaItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [title, setTitle] = useState('');
  const [caption, setCaption] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState('');

  const [manageItem, setManageItem] = useState<PrivateMediaItem | null>(null);
  const [selectedUids, setSelectedUids] = useState<string[]>([]);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PrivateMediaItem | null>(null);
  const [deletingId, setDeletingId] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [infoItem, setInfoItem] = useState<PrivateMediaItem | null>(null);

  const loadPrivateMedia = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ myItems: PrivateMediaItem[]; sharedItems: PrivateMediaItem[] }>(
        '/api/private-media'
      );
      setMyItems(res.myItems || []);
      setSharedItems(res.sharedItems || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'प्राइवेट गैलरी लोड नहीं हो सकी।');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPrivateMedia();
  }, [currentProfile.uid]);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!canUpload) {
      setError('प्राइवेट मीडिया अपलोड करने के लिए एडमिटर एडमिशन आवश्यक है।');
      return;
    }
    if (!file) {
      setError('कृपया फ़ोटो या वीडियो चुनें।');
      return;
    }
    const fileCheck = validateMediaFileForType('story_media', file);
    if (!fileCheck.ok) {
      setError('प्राइवेट गैलरी में केवल फ़ोटो या वीडियो ही अपलोड किया जा सकता है।');
      return;
    }
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('कृपया शीर्षक लिखें।');
      return;
    }
    const mediaId = makeId('prv');
    setUploading(true);
    setUploadProgress(0);
    try {
      await uploadPrivateMediaWithProgress(
        file,
        mediaId,
        cleanTitle.slice(0, FIELD_LIMITS.privateTitleMax),
        caption.trim().slice(0, FIELD_LIMITS.privateCaptionMax),
        file.name,
        (pct) => setUploadProgress(pct)
      );
      setTitle('');
      setCaption('');
      setFile(null);
      await loadPrivateMedia();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'प्राइवेट अपलोड असफल रहा।');
    } finally {
      setUploading(false);
    }
  };

  const handleSavePermissions = async () => {
    if (!manageItem) return;
    try {
      await apiFetch(`/api/private-media/${manageItem.id}/permissions`, {
        method: 'PATCH',
        body: JSON.stringify({
          allowedViewerUids: selectedUids.slice(0, FIELD_LIMITS.maxPrivateViewers),
        }),
      });
      setManageItem(null);
      await loadPrivateMedia();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'अनुमति अपडेट नहीं हो सकी।');
    }
  };

  const handleConfirmDeletePrivate = async () => {
    if (!deleteTarget) return;
    const isOwner = deleteTarget.ownerId === currentProfile.uid;
    if (!isAdmin && !isOwner) {
      setError('केवल एडमिन या सामग्री स्वामी (Owner) ही इसे डिलीट कर सकते हैं।');
      setDeleteTarget(null);
      return;
    }
    setDeletingId(true);
    try {
      await apiFetch(`/api/private-media/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      setSuccessMsg('निजी सामग्री सफलतापूर्वक डिलीट हो गई!');
      setTimeout(() => setSuccessMsg(''), 3000);
      await loadPrivateMedia();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'हटाया नहीं जा सका।');
    } finally {
      setDeletingId(false);
    }
  };

  const otherUsers = users.filter((u) => u.uid !== currentProfile.uid && !u.isBlocked);

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2.5">
        {onBackHome && (
          <button
            type="button"
            onClick={onBackHome}
            data-testid="private-back-home-btn"
            className="hs-btn min-h-[34px] px-3 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
            <span>होम पर वापस जाएं</span>
          </button>
        )}
        <div className="flex items-center gap-2 text-[#146C53] dark:text-emerald-400">
          <Shield className="w-5 h-5" />
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">सुरक्षित प्राइवेट गैलरी</h2>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          निजी फोटो और वीडियो सर्वर-साइड एक्सेस नियंत्रण द्वारा सुरक्षित हैं। केवल आपकी अनुमति से चुने गए यूजर ही इन्हें देख सकेंगे और अन्य यूजर डाउनलोड या डिलीट नहीं कर पाएंगे।
        </p>
      </div>

      {!canUpload ? (
        <AdmissionGateBanner profile={currentProfile} onRefreshStatus={onRefreshStatus} />
      ) : (
        <form
          onSubmit={handleUpload}
          className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4"
        >
          <h3 className="text-base font-semibold flex items-center gap-2">
            <Lock className="w-4 h-4 text-[#D95D24]" />
            निजी फोटो / वीडियो सहेजें
          </h3>

          {error && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={FIELD_LIMITS.privateTitleMax}
              required
              placeholder="निजी याद का शीर्षक"
              className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm"
            />
            <input
              type="file"
              accept=".jpg,.jpeg,.png,.webp,.gif,.mp4,.webm,.mov,image/*,video/*"
              onChange={(e) => {
                const chosen = e.target.files?.[0] || null;
                if (chosen) {
                  const check = validateMediaFileForType('story_media', chosen);
                  if (!check.ok) {
                    e.target.value = '';
                    setFile(null);
                    setError('प्राइवेट गैलरी में केवल फ़ोटो या वीडियो ही अपलोड किया जा सकता है।');
                    return;
                  }
                }
                setError('');
                setFile(chosen);
              }}
              className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-xs"
            />
          </div>

          <input
            type="text"
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            maxLength={FIELD_LIMITS.privateCaptionMax}
            placeholder="विवरण (वैकल्पिक)"
            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm"
          />

          {uploading && (
            <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-[#146C53] transition-all"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          )}

          <button
            type="submit"
            disabled={uploading}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#146C53] text-white text-sm font-semibold flex items-center gap-2 hover:opacity-95 disabled:opacity-60"
          >
            <Upload className="w-4 h-4" />
            {uploading ? `सुरक्षित अपलोड (${uploadProgress}%)...` : 'प्राइवेट वॉल्ट में सहेजें'}
          </button>
        </form>
      )}

      {/* Success Feedback */}
      {successMsg && (
        <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200 text-xs font-semibold">
          {successMsg}
        </div>
      )}

      {/* Owner's Private Media */}
      <div className="space-y-3">
        <h3 className="text-base font-bold">मेरी निजी फ़ोटो व वीडियो ({myItems.length})</h3>
        {loading ? (
          <p className="text-sm text-slate-500">लोड हो रहा है...</p>
        ) : myItems.length === 0 ? (
          <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center text-sm text-slate-500">
            आपकी प्राइवेट गैलरी अभी खाली है।
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {myItems.map((item) => (
              <div
                key={item.id}
                className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col"
              >
                <PrivateMediaPreview item={item} isOwner={true} />
                <div className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">{item.title}</p>
                      {item.caption && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">{item.caption}</p>
                      )}
                    </div>
                    <div className="relative shrink-0">
                      <button
                        type="button"
                        aria-label="अधिक विकल्प"
                        onClick={() => setOpenMenuId((cur) => (cur === item.id ? null : item.id))}
                        className="hs-btn min-h-[38px] min-w-[38px] rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
                      >
                        <MoreVertical className="w-5 h-5" />
                      </button>

                      {openMenuId === item.id && (
                        <div
                          role="menu"
                          className="hs-modal-pop absolute right-0 top-full mt-1.5 w-52 z-40 bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl py-1.5 overflow-hidden text-xs font-semibold"
                        >
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setOpenMenuId(null);
                              setManageItem(item);
                              setSelectedUids(item.allowedViewerUids || []);
                            }}
                            className="w-full min-h-[40px] px-3.5 py-2 text-left flex items-center gap-2.5 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <Users className="w-4 h-4 text-[#146C53]" />
                            <span>अनुमति प्रबंधित करें</span>
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setOpenMenuId(null);
                              setInfoItem(item);
                            }}
                            className="w-full min-h-[40px] px-3.5 py-2 text-left flex items-center gap-2.5 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <Info className="w-4 h-4 text-slate-500" />
                            <span>विवरण देखें</span>
                          </button>
                          {(isAdmin || item.ownerId === currentProfile.uid) && (
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setOpenMenuId(null);
                                setDeleteTarget(item);
                              }}
                              className="w-full min-h-[40px] px-3.5 py-2 text-left flex items-center gap-2.5 text-slate-700 dark:text-slate-200 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-600 dark:hover:text-red-400"
                            >
                              <Trash2 className="w-4 h-4 text-slate-500" />
                              <span>डिलीट करें</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                    <span className="text-xs text-slate-500 tabular-nums">
                      अनुमति प्राप्त यूजर: {item.allowedViewerUids.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setManageItem(item);
                        setSelectedUids(item.allowedViewerUids || []);
                      }}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-200 dark:hover:bg-slate-700"
                    >
                      <Users className="w-3.5 h-3.5" />
                      अनुमति प्रबंधित करें
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Shared with Current User */}
      {sharedItems.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-base font-bold">मेरे साथ साझा की गई निजी यादें ({sharedItems.length})</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {sharedItems.map((item) => (
              <div
                key={item.id}
                className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col"
              >
                <PrivateMediaPreview item={item} isOwner={false} />
                <div className="p-4">
                  <p className="text-sm font-semibold">{item.title}</p>
                  <p className="text-xs text-slate-500">मालिक: {item.ownerName}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Manage Access Modal */}
      {manageItem && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-5 space-y-4">
            <h3 className="text-base font-bold">देखने की अनुमति चुनें — {manageItem.title}</h3>
            <p className="text-xs text-slate-500">
              केवल चुने गए सदस्य ही इस फ़ाइल को देख सकेंगे (डाउनलोड बंद रहेगा)।
            </p>
            <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {otherUsers.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">कोई अन्य यूजर उपलब्ध नहीं है।</p>
              ) : (
                otherUsers.map((u) => {
                  const checked = selectedUids.includes(u.uid);
                  return (
                    <label
                      key={u.uid}
                      className="py-2.5 flex items-center justify-between gap-2 cursor-pointer text-sm"
                    >
                      <span>
                        {u.displayName} <span className="text-xs text-slate-500">@{u.username}</span>
                      </span>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedUids((prev) =>
                              prev.includes(u.uid)
                                ? prev
                                : [...prev, u.uid].slice(0, FIELD_LIMITS.maxPrivateViewers)
                            );
                          } else {
                            setSelectedUids((prev) => prev.filter((id) => id !== u.uid));
                          }
                        }}
                        className="w-4 h-4 accent-[#146C53]"
                      />
                    </label>
                  );
                })
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setManageItem(null)}
                className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium"
              >
                रद्द करें
              </button>
              <button
                type="button"
                onClick={handleSavePermissions}
                className="min-h-[42px] px-4 rounded-xl bg-[#146C53] text-white text-xs font-semibold"
              >
                अनुमति सहेजें
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Private Item Info Modal */}
      {infoItem && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setInfoItem(null);
          }}
        >
          <div className="hs-modal-pop bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl max-w-sm w-full p-5 space-y-3">
            <h3 className="text-base font-bold">{infoItem.title}</h3>
            {infoItem.caption && (
              <p className="text-xs text-slate-600 dark:text-slate-300">{infoItem.caption}</p>
            )}
            <p className="text-xs text-slate-500">
              स्वामी: {infoItem.ownerName} · अनुमति प्राप्त सदस्य: {infoItem.allowedViewerUids.length}
            </p>
            <button
              type="button"
              onClick={() => setInfoItem(null)}
              className="hs-btn w-full min-h-[40px] rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold"
            >
              बंद करें
            </button>
          </div>
        </div>
      )}

      {/* Safe Delete Confirmation Popup for Private Media */}
      {deleteTarget && (
        <ConfirmDeleteModal
          title={
            deleteTarget.mediaType === 'video'
              ? 'क्या आप वाकई इस निजी वीडियो को डिलीट करना चाहते हैं?'
              : 'क्या आप वाकई इस निजी फ़ोटो को डिलीट करना चाहते हैं?'
          }
          itemLabel={deleteTarget.title}
          isPermanent={true}
          requireDoubleConfirm={false}
          busy={deletingId}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={handleConfirmDeletePrivate}
        />
      )}
    </div>
  );
};
