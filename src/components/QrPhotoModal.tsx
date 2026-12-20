import React, { useEffect, useState } from 'react';
import { apiFetch } from '../services/api';
import type { PostItem } from '../types';
import { ResolvedImg } from './ResolvedMedia';
import { resolvePlayableMediaUrl } from '../utils/cloudMediaCache';
import { X, QrCode, Download, Copy, Check, Share2, ExternalLink } from 'lucide-react';

interface QrPhotoModalProps {
  post: PostItem;
  onClose: () => void;
}

export const QrPhotoModal: React.FC<QrPhotoModalProps> = ({ post, onClose }) => {
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [shareUrl, setShareUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiFetch<{ shareUrl: string; qrDataUrl: string }>(`/api/posts/${post.id}/qr`)
      .then((res) => {
        if (!active) return;
        setShareUrl(res.shareUrl);
        setQrDataUrl(res.qrDataUrl);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'QR कोड लोड नहीं हो सका।');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [post.id]);

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      } else {
        throw new Error('clipboard_unavailable');
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = shareUrl;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } catch {
        setError('लिंक कॉपी नहीं हो सका। कृपया मैन्युअली कॉपी करें।');
      }
    }
  };

  const handleDownloadQrPhotoCard = async () => {
    if (!qrDataUrl) return;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 900;
      canvas.height = 1120;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Card background
      ctx.fillStyle = '#FAF8F5';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Header band
      ctx.fillStyle = '#D95D24';
      ctx.fillRect(0, 0, canvas.width, 96);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 34px sans-serif';
      ctx.fillText('हमर सुरता (HAMAR SURTA)', 40, 60);

      // Draw photo if photo post
      if (post.mediaType === 'photo' && post.mediaUrl) {
        const resolvedPhotoSrc = await resolvePlayableMediaUrl(post.mediaUrl);
        if (resolvedPhotoSrc) {
          const img = new Image();
          if (/^https?:\/\//i.test(resolvedPhotoSrc)) {
            img.crossOrigin = 'anonymous';
          }
          await new Promise<void>((resolve) => {
            img.onload = () => resolve();
            img.onerror = () => resolve();
            img.src = resolvedPhotoSrc;
          });
          if (img.naturalWidth > 0) {
            const maxW = 820;
            const maxH = 600;
            const scale = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight);
            const drawW = img.naturalWidth * scale;
            const drawH = img.naturalHeight * scale;
            const x = (canvas.width - drawW) / 2;
            const y = 130 + (maxH - drawH) / 2;
            ctx.fillStyle = '#11141B';
            ctx.fillRect(40, 130, maxW, maxH);
            ctx.drawImage(img, x, y, drawW, drawH);
          }
        }
      }

      // Draw QR image
      const qrImg = new Image();
      await new Promise<void>((resolve) => {
        qrImg.onload = () => resolve();
        qrImg.onerror = () => resolve();
        qrImg.src = qrDataUrl;
      });
      if (qrImg.naturalWidth > 0) {
        ctx.drawImage(qrImg, 40, 765, 290, 290);
      }

      // Caption & instructions
      ctx.fillStyle = '#11141B';
      ctx.font = 'bold 26px sans-serif';
      ctx.fillText(post.authorName.slice(0, 32), 360, 825);
      ctx.fillStyle = '#475569';
      ctx.font = '21px sans-serif';
      const line1 = (post.caption || 'हमर सुरता क्लाउड गैलरी स्मृति').slice(0, 42);
      const line2 = (post.caption || '').slice(42, 84);
      ctx.fillText(line1, 360, 875);
      if (line2) ctx.fillText(line2, 360, 910);

      ctx.fillStyle = '#146C53';
      ctx.font = 'bold 20px sans-serif';
      ctx.fillText('स्कैन करें और पूरा फुल-साइज फोटो देखें', 360, 980);

      const link = document.createElement('a');
      link.download = `hamar-surta-qr-${post.id}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } catch {
      // Fallback: download raw QR PNG
      const link = document.createElement('a');
      link.download = `hamar-surta-qr-${post.id}.png`;
      link.href = qrDataUrl;
      link.click();
    }
  };

  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(
    `हमर सुरता पर देखें: ${post.caption.slice(0, 80)} — ${shareUrl}`
  )}`;
  const facebookUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`;
  const telegramUrl = `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(
    post.caption.slice(0, 80)
  )}`;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-3xl max-w-md w-full p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <QrCode className="w-5 h-5 text-[#D95D24]" />
            <h3 className="text-base font-bold">QR कोड फोटो कार्ड व सोशल शेयर</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="बंद करें"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {loading ? (
          <p className="text-sm text-slate-500 py-8 text-center">QR कोड तैयार हो रहा है...</p>
        ) : error ? (
          <p className="text-sm text-red-500 py-6 text-center">{error}</p>
        ) : (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#11141B] border border-slate-200 dark:border-slate-800 flex flex-col items-center text-center space-y-3">
              {post.mediaType === 'photo' && post.mediaUrl && (
                <ResolvedImg
                  src={post.mediaUrl}
                  alt={post.caption || 'फोटो'}
                  className="w-full max-h-40 object-contain rounded-xl bg-black"
                />
              )}
              <img src={qrDataUrl} alt="QR Code" className="w-44 h-44 rounded-xl bg-white p-2 border border-slate-200" />
              <p className="text-xs text-slate-600 dark:text-slate-400">
                किसी भी फोन के कैमरे से स्कैन करके इस फुल-साइज याद को सीधे खोलें।
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleDownloadQrPhotoCard}
                className="min-h-[42px] px-3 py-2 rounded-xl bg-gradient-to-r from-[#D95D24] to-[#E87A2B] text-white text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <Download className="w-4 h-4" />
                QR फोटो कार्ड सेव करें
              </button>
              <button
                type="button"
                onClick={handleCopy}
                className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {copied ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                {copied ? 'लिंक कॉपी हुआ' : 'लिंक कॉपी करें'}
              </button>
            </div>

            {/* Social Media Connectors */}
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
                <Share2 className="w-3.5 h-3.5" />
                सोशल मीडिया पर शेयर करें
              </p>
              <div className="grid grid-cols-3 gap-2 text-xs font-semibold">
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[38px] px-2 rounded-xl bg-emerald-600 text-white flex items-center justify-center gap-1 hover:opacity-95"
                >
                  WhatsApp
                  <ExternalLink className="w-3 h-3" />
                </a>
                <a
                  href={facebookUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[38px] px-2 rounded-xl bg-blue-600 text-white flex items-center justify-center gap-1 hover:opacity-95"
                >
                  Facebook
                  <ExternalLink className="w-3 h-3" />
                </a>
                <a
                  href={telegramUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[38px] px-2 rounded-xl bg-sky-500 text-white flex items-center justify-center gap-1 hover:opacity-95"
                >
                  Telegram
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
