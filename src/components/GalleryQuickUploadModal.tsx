import React, { useEffect, useRef, useState } from 'react';
import {
  apiFetch,
  formatBytes,
  uploadPublicMediaWithProgress,
} from '../services/api';
import { isFirebaseCloudMode } from '../services/firebaseCloudBridge';
import { isStaticHostMode } from '../services/staticHostBridge';
import { validateMediaFileForType } from '../utils/mediaValidation';
import { NSS_ALBUM_NAME } from '../utils/nssGallerySeed';
import { FIELD_LIMITS, type UserPublic } from '../types';
import {
  X,
  Upload,
  Image as ImageIcon,
  Video,
  Trash2,
  AlertCircle,
  CheckCircle2,
  Cloud,
  RefreshCw,
} from 'lucide-react';

interface QueuedMediaItem {
  id: string;
  file: File;
  kind: 'photo' | 'video';
  previewUrl: string;
  status: 'ready' | 'uploading' | 'done' | 'error';
  progress: number;
  error?: string;
}

interface GalleryQuickUploadModalProps {
  profile: UserPublic;
  defaultAlbum?: string;
  albums: string[];
  onClose: () => void;
  onUploaded: () => void;
}

export const GalleryQuickUploadModal: React.FC<GalleryQuickUploadModalProps> = ({
  profile,
  defaultAlbum = NSS_ALBUM_NAME,
  albums,
  onClose,
  onUploaded,
}) => {
  const [queue, setQueue] = useState<QueuedMediaItem[]>([]);
  const [album, setAlbum] = useState(defaultAlbum);
  const [caption, setCaption] = useState('');
  const [isCloudGallery, setIsCloudGallery] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [summaryMsg, setSummaryMsg] = useState('');
  const cancelRequestedRef = useRef(false);

  useEffect(() => {
    return () => {
      queue.forEach((item) => {
        if (item.previewUrl.startsWith('blob:')) {
          URL.revokeObjectURL(item.previewUrl);
        }
      });
    };
    // Cleanup only on unmount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const canUploadPhotos =
    profile.role === 'admitter' || Boolean(profile.isApproved && profile.permissions?.canUploadPhotos);
  const canUploadVideos =
    profile.role === 'admitter' ||
    Boolean(profile.isApproved && profile.permissions?.canUploadVideoAudio);

  const handleFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files || []);
    e.target.value = '';
    if (fileList.length === 0) return;

    setError('');
    setSummaryMsg('');
    const rejected: string[] = [];
    const duplicates: string[] = [];
    const existingKeys = new Set(
      queue.map((item) => `${item.file.name}::${item.file.size}::${item.file.lastModified}`)
    );
    const added: QueuedMediaItem[] = [];

    for (const f of fileList) {
      const fp = `${f.name}::${f.size}::${f.lastModified}`;
      if (existingKeys.has(fp)) {
        duplicates.push(f.name);
        continue;
      }
      const check = validateMediaFileForType('story_media', f);
      if (!check.ok) {
        rejected.push(`${f.name}: केवल फ़ोटो या वीडियो चुनें।`);
        continue;
      }
      if (check.detectedKind === 'photo' && !canUploadPhotos) {
        rejected.push(`${f.name}: फ़ोटो अपलोड अनुमति आवश्यक है।`);
        continue;
      }
      if (check.detectedKind === 'video' && !canUploadVideos) {
        rejected.push(`${f.name}: वीडियो अपलोड अनुमति आवश्यक है।`);
        continue;
      }
      existingKeys.add(fp);
      added.push({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        file: f,
        kind: check.detectedKind === 'video' ? 'video' : 'photo',
        previewUrl: URL.createObjectURL(f),
        status: 'ready',
        progress: 0,
      });
    }

    const notices: string[] = [];
    if (rejected.length > 0) {
      notices.push(rejected.slice(0, 3).join(' '));
    }
    if (duplicates.length > 0) {
      notices.push(`${duplicates.length} डुप्लिकेट फ़ाइल पहले से सूची में हैं, उन्हें दोबारा नहीं जोड़ा गया।`);
    }
    if (notices.length > 0) {
      setError(notices.join(' '));
    }
    if (added.length > 0) {
      setQueue((prev) => [...prev, ...added]);
    }
  };

  const removeItem = (id: string) => {
    setQueue((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target?.previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((item) => item.id !== id);
    });
  };

  const retrySingleItem = async (item: QueuedMediaItem) => {
    if (uploading) return;
    setError('');
    setSummaryMsg('');
    setUploading(true);
    setQueue((prev) =>
      prev.map((q) => (q.id === item.id ? { ...q, status: 'uploading', progress: 5, error: undefined } : q))
    );
    try {
      const uploaded = await uploadPublicMediaWithProgress(
        item.file,
        item.file.name,
        (pct) => {
          setQueue((prev) =>
            prev.map((q) => (q.id === item.id ? { ...q, progress: pct } : q))
          );
        },
        'media'
      );
      const defaultCaption =
        item.kind === 'video' ? `${album} — वीडियो याद` : `${album} — फ़ोटो याद`;
      const finalCaption = (caption.trim() || defaultCaption).slice(0, FIELD_LIMITS.captionMax);
      await apiFetch('/api/posts', {
        method: 'POST',
        body: JSON.stringify({
          mediaType: item.kind,
          mediaUrl: uploaded.url,
          coverUrl: '',
          caption: finalCaption,
          album,
          playlist: '',
          chhattisgarhCategory: 'संस्कृति',
          isCloudGallery: item.kind === 'photo' ? isCloudGallery : true,
          fileSizeBytes: uploaded.size || item.file.size || 0,
        }),
      });
      setQueue((prev) =>
        prev.map((q) => (q.id === item.id ? { ...q, status: 'done', progress: 100 } : q))
      );
      setSummaryMsg(`${item.file.name} सफलतापूर्वक अपलोड हो गई!`);
      onUploaded();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'अपलोड असफल रहा।';
      setQueue((prev) =>
        prev.map((q) => (q.id === item.id ? { ...q, status: 'error', error: msg } : q))
      );
      setError(msg);
    } finally {
      setUploading(false);
    }
  };

  const handleUploadAll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (queue.length === 0) {
      setError('कृपया कम से कम एक फ़ोटो या वीडियो चुनें।');
      return;
    }

    cancelRequestedRef.current = false;
    setError('');
    setSummaryMsg('');
    setUploading(true);
    let successCount = 0;
    let failCount = 0;
    let cancelled = false;

    for (const item of queue) {
      if (cancelRequestedRef.current) {
        cancelled = true;
        break;
      }
      if (item.status === 'done') {
        successCount += 1;
        continue;
      }
      setQueue((prev) =>
        prev.map((q) => (q.id === item.id ? { ...q, status: 'uploading', progress: 5, error: undefined } : q))
      );
      try {
        const uploaded = await uploadPublicMediaWithProgress(
          item.file,
          item.file.name,
          (pct) => {
            setQueue((prev) =>
              prev.map((q) => (q.id === item.id ? { ...q, progress: pct } : q))
            );
          },
          'media'
        );

        const defaultCaption =
          item.kind === 'video'
            ? `${album} — वीडियो याद #${successCount + 1}`
            : `${album} — फ़ोटो याद #${successCount + 1}`;
        const finalCaption = (caption.trim() || defaultCaption).slice(0, FIELD_LIMITS.captionMax);

        await apiFetch('/api/posts', {
          method: 'POST',
          body: JSON.stringify({
            mediaType: item.kind,
            mediaUrl: uploaded.url,
            coverUrl: '',
            caption: finalCaption,
            album,
            playlist: '',
            chhattisgarhCategory: 'संस्कृति',
            isCloudGallery: item.kind === 'photo' ? isCloudGallery : true,
            fileSizeBytes: uploaded.size || item.file.size || 0,
          }),
        });

        successCount += 1;
        setQueue((prev) =>
          prev.map((q) => (q.id === item.id ? { ...q, status: 'done', progress: 100 } : q))
        );
      } catch (err) {
        failCount += 1;
        const msg = err instanceof Error ? err.message : 'अपलोड असफल रहा।';
        setQueue((prev) =>
          prev.map((q) => (q.id === item.id ? { ...q, status: 'error', error: msg } : q))
        );
      }
    }

    setUploading(false);
    if (successCount > 0) {
      onUploaded();
    }
    if (cancelled) {
      setSummaryMsg(`अपलोड रोका गया — ${successCount} फ़ाइलें सुरक्षित हो गईं।`);
    } else if (failCount === 0 && successCount > 0) {
      setSummaryMsg(`${successCount} फ़ाइलें गैलरी में सफलतापूर्वक अपलोड हो गईं!`);
      setTimeout(() => {
        onClose();
      }, 650);
    } else if (successCount > 0 && failCount > 0) {
      setSummaryMsg(`${successCount} अपलोड हुईं, ${failCount} फ़ाइलें असफल रहीं।`);
    } else {
      setError('कोई भी फ़ाइल अपलोड नहीं हो सकी। कृपया पुनः प्रयास करें।');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="गैलरी में फ़ोटो व वीडियो जोड़ें"
    >
      <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-3xl max-w-2xl w-full overflow-hidden shadow-xl flex flex-col max-h-[90vh]">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              गैलरी में फ़ोटो / वीडियो जोड़ें
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              एक साथ कई फ़ोटो और वीडियो चुनकर सीधे गैलरी में अपलोड करें।
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={uploading}
            aria-label="बंद करें"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleUploadAll} className="p-6 overflow-y-auto space-y-4">
          <label className="block border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-6 text-center cursor-pointer hover:border-[#D95D24] transition-colors bg-slate-50/70 dark:bg-[#11141B]/70">
            <input
              type="file"
              multiple
              disabled={uploading}
              accept=".jpg,.jpeg,.png,.webp,.gif,.bmp,.avif,.mp4,.webm,.mov,.mkv,.m4v,image/*,video/*"
              onChange={handleFilesSelected}
              className="hidden"
            />
            <div className="flex flex-col items-center gap-2">
              <div className="w-12 h-12 rounded-2xl bg-[#D95D24]/10 text-[#D95D24] flex items-center justify-center">
                <Upload className="w-6 h-6" />
              </div>
              <span className="text-sm font-semibold text-slate-900 dark:text-white">
                फ़ोटो या वीडियो चुनने के लिए यहाँ क्लिक करें
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                JPG, PNG, WEBP, GIF फ़ोटो और MP4, WEBM, MOV वीडियो — एक साथ कई फ़ाइलें चुन सकते हैं
              </span>
            </div>
          </label>

          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
            {isFirebaseCloudMode()
              ? 'स्थायी क्लाउड बचत: 50 MB तक की फ़ोटो व वीडियो Firebase डेटाबेस में हमेशा के लिए सेव होती हैं और हर फ़ोन व GitHub लिंक पर दिखती हैं।'
              : isStaticHostMode()
                ? 'लोकल ब्राउज़र बचत: सभी फ़ोन पर दिखाने के लिए Google से क्लाउड लॉगिन करें।'
                : 'सर्वर स्टोरेज बचत: सभी फ़ोन व GitHub लिंक पर हमेशा के लिए सेव रखने के लिए Google से क्लाउड लॉगिन करें।'}
          </p>

          {error && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-xs flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {summaryMsg && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200 text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{summaryMsg}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-xs font-semibold text-slate-600 dark:text-slate-400 space-y-1">
              <span>एल्बम चुनें</span>
              <select
                value={album}
                disabled={uploading}
                onChange={(e) => setAlbum(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm text-slate-900 dark:text-white"
              >
                {albums.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </label>

            <label className="text-xs font-semibold text-slate-600 dark:text-slate-400 space-y-1">
              <span>कैप्शन / विवरण (वैकल्पिक)</span>
              <input
                type="text"
                value={caption}
                disabled={uploading}
                maxLength={FIELD_LIMITS.captionMax}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="उदा: NSS शिविर की नई यादें..."
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm text-slate-900 dark:text-white"
              />
            </label>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={isCloudGallery}
              disabled={uploading}
              onChange={(e) => setIsCloudGallery(e.target.checked)}
              className="w-4 h-4 accent-[#146C53]"
            />
            <Cloud className="w-4 h-4 text-[#146C53]" />
            <span>क्लाउड फुल-साइज गैलरी में भी सुरक्षित रखें</span>
          </label>

          {queue.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-400">
                <span className="tabular-nums">चुनी गई फ़ाइलें ({queue.length})</span>
                {!uploading && (
                  <button
                    type="button"
                    onClick={() => {
                      queue.forEach((item) => {
                        if (item.previewUrl.startsWith('blob:')) URL.revokeObjectURL(item.previewUrl);
                      });
                      setQueue([]);
                    }}
                    className="text-red-600 hover:underline"
                  >
                    सभी हटाएं
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-60 overflow-y-auto pr-1">
                {queue.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center gap-3 p-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#11141B]"
                  >
                    <div className="w-14 h-14 rounded-lg overflow-hidden bg-slate-900 shrink-0 relative flex items-center justify-center">
                      {item.kind === 'photo' ? (
                        <img
                          src={item.previewUrl}
                          alt={item.file.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Video className="w-6 h-6 text-white/90" />
                      )}
                      <span className="absolute bottom-0.5 right-0.5 p-0.5 rounded bg-black/70 text-white">
                        {item.kind === 'photo' ? (
                          <ImageIcon className="w-3 h-3" />
                        ) : (
                          <Video className="w-3 h-3" />
                        )}
                      </span>
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-xs font-semibold truncate text-slate-900 dark:text-white">
                        {item.file.name}
                      </p>
                      <p className="text-[11px] text-slate-500 flex items-center gap-2">
                        <span>{item.kind === 'video' ? 'वीडियो' : 'फ़ोटो'}</span>
                        <span className="tabular-nums">{formatBytes(item.file.size)}</span>
                      </p>
                      {item.status === 'uploading' && (
                        <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full bg-[#D95D24] transition-all"
                            style={{ width: `${item.progress}%` }}
                          />
                        </div>
                      )}
                      {item.status === 'done' && (
                        <p className="text-[11px] font-semibold text-[#146C53] dark:text-emerald-400 flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /> अपलोड हुआ
                        </p>
                      )}
                      {item.status === 'error' && (
                        <div className="space-y-1">
                          <p className="text-[11px] text-red-600 line-clamp-2">{item.error}</p>
                          <button
                            type="button"
                            disabled={uploading}
                            onClick={() => void retrySingleItem(item)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#D95D24] text-white text-[10px] font-semibold hover:opacity-95 disabled:opacity-50"
                          >
                            <RefreshCw className="w-3 h-3" />
                            पुनः प्रयास
                          </button>
                        </div>
                      )}
                    </div>

                    {!uploading && item.status !== 'done' && (
                      <button
                        type="button"
                        onClick={() => removeItem(item.id)}
                        aria-label={`${item.file.name} हटाएं`}
                        className="p-2 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            {uploading ? (
              <button
                type="button"
                onClick={() => {
                  cancelRequestedRef.current = true;
                  setSummaryMsg('मौजूदा फ़ाइल के बाद अपलोड रोका जा रहा है...');
                }}
                className="min-h-[44px] px-4 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-xs font-semibold hover:bg-red-100"
              >
                अपलोड रद्द करें
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                बंद करें
              </button>
            )}
            <button
              type="submit"
              disabled={uploading || queue.length === 0}
              className="min-h-[44px] px-5 rounded-xl bg-gradient-to-r from-[#D95D24] to-[#E87A2B] text-white text-sm font-semibold flex items-center gap-2 hover:opacity-95 disabled:opacity-50"
            >
              <Upload className="w-4 h-4" />
              {uploading ? 'अपलोड हो रहा है...' : `सभी अपलोड करें (${queue.length})`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
