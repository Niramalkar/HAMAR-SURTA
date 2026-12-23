import React, { useEffect, useState } from 'react';
import { apiFetch } from '../services/api';
import type { AdmissionRequestItem, UserPublic } from '../types';
import { ShieldAlert, Send, Clock, CheckCircle2, X, RefreshCw } from 'lucide-react';

interface AdmissionGateBannerProps {
  profile: UserPublic;
  onClose?: () => void;
  onRefreshStatus?: () => void;
}

export const AdmissionGateBanner: React.FC<AdmissionGateBannerProps> = ({
  profile,
  onClose,
  onRefreshStatus,
}) => {
  const [existingReq, setExistingReq] = useState<AdmissionRequestItem | null>(null);
  const [reason, setReason] = useState('छत्तीसगढ़ी संस्कृति, श्लोक व पारिवारिक यादें साझा करने के लिए।');
  const [submitting, setSubmitting] = useState(false);
  const [sentMsg, setSentMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    apiFetch<{ request: AdmissionRequestItem | null }>('/api/admission/my-request')
      .then((res) => {
        if (res.request) {
          setExistingReq(res.request);
          if (res.request.reason) setReason(res.request.reason);
        }
      })
      .catch(() => {});

    const onStatusUpdate = (ev: Event) => {
      const detail = (ev as CustomEvent<{ uid?: string; status?: AdmissionRequestItem['status'] }>).detail;
      if (!detail || detail.uid !== profile.uid || !detail.status) return;
      setExistingReq((prev) =>
        prev
          ? { ...prev, status: detail.status!, updatedAtMs: Date.now() }
          : {
              uid: profile.uid,
              displayName: profile.displayName,
              username: profile.username,
              mobile: profile.mobile || '',
              city: profile.city || '',
              reason,
              status: detail.status!,
              permissions: profile.permissions,
              createdAtMs: Date.now(),
              updatedAtMs: Date.now(),
            }
      );
      if (detail.status === 'approved') {
        setSentMsg('बधाई हो! एडमिटर ने आपका अनुरोध स्वीकार कर लिया है।');
        onRefreshStatus?.();
      } else if (detail.status === 'rejected') {
        setErrorMsg('आपका अनुरोध अभी एडमिटर द्वारा रोका गया है। कृपया विवरण अपडेट कर पुनः प्रयास करें।');
      }
    };
    window.addEventListener('hs:admission-status-updated', onStatusUpdate);
    return () => window.removeEventListener('hs:admission-status-updated', onStatusUpdate);
  }, [profile.uid, profile.displayName, profile.username, profile.mobile, profile.city, profile.permissions, onRefreshStatus]);

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = reason.trim();
    if (!clean) return;
    setSubmitting(true);
    setErrorMsg('');
    setSentMsg('');
    try {
      const res = await apiFetch<{ request: AdmissionRequestItem }>('/api/admission/request', {
        method: 'POST',
        body: JSON.stringify({ reason: clean.slice(0, 300) }),
      });
      setExistingReq(res.request);
      setSentMsg('आपका एडमिशन अनुरोध एडमिटर को भेज दिया गया है। स्वीकृति मिलते ही गैलरी व अपलोड चालू हो जाएगा।');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'अनुरोध भेजने में समस्या हुई।');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-white dark:bg-[#171A21] border border-amber-200 dark:border-amber-900/60 rounded-2xl p-5 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950/50 text-[#D95D24] flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-bold">एडमिटर एडमिशन (स्वीकृति) आवश्यक है</h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              हमर सुरता में गोपनीयता व संस्कृति बनाए रखने के लिए नए सदस्यों को गैलरी देखने, फ़ोटो या वीडियो अपलोड करने से पहले एडमिटर से एडमिशन लेना होता है।
            </p>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="बंद करें"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {existingReq?.status === 'pending' && (
        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200 text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 shrink-0" />
            <span>आपका एडमिशन अनुरोध लंबित है। एडमिटर द्वारा स्वीकृत (Admit) होते ही प्रवेश खुल जाएगा।</span>
          </div>
          {onRefreshStatus && (
            <button
              type="button"
              onClick={onRefreshStatus}
              className="px-2.5 py-1 rounded-lg bg-amber-200/70 dark:bg-amber-900 text-xs font-semibold flex items-center gap-1 shrink-0"
            >
              <RefreshCw className="w-3 h-3" />
              जांचें
            </button>
          )}
        </div>
      )}

      {existingReq?.status === 'rejected' && (
        <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 text-xs">
          एडमिटर द्वारा आपका पिछला अनुरोध अभी रोका गया है। कृपया विवरण अपडेट कर पुनः अनुरोध भेजें।
        </div>
      )}

      {sentMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{sentMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 text-xs">
          {errorMsg}
        </div>
      )}

      <form onSubmit={handleSubmitRequest} className="space-y-2.5">
        <textarea
          rows={2}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={300}
          required
          placeholder="एडमिटर को अपना छोटा परिचय व जुड़ने का कारण लिखें..."
          className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-xs sm:text-sm"
        />
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            disabled={submitting}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-gradient-to-r from-[#D95D24] to-[#E87A2B] text-white text-xs font-semibold inline-flex items-center gap-2 hover:opacity-95 disabled:opacity-60"
          >
            <Send className="w-3.5 h-3.5" />
            {submitting
              ? 'अनुरोध भेजा जा रहा है...'
              : existingReq
                ? 'एडमिशन अनुरोध अपडेट करें'
                : 'एडमिशन के लिए आवेदन करें'}
          </button>
          {onRefreshStatus && (
            <button
              type="button"
              onClick={onRefreshStatus}
              className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              स्थिति रिफ्रेश करें
            </button>
          )}
        </div>
      </form>
    </div>
  );
};
