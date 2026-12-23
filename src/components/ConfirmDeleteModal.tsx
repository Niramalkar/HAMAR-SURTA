import React, { useState } from 'react';
import { AlertTriangle, Trash2, X, ShieldAlert } from 'lucide-react';

interface ConfirmDeleteModalProps {
  title?: string;
  itemLabel?: string;
  isPermanent?: boolean;
  requireDoubleConfirm?: boolean;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => Promise<void> | void;
}

export const ConfirmDeleteModal: React.FC<ConfirmDeleteModalProps> = ({
  title = 'क्या आप वाकई इस वीडियो को डिलीट करना चाहते हैं?',
  itemLabel = 'यह मीडिया',
  isPermanent = false,
  requireDoubleConfirm = false,
  busy = false,
  onCancel,
  onConfirm,
}) => {
  const [step, setStep] = useState<1 | 2>(1);

  const handlePrimaryAction = async () => {
    if (requireDoubleConfirm && step === 1) {
      setStep(2);
      return;
    }
    await onConfirm();
  };

  return (
    <div
      className="fixed inset-0 z-[95] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div className="hs-modal-pop bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-3xl max-w-sm w-full p-6 space-y-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
                step === 2 || isPermanent
                  ? 'bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400'
                  : 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400'
              }`}
            >
              {step === 2 || isPermanent ? (
                <ShieldAlert className="w-5 h-5" />
              ) : (
                <AlertTriangle className="w-5 h-5" />
              )}
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
                {step === 2 ? 'अंतिम पुष्टि करें' : title}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5">
                {step === 2 ? 'दोबारा जांचकर आगे बढ़ें' : itemLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label="बंद करें"
            className="hs-btn min-h-[38px] min-w-[38px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          {isPermanent
            ? 'यह कंटेंट स्थायी रूप से हटा दिया जाएगा और वापस नहीं लाया जा सकेगा। "नहीं, वापस जाएं" दबाने पर यह पूरी तरह सुरक्षित रहेगा।'
            : step === 1
              ? 'यदि आप "नहीं, वापस जाएं" दबाएंगे तो यह सुरक्षित रहेगा। हटाने के बाद भी आप इसे अपनी प्रोफ़ाइल के "हाल ही में हटाए गए" भाग से वापस ला (Restore) सकते हैं।'
              : 'कृपया दोबारा पुष्टि करें — "हाँ, डिलीट करें" दबाने पर यह मुख्य फ़ीड और गैलरी से हट जाएगा।'}
        </p>

        <div className="flex items-center gap-2.5 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            data-testid="cancel-delete-btn"
            className="hs-btn flex-1 min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#11141B] text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <X className="w-3.5 h-3.5 shrink-0" />
            <span>नहीं, वापस जाएं</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handlePrimaryAction}
            data-testid="confirm-delete-btn"
            className="hs-btn flex-1 min-h-[44px] px-3.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold shadow-sm flex items-center justify-center gap-1.5 disabled:opacity-60"
          >
            <Trash2 className="w-3.5 h-3.5 shrink-0" />
            <span>
              {busy
                ? 'डिलीट हो रहा है...'
                : requireDoubleConfirm && step === 1
                  ? 'आगे बढ़ें'
                  : 'हाँ, डिलीट करें'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
