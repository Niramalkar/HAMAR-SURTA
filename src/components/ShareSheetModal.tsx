import React, { useState } from 'react';
import {
  Check,
  Copy,
  Instagram,
  MessageCircle,
  Share2,
  X,
  ExternalLink,
} from 'lucide-react';

interface ShareSheetModalProps {
  title: string;
  shareText: string;
  shareUrl: string;
  onClose: () => void;
  onFeedback?: (msg: string) => void;
}

export const ShareSheetModal: React.FC<ShareSheetModalProps> = ({
  title,
  shareText,
  shareUrl,
  onClose,
  onFeedback,
}) => {
  const [copiedKey, setCopiedKey] = useState<'link' | 'instagram' | null>(null);

  const fullText = `${shareText}\n${shareUrl}`.trim();
  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(fullText)}`;
  const facebookHref = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}&quote=${encodeURIComponent(shareText)}`;

  const copyText = async (text: string, key: 'link' | 'instagram', msg: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', 'true');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedKey(key);
    onFeedback?.(msg);
    setTimeout(() => setCopiedKey(null), 2200);
  };

  const handleNativeShare = async () => {
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({ title, text: shareText, url: shareUrl });
        onFeedback?.('सफलतापूर्वक शेयर किया गया!');
        onClose();
      } catch {
        // User dismissed share sheet
      }
      return;
    }
    await copyText(fullText, 'link', 'शेयर लिंक कॉपी हो गया — किसी भी ऐप में पेस्ट करें!');
  };

  return (
    <div
      className="fixed inset-0 z-[95] bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="शेयर विकल्प"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="hs-modal-pop bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-3xl max-w-md w-full p-5 pb-7 sm:pb-5 space-y-4 shadow-2xl text-slate-900 dark:text-white">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold flex items-center gap-2">
              <Share2 className="w-4 h-4 text-[#D95D24]" />
              {title}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              अपनी पसंद के ऐप में साझा करें या लिंक कॉपी करें
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="बंद करें"
            className="hs-btn min-h-[38px] min-w-[38px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <a
            href={whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => onFeedback?.('WhatsApp शेयर खुल रहा है...')}
            className="hs-btn min-h-[48px] px-3.5 py-2.5 rounded-2xl bg-[#25D366]/12 hover:bg-[#25D366]/20 border border-[#25D366]/25 text-[#128C7E] dark:text-[#25D366] text-xs font-bold flex items-center justify-center gap-2"
          >
            <MessageCircle className="w-4 h-4 shrink-0" />
            <span>WhatsApp</span>
          </a>

          <a
            href={facebookHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => onFeedback?.('Facebook शेयर खुल रहा है...')}
            className="hs-btn min-h-[48px] px-3.5 py-2.5 rounded-2xl bg-[#1877F2]/12 hover:bg-[#1877F2]/20 border border-[#1877F2]/25 text-[#1877F2] dark:text-[#60A5FA] text-xs font-bold flex items-center justify-center gap-2"
          >
            <ExternalLink className="w-4 h-4 shrink-0" />
            <span>Facebook</span>
          </a>

          <button
            type="button"
            onClick={() =>
              void copyText(
                fullText,
                'instagram',
                'Instagram Story/DM के लिए लिंक कॉपी हो गया!'
              )
            }
            className="hs-btn min-h-[48px] px-3.5 py-2.5 rounded-2xl bg-gradient-to-r from-[#833AB4]/12 via-[#FD1D1D]/12 to-[#FCB045]/12 hover:opacity-90 border border-pink-500/25 text-pink-700 dark:text-pink-300 text-xs font-bold flex items-center justify-center gap-2"
          >
            {copiedKey === 'instagram' ? (
              <Check className="w-4 h-4 shrink-0 text-emerald-600" />
            ) : (
              <Instagram className="w-4 h-4 shrink-0" />
            )}
            <span>{copiedKey === 'instagram' ? 'कॉपी हो गया!' : 'Instagram लिंक'}</span>
          </button>

          <button
            type="button"
            onClick={handleNativeShare}
            className="hs-btn min-h-[48px] px-3.5 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold flex items-center justify-center gap-2"
          >
            <Share2 className="w-4 h-4 shrink-0 text-[#D95D24]" />
            <span>अन्य Apps</span>
          </button>
        </div>

        <div className="flex items-center gap-2 p-2 rounded-2xl bg-slate-50 dark:bg-[#11141B] border border-slate-200 dark:border-slate-800">
          <input
            type="text"
            readOnly
            value={shareUrl}
            aria-label="शेयर लिंक"
            className="flex-1 min-w-0 bg-transparent px-2 text-xs text-slate-600 dark:text-slate-300 outline-none truncate"
          />
          <button
            type="button"
            onClick={() => void copyText(shareUrl, 'link', 'लिंक कॉपी हो गया!')}
            className="hs-btn min-h-[38px] px-3.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold flex items-center gap-1.5 shrink-0"
          >
            {copiedKey === 'link' ? (
              <>
                <Check className="w-3.5 h-3.5" />
                कॉपी हो गया
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                कॉपी करें
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
