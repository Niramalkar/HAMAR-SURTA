import React, { useState } from 'react';
import {
  DEFAULT_GALLERY_PIN,
  sanitizePinInput,
  verifyGalleryPin,
} from '../utils/galleryPin';
import {
  Lock,
  Unlock,
  Delete,
  Eye,
  EyeOff,
  AlertCircle,
  ArrowLeft,
  ShieldCheck,
  Images,
} from 'lucide-react';

interface GalleryPinLockProps {
  title: string;
  itemCount: number;
  cloudOnly?: boolean;
  onUnlock: () => void;
  onBackHome?: () => void;
}

const KEYPAD_DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

export const GalleryPinLock: React.FC<GalleryPinLockProps> = ({
  title,
  itemCount,
  cloudOnly = false,
  onUnlock,
  onBackHome,
}) => {
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState('');
  const [shaking, setShaking] = useState(false);

  const attemptUnlock = (candidate: string) => {
    const check = verifyGalleryPin(candidate);
    if (!check.ok) {
      setError(check.error);
      setShaking(true);
      setTimeout(() => setShaking(false), 360);
      return;
    }
    setError('');
    setPin('');
    onUnlock();
  };

  const handleDigit = (digit: string) => {
    if (pin.length >= 8) return;
    const next = sanitizePinInput(`${pin}${digit}`);
    setPin(next);
    setError('');
  };

  const handleBackspace = () => {
    setPin((prev) => prev.slice(0, -1));
    setError('');
  };

  const handleClear = () => {
    setPin('');
    setError('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    attemptUnlock(pin);
  };

  return (
    <section
      aria-label="गैलरी PIN लॉक"
      className="bg-white/95 dark:bg-[#171A21]/95 backdrop-blur-md border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-8 shadow-sm max-w-md mx-auto"
    >
      {onBackHome && (
        <div className="mb-3 flex items-center justify-start">
          <button
            type="button"
            onClick={onBackHome}
            data-testid="pinlock-back-home-btn"
            className="hs-btn min-h-[38px] px-3 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>होम पर वापस जाएं</span>
          </button>
        </div>
      )}
      <div className="text-center space-y-2.5 mb-6">
        <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-[#D95D24]/15 to-[#146C53]/15 border border-[#D95D24]/25 flex items-center justify-center mx-auto text-[#D95D24]">
          <Lock className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">{title}</h2>
        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          यह {cloudOnly ? 'क्लाउड ' : ''}फ़ोटो व वीडियो गैलरी PIN से सुरक्षित है। देखने और नई फ़ोटो/वीडियो जोड़ने के लिए PIN दर्ज करें।
        </p>
        <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#146C53] dark:text-emerald-400 pt-1">
          <Images className="w-4 h-4" />
          <span className="tabular-nums">{itemCount} फ़ोटो व वीडियो सुरक्षित</span>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div
          className={`space-y-2 transition-transform ${
            shaking ? 'translate-x-1.5' : ''
          }`}
        >
          <label
            htmlFor="gallery-pin-input"
            className="block text-xs font-semibold text-slate-600 dark:text-slate-400 text-center"
          >
            गैलरी PIN दर्ज करें
          </label>
          <div className="relative">
            <input
              id="gallery-pin-input"
              type={showPin ? 'text' : 'password'}
              inputMode="numeric"
              autoComplete="off"
              maxLength={8}
              value={pin}
              onChange={(e) => {
                setPin(sanitizePinInput(e.target.value));
                setError('');
              }}
              placeholder="PIN लिखें"
              aria-describedby={error ? 'gallery-pin-error' : undefined}
              className="w-full min-h-[52px] px-12 py-2.5 text-center text-2xl font-bold tracking-[0.45em] placeholder:tracking-normal placeholder:text-sm placeholder:font-medium placeholder:text-slate-400 rounded-2xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-[#D95D24]"
            />
            <button
              type="button"
              onClick={() => setShowPin((v) => !v)}
              aria-label={showPin ? 'PIN छुपाएं' : 'PIN दिखाएं'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800"
            >
              {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          <div className="flex items-center justify-center gap-2 pt-1" aria-hidden="true">
            {Array.from({ length: Math.max(DEFAULT_GALLERY_PIN.length, pin.length) }).map((_, idx) => {
              const filled = idx < pin.length;
              return (
                <span
                  key={idx}
                  className={`w-3 h-3 rounded-full transition-colors ${
                    filled ? 'bg-[#D95D24]' : 'bg-slate-200 dark:bg-slate-700'
                  }`}
                />
              );
            })}
          </div>
        </div>

        {error && (
          <div
            id="gallery-pin-error"
            role="alert"
            className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-xs flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="grid grid-cols-3 gap-2.5" aria-label="अंक कीपैड">
          {KEYPAD_DIGITS.map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => handleDigit(digit)}
              aria-label={`अंक ${digit}`}
              className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-lg font-bold tabular-nums text-slate-900 dark:text-white hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-95 transition"
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            onClick={handleClear}
            className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-95 transition"
          >
            साफ़ करें
          </button>
          <button
            type="button"
            onClick={() => handleDigit('0')}
            aria-label="अंक 0"
            className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-lg font-bold tabular-nums text-slate-900 dark:text-white hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-95 transition"
          >
            0
          </button>
          <button
            type="button"
            onClick={handleBackspace}
            aria-label="पिछला अंक हटाएं"
            className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-slate-700 dark:text-slate-300 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-95 transition"
          >
            <Delete className="w-5 h-5" />
          </button>
        </div>

        <button
          type="submit"
          className="w-full min-h-[48px] px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#D95D24] to-[#E87A2B] text-white text-sm font-bold flex items-center justify-center gap-2 hover:opacity-95 active:scale-[0.99] transition"
        >
          <Unlock className="w-4 h-4" />
          गैलरी खोलें
        </button>

        <div className="pt-1 flex items-center justify-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          <ShieldCheck className="w-3.5 h-3.5 text-[#146C53]" />
          <span>खुलने के बाद आप कभी भी नई फ़ोटो व वीडियो जोड़ सकते हैं।</span>
        </div>
      </form>
    </section>
  );
};
