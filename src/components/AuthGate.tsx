import React, { useEffect, useRef, useState } from 'react';
import type { ConfirmationResult } from 'firebase/auth';
import { BrandLogo } from './BrandLogo';
import { apiFetch, setAuthToken } from '../services/api';
import {
  checkEmailVerificationCloud,
  clearPendingSignupAvatar,
  getFirebaseAuthorizedDomainsConsoleUrl,
  getFirebaseSignInProvidersConsoleUrl,
  registerWithEmailCloud,
  resendVerificationEmailCloud,
  sendPasswordResetCloud,
  sendPhoneOtpCloud,
  signInWithEmailCloud,
  signInWithGoogleCloud,
  verifyPhoneOtpCloud,
} from '../services/firebaseCloudBridge';
import { isStaticHostMode } from '../services/staticHostBridge';
import { resolveBackgroundPresentation } from '../utils/accessControl';
import { formatFirebaseAuthError, isEmailIdentifier } from '../utils/authHelpers';
import { useResolvedMediaUrl } from '../hooks/useResolvedMediaUrl';
import { ResolvedImg } from './ResolvedMedia';
import {
  FIELD_LIMITS,
  MOBILE_PATTERN,
  USERNAME_PATTERN,
  type AppSettings,
  type UserPublic,
} from '../types';
import {
  ShieldCheck,
  Lock,
  User as UserIcon,
  Phone,
  AtSign,
  MapPin,
  Sun,
  Moon,
  ArrowRight,
  AlertCircle,
  FileText,
  Sparkles,
  Cloud,
  Music,
  Mail,
  Eye,
  EyeOff,
  CheckCircle2,
  RefreshCw,
  Camera,
  ChevronDown,
  ChevronUp,
  Smartphone,
} from 'lucide-react';

interface AuthGateProps {
  theme: 'light' | 'dark';
  appSettings: AppSettings;
  onToggleTheme: () => void;
  onAuthenticated: (user: UserPublic) => void;
}

const RECAPTCHA_CONTAINER_ID = 'hs-recaptcha-container';

