import React, { useEffect, useState } from 'react';
import { apiFetch, formatBytes, uploadPublicMediaWithProgress } from '../services/api';
import { backgroundUploadManager } from '../services/backgroundUploadManager';
import { isFirebaseCloudMode } from '../services/firebaseCloudBridge';
import { isStaticHostMode } from '../services/staticHostBridge';
import {
  inferMediaKindFromUrl,
  validateMediaFileForType,
  validateMediaUrlForType,
  type StrictMediaTarget,
} from '../utils/mediaValidation';
import { FIELD_LIMITS, type MediaType, type PlaylistItem, type UserPublic } from '../types';
import { PhotoEditorModal } from './PhotoEditorModal';
import {
  X,
  Image as ImageIcon,
  Video,
  Music,
  Type,
  Sparkles,
  Upload,
  Crop,
  AlertCircle,
  Cloud,
  Link2,
} from 'lucide-react';

interface ComposerModalProps {
  profile: UserPublic;
  initialMode?: 'post' | 'story';
  initialMediaType?: MediaType;
  playlists: PlaylistItem[];
  requirePostApproval?: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

const CG_CATEGORIES = [
  'सामान्य',
  'श्लोक अउ दोहा',
  'संस्कृति',
  'त्योहार',
  'लोकगीत',
  'कलाकार',
  'छत्तीसगढ़ी बोली',
];

const ALBUMS = ['NSS शिविर 2026', 'सामान्य', 'खास यादें', 'त्योहार', 'संस्कृति', 'परिवार'];

const CHHATTISGARHI_PHRASES = [
  'जय जोहार संगवारी हो!',
  'हमर छत्तीसगढ़, सुग्घर छत्तीसगढ़ 🌾',
  'अन्नदाता माटी हमर, हरियर धान सिंगार। जय जोहार सब संगवारी, छत्तीसगढ़ हमर दुलार॥',
  'सुआ अउ ददरिया के मीठ धुन म झूमव!',
];

export const ComposerModal: React.FC<ComposerModalProps> = ({
  profile,
  initialMode = 'post',
  initialMediaType = 'photo',
  playlists,
  requirePostApproval = false,
  onClose,
  onSuccess,
}) => {
  const isAdmitter = profile.role === 'admitter';
  const [composeTarget, setComposeTarget] = useState<'post' | 'story'>(initialMode);
  const [mediaType, setMediaType] = useState<MediaType>(initialMediaType);
  const [caption, setCaption] = useState('');
  const [cgCategory, setCgCategory] = useState('सामान्य');
  const [album, setAlbum] = useState('खास यादें');
  const [playlist, setPlaylist] = useState(playlists[0]?.title || 'सुआ अउ ददरिया');
  const [isCloudGallery, setIsCloudGallery] = useState(true);

  const [rawFile, setRawFile] = useState<File | null>(null);
  const [editedBlob, setEditedBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [detectedStoryKind, setDetectedStoryKind] = useState<'photo' | 'video'>('photo');
  const [mediaUrlInput, setMediaUrlInput] = useState('');
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [showPhotoEditor, setShowPhotoEditor] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [error, setError] = useState('');
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  const activeStrictTarget: StrictMediaTarget =
    composeTarget === 'story'
      ? 'story_media'
      : mediaType === 'video'
        ? 'video'
        : mediaType === 'audio'
          ? 'audio'
          : 'photo';

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;

    const validation = validateMediaFileForType(activeStrictTarget, f);
    if (!validation.ok) {
      e.target.value = '';
      setRawFile(null);
      setEditedBlob(null);
      setPreviewUrl('');
      setDetectedStoryKind('photo');
      setShowPhotoEditor(false);
      setError(validation.error);
      return;
    }

    setError('');
    setRawFile(f);
    setEditedBlob(null);
    setDetectedStoryKind(validation.detectedKind === 'video' ? 'video' : 'photo');
    const url = URL.createObjectURL(f);
    setPreviewUrl(url);

    if (validation.detectedKind === 'photo') {
      setShowPhotoEditor(true);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setUploadPct(0);

    const trimmedExternalUrl = mediaUrlInput.trim();
    const hasValidExternalUrl = /^https?:\/\/.+/i.test(trimmedExternalUrl);
    if (trimmedExternalUrl && !hasValidExternalUrl) {
      setError('कृपया मान्य https:// या http:// मीडिया लिंक दर्ज करें।');
      return;
    }
    if (trimmedExternalUrl.length > 1000) {
      setError('मीडिया लिंक 1000 अक्षरों से कम होना चाहिए।');
      return;
    }

    if (composeTarget === 'story') {
      if (!rawFile && !editedBlob && !hasValidExternalUrl) {
        setError('स्टोरी के लिए कृपया फ़ोटो/वीडियो चुनें या पब्लिक मीडिया लिंक दर्ज करें।');
        return;
      }
      let resolvedStoryKind: 'photo' | 'video' = 'photo';
      if (rawFile) {
        const fileCheck = validateMediaFileForType('story_media', rawFile);
        if (!fileCheck.ok) {
          setError(fileCheck.error);
          return;
        }
        resolvedStoryKind = fileCheck.detectedKind === 'video' ? 'video' : 'photo';
      } else if (!editedBlob && hasValidExternalUrl) {
        const urlCheck = validateMediaUrlForType('story_media', trimmedExternalUrl);
        if (!urlCheck.ok) {
          setError(urlCheck.error);
          return;
        }
        resolvedStoryKind = inferMediaKindFromUrl(trimmedExternalUrl) === 'video' ? 'video' : 'photo';
      }
      const storyMediaType = editedBlob ? 'photo' : resolvedStoryKind;
      setSubmitting(true);
      try {
        let storyUrl = trimmedExternalUrl;
        if (editedBlob || rawFile) {
          const mediaToUpload = editedBlob || rawFile!;
          const extName = editedBlob ? 'story.jpg' : rawFile?.name || 'story.jpg';
          const uploaded = await uploadPublicMediaWithProgress(mediaToUpload, extName, (pct) => setUploadPct(pct));
          storyUrl = uploaded.url;
        }
        await apiFetch('/api/stories', {
          method: 'POST',
          body: JSON.stringify({
            mediaType: storyMediaType,
            mediaUrl: storyUrl,
            caption: caption.trim().slice(0, FIELD_LIMITS.storyCaptionMax),
          }),
        });
        onSuccess();
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'स्टोरी अपलोड नहीं हो सकी।');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const cleanCaption = caption.trim();
    if (mediaType === 'text' && !cleanCaption) {
      setError('कृपया पोस्ट का विवरण या श्लोक लिखें।');
      return;
    }
    if (mediaType !== 'text' && !rawFile && !editedBlob && !hasValidExternalUrl) {
      setError('कृपया अपलोड करने के लिए फ़ाइल चुनें या मीडिया लिंक (URL) दर्ज करें।');
      return;
    }

    if (mediaType !== 'text') {
      if (rawFile) {
        const fileCheck = validateMediaFileForType(activeStrictTarget, rawFile);
        if (!fileCheck.ok) {
          setError(fileCheck.error);
          return;
        }
      } else if (!editedBlob && hasValidExternalUrl) {
        const urlCheck = validateMediaUrlForType(mediaType, trimmedExternalUrl);
        if (!urlCheck.ok) {
          setError(urlCheck.error);
          return;
        }
      }
    }

    if (mediaType === 'video' && rawFile && !editedBlob) {
      const enqueued = backgroundUploadManager.enqueueVideoPostUpload({
        file: rawFile,
        caption: cleanCaption.slice(0, FIELD_LIMITS.captionMax),
        album,
        chhattisgarhCategory: cgCategory,
        isCloudGallery: true,
        onPublished: onSuccess,
      });
      if (!enqueued.ok) {
        setError(enqueued.error);
        return;
      }
      onClose();
      return;
    }

    setSubmitting(true);
    try {
      let mediaUrl = '';
      let coverUrl = '';
      let fileSizeBytes = 0;

      if (mediaType !== 'text') {
        if (editedBlob || rawFile) {
          const mediaToUpload = editedBlob || rawFile!;
          const extName = editedBlob ? 'photo.jpg' : rawFile?.name || 'upload.bin';
          const uploaded = await uploadPublicMediaWithProgress(mediaToUpload, extName, (pct) => setUploadPct(pct));
          mediaUrl = uploaded.url;
          fileSizeBytes = uploaded.size || mediaToUpload.size || 0;
        } else {
          mediaUrl = trimmedExternalUrl;
        }
      }
      if (mediaType === 'audio' && coverFile) {
        const coverCheck = validateMediaFileForType('photo', coverFile);
        if (!coverCheck.ok) {
          setError(coverCheck.error);
          setSubmitting(false);
          return;
        }
        const uploadedCover = await uploadPublicMediaWithProgress(coverFile, coverFile.name);
        coverUrl = uploadedCover.url;
      } else if (mediaType === 'audio') {
        coverUrl = './src/assets/images/cg_folk_music_1797066206089.jpg';
      }

      await apiFetch('/api/posts', {
        method: 'POST',
        body: JSON.stringify({
          mediaType,
          mediaUrl,
          coverUrl,
          caption: cleanCaption.slice(0, FIELD_LIMITS.captionMax),
          album: mediaType === 'photo' || mediaType === 'video' ? album : '',
          playlist: mediaType === 'audio' ? playlist : '',
          chhattisgarhCategory: cgCategory,
          isCloudGallery: mediaType === 'photo' ? isCloudGallery : mediaType !== 'text',
          fileSizeBytes,
        }),
      });

      onSuccess();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'पोस्ट प्रकाशित करने में समस्या आई।');
    } finally {
      setSubmitting(false);
    }
  };

  const selectedSize = editedBlob?.size || rawFile?.size || 0;

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
        <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-3xl max-w-xl w-full overflow-hidden shadow-xl flex flex-col max-h-[90vh]">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-lg font-bold">
              {composeTarget === 'story' ? '24 घंटे की स्टोरी जोड़ें' : 'नई पोस्ट साझा करें'}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="बंद करें"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-4">
            {!isAdmitter && requirePostApproval && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-900 dark:text-amber-200">
                नोट: आपकी पोस्ट अपलोड होने के बाद एडमिटर की स्वीकृति (Approval) मिलते ही सभी सदस्यों को दिखेगी।
              </div>
            )}

            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
              <button
                type="button"
                onClick={() => {
                  setComposeTarget('post');
                  setError('');
                }}
                className={`flex-1 min-h-[40px] text-xs font-semibold rounded-lg transition-colors ${
                  composeTarget === 'post'
                    ? 'bg-white dark:bg-[#171A21] text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                नई पोस्ट
              </button>
              <button
                type="button"
                onClick={() => {
                  setComposeTarget('story');
                  setError('');
                  if (mediaType === 'audio' || mediaType === 'text') {
                    setMediaType('photo');
                    setRawFile(null);
                    setEditedBlob(null);
                    setPreviewUrl('');
                    setMediaUrlInput('');
                  }
                }}
                className={`flex-1 min-h-[40px] text-xs font-semibold rounded-lg transition-colors ${
                  composeTarget === 'story'
                    ? 'bg-white dark:bg-[#171A21] text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                24 घंटे की स्टोरी
              </button>
            </div>

            {composeTarget === 'post' && (
              <div className="grid grid-cols-4 gap-2">
                {[
                  { id: 'photo' as MediaType, label: 'फ़ोटो', icon: ImageIcon },
                  { id: 'video' as MediaType, label: 'वीडियो', icon: Video },
                  { id: 'audio' as MediaType, label: 'गाना/ऑडियो', icon: Music },
                  { id: 'text' as MediaType, label: 'श्लोक/बोली', icon: Type },
                ].map((item) => {
                  const Icon = item.icon;
                  const active = mediaType === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setMediaType(item.id);
                        setRawFile(null);
                        setEditedBlob(null);
                        setPreviewUrl('');
                        setMediaUrlInput('');
                        setCoverFile(null);
                        setError('');
                      }}
                      className={`min-h-[44px] px-2 py-2 rounded-xl border text-xs font-medium flex flex-col sm:flex-row items-center justify-center gap-1.5 transition-colors ${
                        active
                          ? 'border-[#D95D24] bg-[#D95D24]/10 text-[#D95D24] dark:text-[#F59E0B]'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {!isOnline && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900 text-amber-900 dark:text-amber-200 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <span>इंटरनेट कनेक्शन बंद है। नेटवर्क जुड़ने पर नीचे "प्रकाशित करें" दबाकर दोबारा अपलोड करें।</span>
              </div>
            )}

            {error && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-xs space-y-2">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{error}</span>
                </div>
                <button
                  type="submit"
                  disabled={submitting || !isOnline}
                  className="min-h-[34px] px-3 py-1 rounded-lg bg-red-600 text-white text-[11px] font-semibold disabled:opacity-60"
                >
                  पुनः अपलोड करें (Retry)
                </button>
              </div>
            )}

            {(composeTarget === 'story' || mediaType !== 'text') && (
              <div className="space-y-3">
                <label className="block border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-5 text-center cursor-pointer hover:border-[#D95D24] transition-colors">
                  <input
                    key={`${composeTarget}-${mediaType}`}
                    type="file"
                    accept={
                      composeTarget === 'story'
                        ? '.jpg,.jpeg,.png,.webp,.gif,.mp4,.webm,.mov,image/*,video/*'
                        : mediaType === 'photo'
                          ? '.jpg,.jpeg,.png,.webp,.gif,.bmp,.avif,image/*'
                          : mediaType === 'video'
                            ? '.mp4,.webm,.mov,.mkv,.m4v,video/*'
                            : '.mp3,.wav,.ogg,.m4a,.aac,.flac,audio/*'
                    }
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <div className="flex flex-col items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
                    <Upload className="w-6 h-6 text-[#D95D24]" />
                    <span className="font-medium text-slate-900 dark:text-white">
                      {rawFile ? rawFile.name : 'फ़ाइल चुनने के लिए यहाँ क्लिक करें'}
                    </span>
                    <span className="text-xs">
                      {composeTarget === 'story'
                        ? 'केवल फ़ोटो या वीडियो चुनें'
                        : mediaType === 'photo'
                          ? 'केवल फ़ोटो (JPG, PNG, WEBP, GIF) चुनें — वीडियो यहाँ मान्य नहीं है'
                          : mediaType === 'video'
                            ? 'केवल वीडियो (MP4, WEBM, MOV) चुनें'
                            : 'केवल ऑडियो/गाना (MP3, WAV, M4A) चुनें'}
                      {selectedSize > 0 ? ` · ${formatBytes(selectedSize)}` : ''}
                    </span>
                  </div>
                </label>

                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                  {isFirebaseCloudMode()
                    ? mediaType === 'video'
                      ? 'स्थायी क्लाउड बचत: वीडियो बैकग्राउंड में अपलोड होते हैं (आप ऐप चलाते रह सकते हैं)। 50 MB से बड़े वीडियो (1 GB तक) के लिए Firebase Storage सक्रिय होना आवश्यक है।'
                      : 'स्थायी क्लाउड बचत: 50 MB तक के फ़ोटो व ऑडियो क्लाउड डेटाबेस में हमेशा के लिए सहेजे जाते हैं।'
                    : isStaticHostMode()
                      ? 'लोकल ब्राउज़र बचत: अपलोड किए गए फ़ोटो/वीडियो आपके इस ब्राउज़र स्टोरेज में सुरक्षित सहेजे जाएंगे।'
                      : 'सर्वर स्टोरेज बचत: अपलोड इस सर्वर पर सुरक्षित रूप से सहेजे जाएंगे।'}
                </p>

                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => setShowUrlInput((v) => !v)}
                    className="text-xs font-semibold text-[#146C53] dark:text-emerald-400 flex items-center gap-1.5 hover:underline"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>
                      {showUrlInput
                        ? 'लिंक बॉक्स छुपाएं'
                        : mediaType === 'photo' && composeTarget === 'post'
                          ? 'या पब्लिक फ़ोटो लिंक (URL) से जोड़ें'
                          : mediaType === 'video' && composeTarget === 'post'
                            ? 'या पब्लिक वीडियो लिंक (URL) से जोड़ें'
                            : mediaType === 'audio' && composeTarget === 'post'
                              ? 'या पब्लिक ऑडियो लिंक (URL) से जोड़ें'
                              : 'या मीडिया लिंक (URL) से जोड़ें'}
                    </span>
                  </button>
                  {showUrlInput && (
                    <input
                      type="url"
                      value={mediaUrlInput}
                      onChange={(e) => {
                        const nextVal = e.target.value;
                        setMediaUrlInput(nextVal);
                        const trimmed = nextVal.trim();
                        if (/^https?:\/\/.+/i.test(trimmed)) {
                          const urlCheck = validateMediaUrlForType(
                            composeTarget === 'story' ? 'story_media' : mediaType,
                            trimmed
                          );
                          if (!urlCheck.ok) {
                            setError(urlCheck.error);
                            if (!rawFile) setPreviewUrl('');
                            return;
                          }
                          setError('');
                          if (!rawFile) {
                            setDetectedStoryKind(
                              inferMediaKindFromUrl(trimmed) === 'video' ? 'video' : 'photo'
                            );
                            setPreviewUrl(trimmed);
                          }
                        } else if (!rawFile) {
                          setPreviewUrl('');
                        }
                      }}
                      placeholder={
                        mediaType === 'photo' && composeTarget === 'post'
                          ? 'https://... (केवल पब्लिक इमेज JPG/PNG/WEBP लिंक)'
                          : mediaType === 'video'
                            ? 'https://... (केवल MP4/WEBM वीडियो लिंक)'
                            : 'https://... (पब्लिक मीडिया लिंक)'
                      }
                      className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-xs focus:outline-none focus:ring-2 focus:ring-[#D95D24]"
                    />
                  )}
                </div>

                {previewUrl && (mediaType === 'photo' || (composeTarget === 'story' && detectedStoryKind !== 'video')) && (
                  <div className="relative rounded-2xl overflow-hidden bg-slate-950">
                    <img src={previewUrl} alt="पूर्वावलोकन" className="w-full max-h-64 object-contain" />
                    {rawFile && (
                      <button
                        type="button"
                        onClick={() => setShowPhotoEditor(true)}
                        className="absolute bottom-3 right-3 px-3 py-1.5 rounded-xl bg-black/75 text-white text-xs font-medium flex items-center gap-1.5 hover:bg-black"
                      >
                        <Crop className="w-3.5 h-3.5" />
                        क्रॉप / एडिट
                      </button>
                    )}
                  </div>
                )}

                {previewUrl && (mediaType === 'video' || (composeTarget === 'story' && detectedStoryKind === 'video')) && (
                  <video src={previewUrl} controls className="w-full max-h-64 rounded-2xl bg-black" />
                )}

                {previewUrl && mediaType === 'audio' && composeTarget === 'post' && (
                  <div className="space-y-3 p-4 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    <audio src={previewUrl} controls className="w-full" />
                    <label className="block text-xs text-slate-600 dark:text-slate-400">
                      गाने का कवर फोटो (वैकल्पिक):
                      <input
                        type="file"
                        accept=".jpg,.jpeg,.png,.webp,image/*"
                        onChange={(e) => {
                          const cf = e.target.files?.[0];
                          if (!cf) {
                            setCoverFile(null);
                            return;
                          }
                          const check = validateMediaFileForType('photo', cf);
                          if (!check.ok) {
                            e.target.value = '';
                            setCoverFile(null);
                            setError(check.error);
                            return;
                          }
                          setError('');
                          setCoverFile(cf);
                        }}
                        className="mt-1.5 block w-full text-xs"
                      />
                    </label>
                  </div>
                )}
              </div>
            )}

            <div className="space-y-2">
              <textarea
                rows={3}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                maxLength={composeTarget === 'story' ? FIELD_LIMITS.storyCaptionMax : FIELD_LIMITS.captionMax}
                placeholder={
                  composeTarget === 'story'
                    ? 'स्टोरी के लिए छोटा कैप्शन लिखें...'
                    : 'अपनी सुरता, श्लोक, विचार या #हैशटैग लिखें...'
                }
                className="w-full p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm focus:outline-none focus:ring-2 focus:ring-[#D95D24]"
              />
              {composeTarget === 'post' && (
                <div className="flex flex-wrap gap-1.5">
                  {CHHATTISGARHI_PHRASES.map((phrase) => (
                    <button
                      key={phrase}
                      type="button"
                      onClick={() => setCaption((c) => (c ? `${c} ${phrase}` : phrase))}
                      className="text-xs px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
                    >
                      + {phrase}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {composeTarget === 'post' && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-400 space-y-1">
                    <span>छत्तीसगढ़ विशेष श्रेणी</span>
                    <select
                      value={cgCategory}
                      onChange={(e) => setCgCategory(e.target.value)}
                      className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm text-slate-900 dark:text-white"
                    >
                      {CG_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </label>

                  {(mediaType === 'photo' || mediaType === 'video') && (
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-400 space-y-1">
                      <span>गैलरी एल्बम</span>
                      <select
                        value={album}
                        onChange={(e) => setAlbum(e.target.value)}
                        className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm text-slate-900 dark:text-white"
                      >
                        {ALBUMS.map((a) => (
                          <option key={a} value={a}>
                            {a}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  {mediaType === 'audio' && (
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-400 space-y-1">
                      <span>गाने की प्लेलिस्ट</span>
                      <select
                        value={playlist}
                        onChange={(e) => setPlaylist(e.target.value)}
                        className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm text-slate-900 dark:text-white"
                      >
                        {(playlists.length > 0
                          ? playlists.map((p) => p.title)
                          : ['सुआ अउ ददरिया', 'करमा अउ पंथी', 'लोकगीत', 'भक्ति']
                        ).map((title) => (
                          <option key={title} value={title}>
                            {title}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>

                {mediaType === 'photo' && (
                  <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isCloudGallery}
                      onChange={(e) => setIsCloudGallery(e.target.checked)}
                      className="w-4 h-4 accent-[#146C53]"
                    />
                    <Cloud className="w-4 h-4 text-[#146C53]" />
                    <span>क्लाउड गैलरी में फुल-साइज सुरक्षित रखें (QR कोड सहित)</span>
                  </label>
                )}
              </div>
            )}

            {submitting && uploadPct > 0 && (
              <div className="space-y-1">
                <div className="flex justify-between text-xs text-slate-500">
                  <span>अपलोड हो रहा है...</span>
                  <span className="tabular-nums font-semibold">{uploadPct}%</span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-[#D95D24] to-[#146C53] transition-all"
                    style={{ width: `${uploadPct}%` }}
                  />
                </div>
              </div>
            )}

            <div className="pt-2 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                रद्द करें
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#D95D24] to-[#E87A2B] text-white text-sm font-semibold flex items-center gap-2 hover:opacity-95 disabled:opacity-60"
              >
                <Sparkles className="w-4 h-4" />
                {submitting ? 'अपलोड हो रहा है...' : 'प्रकाशित करें'}
              </button>
            </div>
          </form>
        </div>
      </div>

      {showPhotoEditor && rawFile && (
        <PhotoEditorModal
          file={rawFile}
          onCancel={() => setShowPhotoEditor(false)}
          onSave={(blob, preview) => {
            setEditedBlob(blob);
            setPreviewUrl(preview);
            setShowPhotoEditor(false);
          }}
        />
      )}
    </>
  );
};