export const AuthGate: React.FC<AuthGateProps> = ({
  theme,
  appSettings,
  onToggleTheme,
  onAuthenticated,
}) => {
  // Primary unified Firebase Cloud Auth tab
  const [cloudTab, setCloudTab] = useState<'login' | 'signup' | 'phone' | 'reset'>('login');

  // Firebase Email / Signup fields
  const [cloudEmail, setCloudEmail] = useState('');
  const [cloudPassword, setCloudPassword] = useState('');
  const [cloudDisplayName, setCloudDisplayName] = useState('');
  const [cloudPhone, setCloudPhone] = useState('');
  const [cloudCity, setCloudCity] = useState('रायपुर');
  const [cloudReason, setCloudReason] = useState(
    'छत्तीसगढ़ी संस्कृति, श्लोक व पारिवारिक यादें साझा करने हेतु एडमिशन अनुरोध।'
  );
  const [cloudIsArtist, setCloudIsArtist] = useState(false);
  const [cloudAvatarFile, setCloudAvatarFile] = useState<File | null>(null);
  const [cloudAvatarPreview, setCloudAvatarPreview] = useState('');
  const [showCloudPassword, setShowCloudPassword] = useState(false);
  const [pendingVerifyEmail, setPendingVerifyEmail] = useState('');
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  // Firebase Phone OTP fields
  const [otpPhone, setOtpPhone] = useState('');
  const [otpDisplayName, setOtpDisplayName] = useState('');
  const [otpCity, setOtpCity] = useState('रायपुर');
  const [otpCode, setOtpCode] = useState('');
  const [otpConfirmation, setOtpConfirmation] = useState<ConfirmationResult | null>(null);

  // Collapsed legacy local login section
  const [showLegacyLocal, setShowLegacyLocal] = useState(false);
  const [legacyMode, setLegacyMode] = useState<'login' | 'request' | 'admitter'>('login');
  const [identifier, setIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [mobile, setMobile] = useState('');
  const [city, setCity] = useState('रायपुर');
  const [password, setPassword] = useState('');
  const [showSignupPassword, setShowSignupPassword] = useState(false);
  const [reason, setReason] = useState(
    'छत्तीसगढ़ी संस्कृति, श्लोक व पारिवारिक यादें साझा करने हेतु एडमिशन अनुरोध।'
  );
  const [isArtist, setIsArtist] = useState(false);

  const [admitterClaimed, setAdmitterClaimed] = useState<boolean | null>(null);
  const [admitterAvatar, setAdmitterAvatar] = useState('');
  const [admitterNameHint, setAdmitterNameHint] = useState('हमर सुरता एडमिटर');
  const [admitterMobile, setAdmitterMobile] = useState('');
  const [admitterPassword, setAdmitterPassword] = useState('');
  const [showAdmitterPassword, setShowAdmitterPassword] = useState(false);
  const [admitterDisplayName, setAdmitterDisplayName] = useState('हमर सुरता एडमिटर');

  const [loading, setLoading] = useState(false);
  const [cloudLoading, setCloudLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [unauthorizedDomain, setUnauthorizedDomain] = useState('');
  const [providerDisabled, setProviderDisabled] = useState(false);

  const clearFeedback = () => {
    setError('');
    setNotice('');
    setUnauthorizedDomain('');
    setProviderDisabled(false);
  };

  const applyFirebaseError = (err: unknown, fallbackEmail = '') => {
    const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';
    const formatted = formatFirebaseAuthError(err, currentHost);
    setError(formatted.message);
    setUnauthorizedDomain(formatted.isUnauthorizedDomain ? currentHost || 'this-domain' : '');
    setProviderDisabled(formatted.isProviderDisabled);
    if (formatted.needsVerification && fallbackEmail) {
      setPendingVerifyEmail(fallbackEmail);
    }
  };

  useEffect(() => {
    apiFetch<{ claimed: boolean; admitterName: string; admitterAvatar: string }>(
      '/api/auth/admitter-status'
    )
      .then((res) => {
        setAdmitterClaimed(res.claimed);
        setAdmitterNameHint(res.admitterName || 'हमर सुरता एडमिटर');
        setAdmitterAvatar(res.admitterAvatar || '');
      })
      .catch(() => {
        setAdmitterClaimed(isStaticHostMode() ? false : true);
      });
  }, []);

  useEffect(() => {
    return () => {
      if (cloudAvatarPreview) {
        URL.revokeObjectURL(cloudAvatarPreview);
      }
      clearPendingSignupAvatar();
    };
  }, [cloudAvatarPreview]);

  const handleAvatarPicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('कृपया प्रोफ़ाइल फ़ोटो के लिए केवल इमेज फ़ाइल (JPG/PNG/WebP) चुनें।');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('प्रोफ़ाइल फ़ोटो 10 MB से छोटी होनी चाहिए।');
      return;
    }
    if (cloudAvatarPreview) {
      URL.revokeObjectURL(cloudAvatarPreview);
    }
    setCloudAvatarFile(file);
    setCloudAvatarPreview(URL.createObjectURL(file));
    setError('');
  };

  const handleGoogleCloudLogin = async () => {
    clearFeedback();
    setCloudLoading(true);
    try {
      const user = await signInWithGoogleCloud();
      setPendingVerifyEmail('');
      onAuthenticated(user);
    } catch (err) {
      applyFirebaseError(err);
    } finally {
      setCloudLoading(false);
    }
  };

  const handleCloudEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const cleanEmail = cloudEmail.trim().toLowerCase();
    if (!isEmailIdentifier(cleanEmail)) {
      setError('कृपया सही ईमेल पता दर्ज करें (उदा. name@gmail.com)।');
      return;
    }

    if (cloudTab === 'reset') {
      setCloudLoading(true);
      try {
        await sendPasswordResetCloud(cleanEmail);
        setNotice(
          `${cleanEmail} पर पासवर्ड रीसेट लिंक भेज दिया गया है। कृपया ईमेल (या Spam फ़ोल्डर) देखकर नया पासवर्ड सेट करें।`
        );
      } catch (err) {
        applyFirebaseError(err);
      } finally {
        setCloudLoading(false);
      }
      return;
    }

    if (cloudPassword.length < 6) {
      setError('पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।');
      return;
    }

    if (cloudTab === 'signup') {
      if (!appSettings.allowRegistrations) {
        setError('एडमिटर द्वारा नए पंजीकरण अभी अस्थायी रूप से बंद किए गए हैं।');
        return;
      }
      if (!cloudDisplayName.trim()) {
        setError('कृपया अपना पूरा नाम दर्ज करें।');
        return;
      }
      const cleanPhone = cloudPhone.trim();
      if (cleanPhone && !MOBILE_PATTERN.test(cleanPhone.replace(/[\s-]/g, ''))) {
        setError('कृपया सही मोबाइल नंबर दर्ज करें (या इसे खाली छोड़ दें)।');
        return;
      }
      setCloudLoading(true);
      try {
        const res = await registerWithEmailCloud({
          displayName: cloudDisplayName.trim(),
          email: cleanEmail,
          password: cloudPassword,
          phone: cleanPhone,
          city: cloudCity.trim() || 'छत्तीसगढ़',
          isArtist: cloudIsArtist,
          reason: cloudReason.trim(),
          avatarFile: cloudAvatarFile,
        });
        setPendingVerifyEmail(res.email);
        setNotice(
          `खाता बन गया! ${res.email} पर सत्यापन (Verification) लिंक भेजा गया है। लिंक पर क्लिक करने के बाद नीचे "सत्यापन जांचें" दबाएं।`
        );
      } catch (err) {
        applyFirebaseError(err, cleanEmail);
      } finally {
        setCloudLoading(false);
      }
      return;
    }

    setCloudLoading(true);
    try {
      const user = await signInWithEmailCloud(cleanEmail, cloudPassword);
      setPendingVerifyEmail('');
      onAuthenticated(user);
    } catch (err) {
      applyFirebaseError(err, cleanEmail);
    } finally {
      setCloudLoading(false);
    }
  };

  const handleSendPhoneOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    if (!otpPhone.trim()) {
      setError('कृपया अपना 10 अंकों का मोबाइल नंबर दर्ज करें।');
      return;
    }
    setCloudLoading(true);
    try {
      const conf = await sendPhoneOtpCloud(otpPhone.trim(), RECAPTCHA_CONTAINER_ID);
      setOtpConfirmation(conf);
      setOtpCode('');
      setNotice('आपके मोबाइल नंबर पर 6 अंकों का SMS OTP भेज दिया गया है।');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OTP भेजने में समस्या हुई।');
    } finally {
      setCloudLoading(false);
    }
  };

  const handleVerifyPhoneOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    if (!otpConfirmation) {
      setError('कृपया पहले OTP मंगाएं।');
      return;
    }
    setCloudLoading(true);
    try {
      const user = await verifyPhoneOtpCloud(otpConfirmation, otpCode, {
        displayName: otpDisplayName.trim(),
        city: otpCity.trim() || 'छत्तीसगढ़',
      });
      setOtpConfirmation(null);
      onAuthenticated(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OTP सत्यापन असफल रहा।');
    } finally {
      setCloudLoading(false);
    }
  };

  const handleResendVerification = async () => {
    clearFeedback();
    setCloudLoading(true);
    try {
      await resendVerificationEmailCloud();
      setNotice('सत्यापन ईमेल दोबारा भेज दिया गया है। कृपया इनबॉक्स या Spam फ़ोल्डर जांचें।');
    } catch (err) {
      applyFirebaseError(err, pendingVerifyEmail);
    } finally {
      setCloudLoading(false);
    }
  };

  const handleCheckVerification = async () => {
    clearFeedback();
    setCloudLoading(true);
    try {
      const user = await checkEmailVerificationCloud();
      setPendingVerifyEmail('');
      onAuthenticated(user);
    } catch (err) {
      applyFirebaseError(err, pendingVerifyEmail);
    } finally {
      setCloudLoading(false);
    }
  };

  const handleLegacyUserLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const cleanId = identifier.trim();
    if (!cleanId || !loginPassword) {
      setError('कृपया यूजरनेम, ईमेल या मोबाइल नंबर और पासवर्ड दर्ज करें।');
      return;
    }

    if (isEmailIdentifier(cleanId)) {
      setCloudLoading(true);
      try {
        const user = await signInWithEmailCloud(cleanId, loginPassword);
        setPendingVerifyEmail('');
        onAuthenticated(user);
      } catch (err) {
        applyFirebaseError(err, cleanId.toLowerCase());
      } finally {
        setCloudLoading(false);
      }
      return;
    }

    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: UserPublic }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          identifier: cleanId,
          password: loginPassword,
        }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'लॉगिन असफल रहा।');
    } finally {
      setLoading(false);
    }
  };

  const handleLegacyRequestSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    if (!appSettings.allowRegistrations) {
      setError('एडमिटर द्वारा नए पंजीकरण अभी अस्थायी रूप से बंद किए गए हैं।');
      return;
    }
    const cleanName = displayName.trim();
    const cleanUser = username.trim().toLowerCase();
    const cleanMobile = mobile.trim();

    if (!cleanName || cleanName.length > FIELD_LIMITS.displayNameMax) {
      setError('कृपया अपना पूरा नाम दर्ज करें।');
      return;
    }
    if (
      cleanUser.length < FIELD_LIMITS.usernameMin ||
      cleanUser.length > FIELD_LIMITS.usernameMax ||
      !USERNAME_PATTERN.test(cleanUser)
    ) {
      setError('यूजर आईडी केवल अंग्रेज़ी अक्षर, अंक, _ या . में होनी चाहिए।');
      return;
    }
    if (!MOBILE_PATTERN.test(cleanMobile)) {
      setError('कृपया मान्य मोबाइल नंबर दर्ज करें।');
      return;
    }
    if (password.length < 6) {
      setError('पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।');
      return;
    }

    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: UserPublic }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          displayName: cleanName,
          username: cleanUser,
          mobile: cleanMobile,
          city: city.trim() || 'छत्तीसगढ़',
          password,
          isArtist,
          reason: reason.trim(),
        }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'अनुरोध भेजने में समस्या हुई।');
    } finally {
      setLoading(false);
    }
  };

  const handleLegacyAdmitterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const cleanId = admitterMobile.trim();
    if (!cleanId || admitterPassword.length < 6) {
      setError('कृपया एडमिटर ईमेल या मोबाइल नंबर और कम से कम 6 अक्षरों का पासवर्ड दर्ज करें।');
      return;
    }
    if (isEmailIdentifier(cleanId)) {
      setCloudLoading(true);
      try {
        const user = await signInWithEmailCloud(cleanId, admitterPassword);
        setPendingVerifyEmail('');
        onAuthenticated(user);
      } catch (err) {
        applyFirebaseError(err, cleanId.toLowerCase());
      } finally {
        setCloudLoading(false);
      }
      return;
    }
    setLoading(true);
    try {
      const endpoint = admitterClaimed ? '/api/auth/admitter-login' : '/api/auth/admitter-claim';
      const res = await apiFetch<{ token: string; user: UserPublic }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({
          mobile: cleanId,
          password: admitterPassword,
          displayName: admitterDisplayName.trim(),
        }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'एडमिटर लॉगिन असफल रहा।';
      if (msg.includes('Claim')) {
        setAdmitterClaimed(false);
      }
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  const staticHost = isStaticHostMode();
  const bgPresentation = resolveBackgroundPresentation(appSettings, theme);
  const resolvedBgUrl = useResolvedMediaUrl(bgPresentation.backgroundImageUrl);

  return (
    <div
      className="min-h-screen relative text-slate-900 dark:text-slate-100 flex flex-col overflow-x-hidden"
      style={{ background: bgPresentation.backgroundStyle }}
    >
      {resolvedBgUrl && (
        <>
          <div
            aria-hidden="true"
            className="fixed inset-0 bg-cover bg-center pointer-events-none scale-105"
            style={{
              backgroundImage: `url(${resolvedBgUrl})`,
              filter: `blur(${bgPresentation.blurPx}px)`,
            }}
          />
          <div
            aria-hidden="true"
            className="fixed inset-0 pointer-events-none"
            style={{
              backgroundColor:
                theme === 'dark'
                  ? `rgba(12, 14, 20, ${bgPresentation.overlayOpacity / 100})`
                  : `rgba(250, 246, 240, ${bgPresentation.overlayOpacity / 100})`,
            }}
          />
        </>
      )}

      {/* Top Brand Header */}
      <header className="relative z-10 w-full max-w-6xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
        <BrandLogo size="lg" />
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label="थीम बदलें"
          className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-white/85 dark:bg-[#171A21]/85 backdrop-blur-md flex items-center gap-2 text-sm font-medium hover:bg-white dark:hover:bg-[#1E222B] transition-colors whitespace-nowrap shrink-0"
        >
          {theme === 'dark' ? (
            <Sun className="w-4 h-4 text-amber-400" />
          ) : (
            <Moon className="w-4 h-4 text-slate-700" />
          )}
          <span className="hidden sm:inline">{theme === 'dark' ? 'लाइट थीम' : 'डार्क थीम'}</span>
        </button>
      </header>

      <main className="relative z-10 flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-4 sm:py-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        {/* Left Cultural Showcase */}
        <section className="lg:col-span-6 space-y-6 order-2 lg:order-1">
          <div className="space-y-3">
            <p
              className="text-xs font-bold tracking-wider uppercase"
              style={{ color: appSettings.accentColor || '#D95D24' }}
            >
              छत्तीसगढ़ी संस्कृति · लाइव क्लाउड सोशल प्लेटफ़ॉर्म
            </p>
            <h1 className="text-3xl sm:text-4xl font-bold leading-tight text-slate-950 dark:text-white">
              {appSettings.welcomeTitle}
            </h1>
            <p className="text-sm sm:text-base text-slate-700 dark:text-slate-300 leading-relaxed max-w-xl">
              {appSettings.appTagline} — हर मोबाइल, कंप्यूटर और लिंक पर एक ही सुरक्षित क्लाउड खाते से फ़ोटो, वीडियो, लोकगीत और पारिवारिक यादें लाइव साझा करें।
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="rounded-2xl overflow-hidden border border-white/60 dark:border-slate-800 bg-white/85 dark:bg-[#171A21]/85 backdrop-blur-md">
              <div className="h-28 overflow-hidden bg-slate-200 dark:bg-slate-800">
                <ResolvedImg
                  src="./src/assets/images/cg_chitrakote_falls_1797066204959.jpg"
                  alt="बस्तर चित्रकोट जलप्रपात"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-3 space-y-1">
                <p className="text-xs font-bold flex items-center gap-1.5">
                  <Cloud className="w-3.5 h-3.5 text-[#146C53]" />
                  लाइव क्लाउड गैलरी
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  हर डिवाइस पर तुरंत सिंक होने वाली यादें
                </p>
              </div>
            </div>

            <div className="rounded-2xl overflow-hidden border border-white/60 dark:border-slate-800 bg-white/85 dark:bg-[#171A21]/85 backdrop-blur-md">
              <div className="h-28 overflow-hidden bg-slate-200 dark:bg-slate-800">
                <ResolvedImg
                  src="./src/assets/images/cg_folk_music_1797066206089.jpg"
                  alt="छत्तीसगढ़ी लोकसंगीत"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-3 space-y-1">
                <p className="text-xs font-bold flex items-center gap-1.5">
                  <Music className="w-3.5 h-3.5 text-[#D95D24]" />
                  श्लोक व लोकगीत
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  सुआ, ददरिया, राउत दोहा व वीडियो रील्स
                </p>
              </div>
            </div>

            <div className="rounded-2xl overflow-hidden border border-white/60 dark:border-slate-800 bg-white/85 dark:bg-[#171A21]/85 backdrop-blur-md">
              <div className="h-28 overflow-hidden bg-slate-200 dark:bg-slate-800">
                <ResolvedImg
                  src="./src/assets/images/cg_dhokra_art_1797066204813.jpg"
                  alt="बस्तर ढोकरा कला"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-3 space-y-1">
                <p className="text-xs font-bold flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#D95D24]" />
                  एडमिन सुरक्षा कवच
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  रियल-टाइम एडमिशन स्वीकृति व सुरक्षित रोल
                </p>
              </div>
            </div>
          </div>

          {appSettings.announcementEnabled && appSettings.announcementText && (
            <div className="rounded-2xl border border-amber-200/80 dark:border-amber-900/60 bg-white/85 dark:bg-[#171A21]/85 backdrop-blur-md p-4 flex items-start gap-3">
              <Sparkles className="w-4 h-4 text-[#D95D24] mt-0.5 shrink-0" />
              <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                {appSettings.announcementText}
              </p>
            </div>
          )}
        </section>

        {/* Right Modern Unified Auth Card */}
        <section className="lg:col-span-6 w-full max-w-md mx-auto order-1 lg:order-2">
          <div className="bg-white/95 dark:bg-[#171A21]/95 backdrop-blur-xl border border-slate-200/90 dark:border-slate-800 rounded-3xl p-5 sm:p-7 shadow-xl space-y-5">
            {/* Heading */}
            <div className="space-y-1 text-center sm:text-left">
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-950 dark:text-white">
                हमर सुरता में स्वागत है
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                एक ही क्लाउड खाते से सभी मोबाइल, कंप्यूटर व GitHub लिंक पर लॉगिन करें।
              </p>
            </div>

            {/* Primary Google Sign-In */}
            <button
              type="button"
              onClick={handleGoogleCloudLogin}
              disabled={cloudLoading || loading}
              className="w-full min-h-[48px] px-4 py-2.5 rounded-2xl bg-white dark:bg-[#11141B] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-semibold text-sm flex items-center justify-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/80 active:scale-[0.99] transition-all disabled:opacity-60 shadow-sm"
            >
              <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                />
                <path
                  fill="#34A853"
                  d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"
                />
                <path
                  fill="#EA4335"
                  d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                />
              </svg>
              <span>
                {cloudLoading && cloudTab === 'login' && !cloudEmail
                  ? 'Google से जुड़ रहा है...'
                  : 'Google से तुरंत लॉगिन करें'}
              </span>
            </button>

            <div className="flex items-center gap-3 text-[11px] font-medium text-slate-400">
              <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
              <span>या ईमेल / मोबाइल OTP</span>
              <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
            </div>

            {/* Unified Segmented Tabs */}
            <div className="grid grid-cols-4 gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800/80">
              {(
                [
                  { id: 'login', label: 'लॉगिन' },
                  { id: 'signup', label: 'नया खाता' },
                  { id: 'phone', label: 'OTP' },
                  { id: 'reset', label: 'रीसेट' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    clearFeedback();
                    setCloudTab(tab.id);
                  }}
                  className={`min-h-[40px] px-2 py-1.5 rounded-xl text-xs font-semibold transition-all whitespace-nowrap ${
                    cloudTab === tab.id
                      ? 'bg-white dark:bg-[#1E222B] text-[#146C53] dark:text-emerald-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Feedback Messages */}
            {notice && (
              <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200 text-xs flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
                <span>{notice}</span>
              </div>
            )}

            {error && (
              <div className="p-3 rounded-2xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* Email Login / Signup / Reset Form */}
            {cloudTab !== 'phone' && (
              <form onSubmit={handleCloudEmailSubmit} className="space-y-3">
                {cloudTab === 'signup' && (
                  <>
                    {/* Optional Profile Photo Picker */}
                    <div className="flex items-center gap-3 p-2.5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 bg-slate-50/80 dark:bg-[#11141B]">
                      <div className="w-12 h-12 rounded-full overflow-hidden bg-slate-200 dark:bg-slate-800 border border-slate-300/70 dark:border-slate-700 flex items-center justify-center shrink-0">
                        {cloudAvatarPreview ? (
                          <img
                            src={cloudAvatarPreview}
                            alt="प्रोफ़ाइल फ़ोटो प्रीव्यू"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <UserIcon className="w-5 h-5 text-slate-400" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                          प्रोफ़ाइल फ़ोटो (वैकल्पिक)
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {cloudAvatarFile ? cloudAvatarFile.name : 'बाद में भी बदल सकते हैं'}
                        </p>
                      </div>
                      <input
                        ref={avatarInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handleAvatarPicked}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => avatarInputRef.current?.click()}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#171A21] text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                      >
                        <Camera className="w-3.5 h-3.5 text-[#146C53]" />
                        <span>चुनें</span>
                      </button>
                    </div>

                    <div className="relative">
                      <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                      <input
                        type="text"
                        value={cloudDisplayName}
                        onChange={(e) => setCloudDisplayName(e.target.value)}
                        placeholder="पूरा नाम"
                        maxLength={FIELD_LIMITS.displayNameMax}
                        required
                        className="w-full min-h-[46px] pl-10 pr-3.5 py-2 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#11141B] text-sm focus:outline-none focus:ring-2 focus:ring-[#146C53]"
                      />
                    </div>
                  </>
                )}

                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                  <input
                    type="email"
                    value={cloudEmail}
                    onChange={(e) => setCloudEmail(e.target.value)}
                    placeholder="ईमेल पता (name@gmail.com)"
                    autoComplete="email"
                    required
                    className="w-full min-h-[46px] pl-10 pr-3.5 py-2 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#11141B] text-sm focus:outline-none focus:ring-2 focus:ring-[#146C53]"
                  />
                </div>

                {cloudTab !== 'reset' && (
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                    <input
                      type={showCloudPassword ? 'text' : 'password'}
                      value={cloudPassword}
                      onChange={(e) => setCloudPassword(e.target.value)}
                      placeholder="पासवर्ड (कम से कम 6 अक्षर)"
                      autoComplete={cloudTab === 'signup' ? 'new-password' : 'current-password'}
                      required
                      minLength={6}
                      className="w-full min-h-[46px] pl-10 pr-11 py-2 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#11141B] text-sm focus:outline-none focus:ring-2 focus:ring-[#146C53]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCloudPassword((v) => !v)}
                      aria-label={showCloudPassword ? 'पासवर्ड छुपाएं' : 'पासवर्ड दिखाएं'}
                      className="absolute right-2 top-2 w-9 h-9 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-200/60 dark:hover:bg-slate-800"
                    >
                      {showCloudPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                )}

                {cloudTab === 'signup' && (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="relative">
                        <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                        <input
                          type="tel"
                          value={cloudPhone}
                          onChange={(e) => setCloudPhone(e.target.value)}
                          placeholder="मोबाइल नंबर (निजी)"
                          maxLength={15}
                          className="w-full min-h-[46px] pl-10 pr-3 py-2 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#11141B] text-sm focus:outline-none focus:ring-2 focus:ring-[#146C53]"
                        />
                      </div>
                      <div className="relative">
                        <MapPin className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                        <input
                          type="text"
                          value={cloudCity}
                          onChange={(e) => setCloudCity(e.target.value)}
                          placeholder="शहर / जिला"
                          maxLength={FIELD_LIMITS.cityMax}
                          className="w-full min-h-[46px] pl-10 pr-3 py-2 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#11141B] text-sm focus:outline-none focus:ring-2 focus:ring-[#146C53]"
                        />
                      </div>
                    </div>

                    <div className="relative">
                      <FileText className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                      <input
                        type="text"
                        value={cloudReason}
                        onChange={(e) => setCloudReason(e.target.value)}
                        maxLength={300}
                        placeholder="जुड़ने का उद्देश्य (एडमिन स्वीकृति हेतु)"
                        className="w-full min-h-[46px] pl-10 pr-3.5 py-2 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#11141B] text-sm focus:outline-none focus:ring-2 focus:ring-[#146C53]"
                      />
                    </div>

                    <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer min-h-[36px] px-1">
                      <input
                        type="checkbox"
                        checked={cloudIsArtist}
                        onChange={(e) => setCloudIsArtist(e.target.checked)}
                        className="rounded accent-[#146C53] w-4 h-4"
                      />
                      <span>मैं छत्तीसगढ़ी कलाकार / लोक रचनाकार हूँ</span>
                    </label>
                  </>
                )}

                <button
                  type="submit"
                  disabled={cloudLoading || loading}
                  className="w-full min-h-[48px] px-4 py-2.5 rounded-2xl bg-[#146C53] text-white font-semibold text-sm flex items-center justify-center gap-2 hover:bg-[#0f5a44] active:scale-[0.99] transition-all disabled:opacity-60 shadow-sm"
                >
                  <span>
                    {cloudLoading
                      ? 'कृपया प्रतीक्षा करें...'
                      : cloudTab === 'signup'
                        ? 'नया खाता बनाएं'
                        : cloudTab === 'reset'
                          ? 'रीसेट लिंक भेजें'
                          : 'लॉगिन करें'}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            )}

            {/* Mobile OTP Login Form */}
            {cloudTab === 'phone' && (
              <div className="space-y-3">
                {!otpConfirmation ? (
                  <form onSubmit={handleSendPhoneOtp} className="space-y-3">
                    <div className="relative">
                      <Smartphone className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                      <input
                        type="tel"
                        value={otpPhone}
                        onChange={(e) => setOtpPhone(e.target.value)}
                        placeholder="+91 9876543210"
                        required
                        className="w-full min-h-[46px] pl-10 pr-3.5 py-2 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#11141B] text-sm focus:outline-none focus:ring-2 focus:ring-[#146C53]"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        value={otpDisplayName}
                        onChange={(e) => setOtpDisplayName(e.target.value)}
                        placeholder="नाम (नए खाते हेतु)"
                        maxLength={FIELD_LIMITS.displayNameMax}
                        className="w-full min-h-[44px] px-3.5 py-2 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#11141B] text-sm"
                      />
                      <input
                        type="text"
                        value={otpCity}
                        onChange={(e) => setOtpCity(e.target.value)}
                        placeholder="शहर / जिला"
                        maxLength={FIELD_LIMITS.cityMax}
                        className="w-full min-h-[44px] px-3.5 py-2 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#11141B] text-sm"
                      />
                    </div>
                    <div id={RECAPTCHA_CONTAINER_ID} className="flex justify-center overflow-x-auto" />
                    <button
                      type="submit"
                      disabled={cloudLoading}
                      className="w-full min-h-[48px] px-4 py-2.5 rounded-2xl bg-[#146C53] text-white font-semibold text-sm flex items-center justify-center gap-2 hover:bg-[#0f5a44] disabled:opacity-60"
                    >
                      <span>{cloudLoading ? 'OTP भेजा जा रहा है...' : 'OTP भेजें'}</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleVerifyPhoneOtp} className="space-y-3">
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="6 अंकों का OTP दर्ज करें"
                        required
                        className="w-full min-h-[46px] pl-10 pr-3.5 py-2 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#11141B] text-sm tracking-widest font-semibold"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={cloudLoading}
                      className="w-full min-h-[48px] px-4 py-2.5 rounded-2xl bg-[#146C53] text-white font-semibold text-sm flex items-center justify-center gap-2 hover:bg-[#0f5a44] disabled:opacity-60"
                    >
                      <span>{cloudLoading ? 'सत्यापित हो रहा है...' : 'OTP सत्यापित करें व लॉगिन करें'}</span>
                      <CheckCircle2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOtpConfirmation(null);
                        setOtpCode('');
                        clearFeedback();
                      }}
                      className="w-full min-h-[40px] text-xs font-semibold text-slate-600 dark:text-slate-400 hover:underline"
                    >
                      नंबर बदलें / दूसरा OTP मंगाएं
                    </button>
                  </form>
                )}
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed bg-slate-50 dark:bg-[#11141B] border border-slate-200/80 dark:border-slate-800 rounded-xl p-2.5">
                  सूचना: वास्तविक SMS OTP के लिए Firebase Console में Phone Auth व Blaze प्लान चालू होना आवश्यक है। यदि OTP उपलब्ध न हो तो ऊपर से <strong>Google या ईमेल लॉगिन</strong> तुरंत काम करेगा।
                </p>
              </div>
            )}

            {/* Email Verification Pending Card */}
            {pendingVerifyEmail && (
              <div className="p-3.5 rounded-2xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 text-xs text-blue-900 dark:text-blue-200 space-y-2.5">
                <p className="leading-snug">
                  <strong>{pendingVerifyEmail}</strong> पर सत्यापन लिंक भेजा गया है। लिंक पर क्लिक करने के बाद नीचे जांचें:
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleCheckVerification}
                    disabled={cloudLoading}
                    className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#146C53] text-white font-semibold flex items-center gap-1.5 disabled:opacity-60"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    सत्यापन जांचें
                  </button>
                  <button
                    type="button"
                    onClick={handleResendVerification}
                    disabled={cloudLoading}
                    className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-white dark:bg-[#11141B] border border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-200 font-semibold disabled:opacity-60"
                  >
                    लिंक पुनः भेजें
                  </button>
                </div>
              </div>
            )}

            {/* Firebase Domain / Provider Helpers */}
            {unauthorizedDomain && (
              <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-[11px] text-amber-900 dark:text-amber-200 space-y-1">
                <p>
                  Firebase Console → Authentication → Settings → Authorized domains में{' '}
                  <strong className="font-bold">{unauthorizedDomain}</strong> जोड़ें।
                </p>
                <a
                  href={getFirebaseAuthorizedDomainsConsoleUrl()}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-block text-[#146C53] dark:text-emerald-400 font-semibold underline"
                >
                  Firebase Authorized Domains खोलें
                </a>
              </div>
            )}

            {providerDisabled && (
              <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-[11px] text-amber-900 dark:text-amber-200 space-y-1">
                <p>
                  Firebase Console → Authentication → Sign-in method में <strong>Email/Password</strong> या <strong>Google</strong> चालू करें।
                </p>
                <a
                  href={getFirebaseSignInProvidersConsoleUrl()}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-block text-[#146C53] dark:text-emerald-400 font-semibold underline"
                >
                  Firebase Sign-in Providers खोलें
                </a>
              </div>
            )}

            {/* Subtle Collapsed Legacy Local Login Toggle */}
            <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setShowLegacyLocal((v) => !v);
                  clearFeedback();
                }}
                className="w-full min-h-[38px] text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 flex items-center justify-center gap-1.5"
              >
                <span>पुराना लोकल अकाउंट है?</span>
                {showLegacyLocal ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>

              {showLegacyLocal && (
                <div className="mt-3 space-y-3 pt-3 border-t border-dashed border-slate-200 dark:border-slate-800">
                  {staticHost && (
                    <div className="p-2.5 rounded-xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/50 text-[11px] text-amber-900 dark:text-amber-200 leading-snug">
                      चेतावनी: लोकल अकाउंट केवल इसी ब्राउज़र में रहते हैं और दूसरे फ़ोन पर सिंक नहीं होते। सभी डिवाइस पर सिंक के लिए ऊपर <strong>Google / ईमेल क्लाउड लॉगिन</strong> उपयोग करें।
                    </div>
                  )}

                  <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-xl">
                    <button
                      type="button"
                      onClick={() => {
                        setLegacyMode('login');
                        clearFeedback();
                      }}
                      className={`flex-1 min-h-[36px] px-2 text-[11px] font-semibold rounded-lg ${
                        legacyMode === 'login'
                          ? 'bg-white dark:bg-[#1E222B] text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      यूजर ID
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLegacyMode('request');
                        clearFeedback();
                      }}
                      className={`flex-1 min-h-[36px] px-2 text-[11px] font-semibold rounded-lg ${
                        legacyMode === 'request'
                          ? 'bg-white dark:bg-[#1E222B] text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      लोकल साइन-अप
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLegacyMode('admitter');
                        clearFeedback();
                      }}
                      className={`flex-1 min-h-[36px] px-2 text-[11px] font-semibold rounded-lg flex items-center justify-center gap-1 ${
                        legacyMode === 'admitter'
                          ? 'bg-white dark:bg-[#1E222B] text-[#D95D24] shadow-sm'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <ShieldCheck className="w-3 h-3" />
                      एडमिटर
                    </button>
                  </div>

                  {legacyMode === 'login' && (
                    <form onSubmit={handleLegacyUserLogin} className="space-y-2.5">
                      <div className="relative">
                        <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                        <input
                          type="text"
                          value={identifier}
                          onChange={(e) => setIdentifier(e.target.value)}
                          placeholder="यूजर आईडी या मोबाइल नंबर"
                          required
                          className="w-full min-h-[42px] pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-xs"
                        />
                      </div>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                        <input
                          type={showLoginPassword ? 'text' : 'password'}
                          value={loginPassword}
                          onChange={(e) => setLoginPassword(e.target.value)}
                          placeholder="पासवर्ड"
                          required
                          className="w-full min-h-[42px] pl-9 pr-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => setShowLoginPassword((v) => !v)}
                          aria-label="पासवर्ड दिखाएं"
                          className="absolute right-1.5 top-1 w-8 h-8 flex items-center justify-center text-slate-500"
                        >
                          {showLoginPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                      <button
                        type="submit"
                        disabled={loading || cloudLoading}
                        className="w-full min-h-[40px] rounded-xl bg-slate-800 dark:bg-slate-700 text-white text-xs font-semibold"
                      >
                        {loading ? 'लॉगिन हो रहा है...' : 'लोकल लॉगिन'}
                      </button>
                    </form>
                  )}

                  {legacyMode === 'request' && (
                    <form onSubmit={handleLegacyRequestSignup} className="space-y-2.5">
                      <input
                        type="text"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="पूरा नाम"
                        required
                        className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-xs"
                      />
                      <div className="relative">
                        <AtSign className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
                        <input
                          type="text"
                          value={username}
                          onChange={(e) => setUsername(e.target.value)}
                          placeholder="यूजर आईडी (a-z, 0-9, _)"
                          required
                          className="w-full min-h-[40px] pl-8 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-xs"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="tel"
                          value={mobile}
                          onChange={(e) => setMobile(e.target.value)}
                          placeholder="मोबाइल नंबर"
                          required
                          className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-xs"
                        />
                        <input
                          type="text"
                          value={city}
                          onChange={(e) => setCity(e.target.value)}
                          placeholder="शहर"
                          className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-xs"
                        />
                      </div>
                      <div className="relative">
                        <input
                          type={showSignupPassword ? 'text' : 'password'}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="पासवर्ड (6+ अक्षर)"
                          required
                          className="w-full min-h-[40px] pl-3 pr-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => setShowSignupPassword((v) => !v)}
                          aria-label="पासवर्ड दिखाएं"
                          className="absolute right-1.5 top-1 w-8 h-8 flex items-center justify-center text-slate-500"
                        >
                          {showSignupPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                      <input
                        type="text"
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder="जुड़ने का कारण"
                        className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-xs"
                      />
                      <label className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                        <input
                          type="checkbox"
                          checked={isArtist}
                          onChange={(e) => setIsArtist(e.target.checked)}
                          className="accent-[#146C53]"
                        />
                        लोक कलाकार
                      </label>
                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full min-h-[40px] rounded-xl bg-slate-800 dark:bg-slate-700 text-white text-xs font-semibold"
                      >
                        {loading ? 'भेजा जा रहा है...' : 'लोकल अनुरोध भेजें'}
                      </button>
                    </form>
                  )}

                  {legacyMode === 'admitter' && (
                    <form onSubmit={handleLegacyAdmitterSubmit} className="space-y-2.5">
                      <div className="flex items-center gap-2.5">
                        {admitterAvatar && (
                          <ResolvedImg
                            src={admitterAvatar}
                            alt={admitterNameHint}
                            className="w-8 h-8 rounded-full object-cover border border-amber-300"
                          />
                        )}
                        <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                          {admitterClaimed === false ? 'प्रथम एडमिटर सेटअप' : admitterNameHint}
                        </p>
                      </div>
                      {admitterClaimed === false && (
                        <input
                          type="text"
                          value={admitterDisplayName}
                          onChange={(e) => setAdmitterDisplayName(e.target.value)}
                          placeholder="एडमिटर का नाम"
                          className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-xs"
                        />
                      )}
                      <input
                        type="text"
                        value={admitterMobile}
                        onChange={(e) => setAdmitterMobile(e.target.value)}
                        placeholder="एडमिटर ईमेल या मोबाइल नंबर"
                        required
                        className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-xs"
                      />
                      <div className="relative">
                        <input
                          type={showAdmitterPassword ? 'text' : 'password'}
                          value={admitterPassword}
                          onChange={(e) => setAdmitterPassword(e.target.value)}
                          placeholder="एडमिटर पासवर्ड"
                          required
                          className="w-full min-h-[40px] pl-3 pr-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => setShowAdmitterPassword((v) => !v)}
                          aria-label="पासवर्ड दिखाएं"
                          className="absolute right-1.5 top-1 w-8 h-8 flex items-center justify-center text-slate-500"
                        >
                          {showAdmitterPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                      <button
                        type="submit"
                        disabled={loading || cloudLoading}
                        className="w-full min-h-[40px] rounded-xl bg-[#D95D24] text-white text-xs font-semibold"
                      >
                        {loading || cloudLoading ? 'जांचा जा रहा है...' : 'एडमिटर प्रवेश'}
                      </button>
                    </form>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};
