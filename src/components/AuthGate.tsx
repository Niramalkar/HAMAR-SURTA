import React, { useEffect, useState } from 'react';
import { BrandLogo } from './BrandLogo';
import { apiFetch, setAuthToken } from '../services/api';
import {
  checkEmailVerificationCloud,
  getFirebaseAuthorizedDomainsConsoleUrl,
  getFirebaseSignInProvidersConsoleUrl,
  registerWithEmailCloud,
  resendVerificationEmailCloud,
  sendPasswordResetCloud,
  signInWithEmailCloud,
  signInWithGoogleCloud,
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
} from 'lucide-react';

interface AuthGateProps {
  theme: 'light' | 'dark';
  appSettings: AppSettings;
  onToggleTheme: () => void;
  onAuthenticated: (user: UserPublic) => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  theme,
  appSettings,
  onToggleTheme,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<'login' | 'request' | 'admitter'>('login');
  const [cloudAuthTab, setCloudAuthTab] = useState<'none' | 'login' | 'signup' | 'reset'>('none');

  // Firebase Email/Password cloud fields
  const [cloudEmail, setCloudEmail] = useState('');
  const [cloudPassword, setCloudPassword] = useState('');
  const [cloudDisplayName, setCloudDisplayName] = useState('');
  const [cloudCity, setCloudCity] = useState('रायपुर');
  const [cloudReason, setCloudReason] = useState(
    'छत्तीसगढ़ी संस्कृति, श्लोक व पारिवारिक यादें साझा करने हेतु एडमिशन अनुरोध।'
  );
  const [cloudIsArtist, setCloudIsArtist] = useState(false);
  const [showCloudPassword, setShowCloudPassword] = useState(false);
  const [pendingVerifyEmail, setPendingVerifyEmail] = useState('');

  // Login fields
  const [identifier, setIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  // Signup / Admission Request fields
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

  // Admitter Login / First-run setup fields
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

  const handleUserLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const cleanId = identifier.trim();
    if (!cleanId || !loginPassword) {
      setError('कृपया यूजरनेम, ईमेल या मोबाइल नंबर और पासवर्ड दर्ज करें।');
      return;
    }

    // Automatically route email+password logins to shared Firebase Cloud Auth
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

  const handleCloudEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const cleanEmail = cloudEmail.trim().toLowerCase();
    if (!isEmailIdentifier(cleanEmail)) {
      setError('कृपया सही ईमेल पता दर्ज करें (उदा. name@gmail.com)।');
      return;
    }

    if (cloudAuthTab === 'reset') {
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

    if (cloudAuthTab === 'signup') {
      if (!appSettings.allowRegistrations) {
        setError('एडमिटर द्वारा नए पंजीकरण अभी अस्थायी रूप से बंद किए गए हैं।');
        return;
      }
      if (!cloudDisplayName.trim()) {
        setError('कृपया अपना पूरा नाम दर्ज करें।');
        return;
      }
      setCloudLoading(true);
      try {
        const res = await registerWithEmailCloud({
          displayName: cloudDisplayName.trim(),
          email: cleanEmail,
          password: cloudPassword,
          city: cloudCity.trim() || 'छत्तीसगढ़',
          isArtist: cloudIsArtist,
          reason: cloudReason.trim(),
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

  const handleRequestSignup = async (e: React.FormEvent) => {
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

  const handleAdmitterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const cleanId = admitterMobile.trim();
    if (!cleanId || admitterPassword.length < 6) {
      setError('कृपया एडमिटर ईमेल या मोबाइल नंबर और कम से कम 6 अक्षरों का पासवर्ड दर्ज करें।');
      return;
    }

    // Automatically route email logins to shared Firebase Cloud Auth (grants Admitter role for gangberrt@gmail.com / admins)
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
          <span>{theme === 'dark' ? 'लाइट थीम' : 'डार्क थीम'}</span>
        </button>
      </header>

      <main className="relative z-10 flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-4 sm:py-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        {/* Left Cultural Sanctuary Showcase */}
        <section className="lg:col-span-6 space-y-6 order-2 lg:order-1">
          <div className="space-y-3">
            <p
              className="text-xs font-bold tracking-wider uppercase"
              style={{ color: appSettings.accentColor || '#D95D24' }}
            >
              छत्तीसगढ़ी संस्कृति · सुरक्षित निजी संग्रह
            </p>
            <h1 className="text-3xl sm:text-4xl font-bold leading-tight text-slate-950 dark:text-white">
              {appSettings.welcomeTitle}
            </h1>
            <p className="text-sm sm:text-base text-slate-700 dark:text-slate-300 leading-relaxed max-w-xl">
              {appSettings.appTagline} — यह सामान्य भीड़भाड़ वाला सोशल मीडिया नहीं, बल्कि एडमिटर द्वारा स्वीकृत संगवारी मन के लिए सुंदर फ़ोटो, छत्तीसगढ़ी श्लोक, लोकगीत और निजी यादों का शांत व सुरक्षित घर है।
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="rounded-2xl overflow-hidden border border-white/60 dark:border-slate-800 bg-white/80 dark:bg-[#171A21]/80 backdrop-blur-md">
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
                  क्लाउड फ़ोटो गैलरी
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  फुल-साइज यादें व QR कार्ड सुरक्षित रखें
                </p>
              </div>
            </div>

            <div className="rounded-2xl overflow-hidden border border-white/60 dark:border-slate-800 bg-white/80 dark:bg-[#171A21]/80 backdrop-blur-md">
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
                  सुआ, ददरिया, राउत दोहा व संस्कार विचार
                </p>
              </div>
            </div>

            <div className="rounded-2xl overflow-hidden border border-white/60 dark:border-slate-800 bg-white/80 dark:bg-[#171A21]/80 backdrop-blur-md">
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
                  एडमिटर सुरक्षा कवच
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  केवल एडमिट सदस्य ही लॉगिन व गैलरी देखें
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

        {/* Right Auth Panel */}
        <section className="lg:col-span-6 w-full max-w-lg mx-auto order-1 lg:order-2">
          <div className="bg-white/92 dark:bg-[#171A21]/92 backdrop-blur-xl border border-slate-200/90 dark:border-slate-800 rounded-3xl p-5 sm:p-7 shadow-xl space-y-4">

            {/* Prominent Firebase Cloud Sign-In (Syncs permanently across Preview, all phones & GitHub Pages) */}
            <div className="space-y-3 p-4 rounded-2xl border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/25">
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-[#146C53]/12 text-[#146C53] dark:text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                  <Cloud className="w-4 h-4" />
                </div>
                <div className="space-y-0.5 min-w-0">
                  <p className="text-xs font-bold text-slate-900 dark:text-white">
                    Firebase क्लाउड लॉगिन (Preview, सभी फ़ोन व GitHub एक साथ)
                  </p>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                    Google या ईमेल-पासवर्ड से एक ही खाते और डेटाबेस में Preview और GitHub Pages दोनों पर लॉगिन करें।
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleGoogleCloudLogin}
                disabled={cloudLoading || loading}
                className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-white dark:bg-[#11141B] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-semibold text-sm flex items-center justify-center gap-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/80 transition-colors disabled:opacity-60 shadow-sm"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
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
                  {cloudLoading && cloudAuthTab === 'none'
                    ? 'Google क्लाउड से जुड़ रहा है...'
                    : 'Google से लॉगिन करें (क्लाउड सिंक)'}
                </span>
              </button>

              <div className="grid grid-cols-3 gap-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => {
                    clearFeedback();
                    setCloudAuthTab((prev) => (prev === 'login' ? 'none' : 'login'));
                  }}
                  className={`min-h-[40px] px-2 sm:px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold border transition-colors flex items-center justify-center gap-1 whitespace-nowrap ${
                    cloudAuthTab === 'login'
                      ? 'bg-[#146C53] text-white border-[#146C53]'
                      : 'bg-white/80 dark:bg-[#11141B]/80 text-[#146C53] dark:text-emerald-300 border-emerald-200 dark:border-emerald-800 hover:bg-white dark:hover:bg-[#11141B]'
                  }`}
                >
                  <Mail className="w-3.5 h-3.5 shrink-0" />
                  <span>ईमेल लॉगिन</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearFeedback();
                    setCloudAuthTab((prev) => (prev === 'signup' ? 'none' : 'signup'));
                  }}
                  className={`min-h-[40px] px-2 sm:px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold border transition-colors whitespace-nowrap ${
                    cloudAuthTab === 'signup'
                      ? 'bg-[#146C53] text-white border-[#146C53]'
                      : 'bg-white/80 dark:bg-[#11141B]/80 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-white dark:hover:bg-[#11141B]'
                  }`}
                >
                  नया खाता
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearFeedback();
                    setCloudAuthTab((prev) => (prev === 'reset' ? 'none' : 'reset'));
                  }}
                  className={`min-h-[40px] px-2 sm:px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold border transition-colors whitespace-nowrap ${
                    cloudAuthTab === 'reset'
                      ? 'bg-[#D95D24] text-white border-[#D95D24]'
                      : 'bg-white/80 dark:bg-[#11141B]/80 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-white dark:hover:bg-[#11141B]'
                  }`}
                >
                  पासवर्ड रीसेट
                </button>
              </div>

              {cloudAuthTab !== 'none' && (
                <form
                  onSubmit={handleCloudEmailSubmit}
                  className="space-y-2.5 pt-2 border-t border-emerald-200/70 dark:border-emerald-900/50"
                >
                  {cloudAuthTab === 'signup' && (
                    <div className="relative">
                      <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                      <input
                        type="text"
                        value={cloudDisplayName}
                        onChange={(e) => setCloudDisplayName(e.target.value)}
                        placeholder="पूरा नाम"
                        maxLength={FIELD_LIMITS.displayNameMax}
                        required
                        className="w-full min-h-[44px] pl-10 pr-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#11141B] text-sm"
                      />
                    </div>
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
                      className="w-full min-h-[44px] pl-10 pr-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#11141B] text-sm"
                    />
                  </div>

                  {cloudAuthTab !== 'reset' && (
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                      <input
                        type={showCloudPassword ? 'text' : 'password'}
                        value={cloudPassword}
                        onChange={(e) => setCloudPassword(e.target.value)}
                        placeholder="पासवर्ड (कम से कम 6 अक्षर)"
                        autoComplete={cloudAuthTab === 'signup' ? 'new-password' : 'current-password'}
                        required
                        minLength={6}
                        className="w-full min-h-[44px] pl-10 pr-11 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#11141B] text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => setShowCloudPassword((v) => !v)}
                        aria-label={showCloudPassword ? 'पासवर्ड छुपाएं' : 'पासवर्ड दिखाएं'}
                        className="absolute right-2 top-1.5 w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        {showCloudPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  )}

                  {cloudAuthTab === 'signup' && (
                    <>
                      <div className="relative">
                        <MapPin className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                        <input
                          type="text"
                          value={cloudCity}
                          onChange={(e) => setCloudCity(e.target.value)}
                          placeholder="शहर / जिला"
                          maxLength={FIELD_LIMITS.cityMax}
                          className="w-full min-h-[44px] pl-10 pr-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#11141B] text-sm"
                        />
                      </div>
                      <div className="relative">
                        <FileText className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                        <input
                          type="text"
                          value={cloudReason}
                          onChange={(e) => setCloudReason(e.target.value)}
                          maxLength={300}
                          placeholder="एडमिशन अनुरोध का विवरण"
                          className="w-full min-h-[44px] pl-10 pr-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#11141B] text-sm"
                        />
                      </div>
                      <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer min-h-[32px]">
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
                    className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-[#146C53] text-white font-semibold text-sm flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-60"
                  >
                    <span>
                      {cloudLoading
                        ? 'कृपया प्रतीक्षा करें...'
                        : cloudAuthTab === 'signup'
                          ? 'क्लाउड खाता बनाएं (सत्यापन ईमेल भेजें)'
                          : cloudAuthTab === 'reset'
                            ? 'पासवर्ड रीसेट लिंक भेजें'
                            : 'ईमेल से क्लाउड लॉगिन करें'}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>
              )}

              {pendingVerifyEmail && (
                <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 text-[11px] text-blue-900 dark:text-blue-200 space-y-2">
                  <p>
                    <strong>{pendingVerifyEmail}</strong> पर सत्यापन लिंक भेजा गया है। लिंक पर क्लिक करने के बाद नीचे जांचें:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleCheckVerification}
                      disabled={cloudLoading}
                      className="min-h-[36px] px-3 py-1 rounded-lg bg-[#146C53] text-white font-semibold flex items-center gap-1.5 disabled:opacity-60"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      सत्यापन जांचें व प्रवेश करें
                    </button>
                    <button
                      type="button"
                      onClick={handleResendVerification}
                      disabled={cloudLoading}
                      className="min-h-[36px] px-3 py-1 rounded-lg bg-white dark:bg-[#11141B] border border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-200 font-semibold disabled:opacity-60"
                    >
                      लिंक पुनः भेजें
                    </button>
                  </div>
                </div>
              )}

              {unauthorizedDomain && (
                <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-[11px] text-amber-900 dark:text-amber-200 space-y-1">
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
                <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-[11px] text-amber-900 dark:text-amber-200 space-y-1">
                  <p>
                    Firebase Console → Authentication → Sign-in method में <strong>Email/Password</strong> को Enable करें।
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
            </div>

            <div className="flex items-center gap-3 text-[11px] text-slate-400">
              <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
              <span>या लोकल आईडी से लॉगिन</span>
              <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100/90 dark:bg-slate-800/80 rounded-xl">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  clearFeedback();
                }}
                className={`flex-1 min-h-[42px] px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  mode === 'login'
                    ? 'bg-white dark:bg-[#1E222B] text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                यूजर लॉगिन
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('request');
                  clearFeedback();
                }}
                className={`flex-1 min-h-[42px] px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  mode === 'request'
                    ? 'bg-white dark:bg-[#1E222B] text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                साइन-अप / रिक्वेस्ट
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('admitter');
                  clearFeedback();
                }}
                className={`flex-1 min-h-[42px] px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap flex items-center justify-center gap-1 ${
                  mode === 'admitter'
                    ? 'bg-white dark:bg-[#1E222B] text-[#D95D24] dark:text-[#F59E0B] shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                एडमिटर लॉगिन
              </button>
            </div>

            {staticHost && (
              <div className="p-2.5 rounded-xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/50 text-[11px] text-amber-900 dark:text-amber-200 leading-snug">
                नीचे के लोकल टैब केवल इसी ब्राउज़र की मेमोरी में सेव होते हैं। सभी फ़ोन, AI Studio Preview और GitHub लिंक पर एक ही लॉगिन और डेटा के लिए ऊपर <strong>Google या ईमेल क्लाउड लॉगिन</strong> का उपयोग करें।
              </div>
            )}

            {notice && (
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200 text-xs flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
                <span>{notice}</span>
              </div>
            )}

            {error && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* TAB 1: USER LOGIN */}
            {mode === 'login' && (
              <form onSubmit={handleUserLogin} className="space-y-3.5">
                <div className="space-y-1">
                  <h2 className="text-lg font-bold">सदस्य लॉगिन</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    ईमेल (क्लाउड सिंक), यूजर आईडी या मोबाइल नंबर और पासवर्ड से प्रवेश करें।
                  </p>
                </div>

                <div className="relative">
                  <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                  <input
                    type="text"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="ईमेल, यूजर आईडी या मोबाइल नंबर"
                    autoComplete="username"
                    required
                    className="w-full min-h-[44px] pl-10 pr-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm focus:outline-none focus:ring-2 focus:ring-[#D95D24]"
                  />
                </div>

                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                  <input
                    type={showLoginPassword ? 'text' : 'password'}
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="पासवर्ड"
                    autoComplete="current-password"
                    required
                    className="w-full min-h-[44px] pl-10 pr-11 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm focus:outline-none focus:ring-2 focus:ring-[#D95D24]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowLoginPassword((v) => !v)}
                    aria-label={showLoginPassword ? 'पासवर्ड छुपाएं' : 'पासवर्ड दिखाएं'}
                    className="absolute right-2 top-1.5 w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800"
                  >
                    {showLoginPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={loading || cloudLoading}
                  className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#D95D24] to-[#E87A2B] text-white font-semibold text-sm flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-60"
                >
                  <span>{loading || cloudLoading ? 'जांचा जा रहा है...' : 'लॉगिन करें'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>

                <p className="text-center text-xs text-slate-500">
                  नए सदस्य हैं?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setMode('request');
                      clearFeedback();
                    }}
                    className="text-[#D95D24] font-semibold hover:underline"
                  >
                    आईडी बनाएं व एडमिशन रिक्वेस्ट भेजें
                  </button>
                </p>
              </form>
            )}

            {/* TAB 2: SIGNUP + ADMISSION REQUEST */}
            {mode === 'request' && (
              <form onSubmit={handleRequestSignup} className="space-y-3">
                <div className="space-y-1">
                  <h2 className="text-lg font-bold">नया खाता व एडमिशन रिक्वेस्ट</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    अपनी आईडी व पासवर्ड बनाएं — एडमिटर द्वारा एडमिट करते ही आपका खाता लाइव सक्रिय हो जाएगा।
                  </p>
                </div>

                {!appSettings.allowRegistrations ? (
                  <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-900 dark:text-amber-200 space-y-2">
                    <p className="font-bold">नए पंजीकरण अभी बंद हैं</p>
                    <p>
                      एडमिटर ने सुरक्षा सेटिंग्स से नए सदस्य साइन-अप को अस्थायी रूप से रोका है। पहले से पंजीकृत सदस्य यूजर लॉगिन का उपयोग करें।
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="relative">
                      <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                      <input
                        type="text"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="पूरा नाम (उदा. संतोष साहू)"
                        maxLength={FIELD_LIMITS.displayNameMax}
                        required
                        className="w-full min-h-[44px] pl-10 pr-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="relative">
                        <AtSign className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                        <input
                          type="text"
                          value={username}
                          onChange={(e) => setUsername(e.target.value)}
                          placeholder="यूजर आईडी (santosh_cg)"
                          maxLength={FIELD_LIMITS.usernameMax}
                          required
                          className="w-full min-h-[44px] pl-10 pr-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm"
                        />
                      </div>
                      <div className="relative">
                        <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                        <input
                          type="tel"
                          value={mobile}
                          onChange={(e) => setMobile(e.target.value)}
                          placeholder="मोबाइल नंबर"
                          maxLength={FIELD_LIMITS.phoneMax}
                          required
                          className="w-full min-h-[44px] pl-10 pr-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                      <div className="relative">
                        <MapPin className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                        <input
                          type="text"
                          value={city}
                          onChange={(e) => setCity(e.target.value)}
                          placeholder="शहर / जिला"
                          maxLength={FIELD_LIMITS.cityMax}
                          className="w-full min-h-[44px] pl-10 pr-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm"
                        />
                      </div>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                        <input
                          type={showSignupPassword ? 'text' : 'password'}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="पासवर्ड (कम से कम 6 अक्षर)"
                          autoComplete="new-password"
                          minLength={6}
                          required
                          className="w-full min-h-[44px] pl-10 pr-11 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setShowSignupPassword((v) => !v)}
                          aria-label={showSignupPassword ? 'पासवर्ड छुपाएं' : 'पासवर्ड दिखाएं'}
                          className="absolute right-2 top-1.5 w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800"
                        >
                          {showSignupPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div className="relative">
                      <FileText className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                      <input
                        type="text"
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        maxLength={300}
                        placeholder="एडमिशन अनुरोध का विवरण (आप कौन हैं / क्यों जुड़ना चाहते हैं)"
                        required
                        className="w-full min-h-[44px] pl-10 pr-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm"
                      />
                    </div>

                    <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer min-h-[36px]">
                      <input
                        type="checkbox"
                        checked={isArtist}
                        onChange={(e) => setIsArtist(e.target.checked)}
                        className="rounded accent-[#D95D24] w-4 h-4"
                      />
                      <span>मैं छत्तीसगढ़ी कलाकार / लोक रचनाकार हूँ</span>
                    </label>

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#146C53] to-[#D95D24] text-white font-semibold text-sm flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-60"
                    >
                      <span>{loading ? 'अनुरोध भेजा जा रहा है...' : 'अकाउंट बनाएं व एडमिशन रिक्वेस्ट भेजें'}</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </>
                )}
              </form>
            )}

            {/* TAB 3: ADMITTER LOGIN (FIREBASE CLOUD ADMIN + LOCAL MOBILE FALLBACK) */}
            {mode === 'admitter' && (
              <div className="space-y-3.5">
                {/* Primary Cloud Admitter Access (works identically on Preview & GitHub Pages) */}
                <div className="p-3.5 rounded-2xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 space-y-2.5">
                  <div className="flex items-start gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-[#146C53]/12 text-[#146C53] dark:text-emerald-400 flex items-center justify-center shrink-0">
                      <ShieldCheck className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-white">
                        क्लाउड एडमिटर लॉगिन (GitHub Pages व Preview के लिए)
                      </p>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                        GitHub Pages पर एडमिटर पैनल खोलने के लिए अपने एडमिटर Google/ईमेल खाते से लॉगिन करें।
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleGoogleCloudLogin}
                    disabled={cloudLoading || loading}
                    className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-[#146C53] text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-60"
                  >
                    <Cloud className="w-4 h-4 shrink-0" />
                    <span>
                      {cloudLoading
                        ? 'एडमिटर क्लाउड से जुड़ रहा है...'
                        : 'Google से एडमिटर लॉगिन करें'}
                    </span>
                  </button>
                </div>

                <form onSubmit={handleAdmitterSubmit} className="space-y-3">
                  <div className="flex items-center gap-3 p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60">
                    <div className="w-11 h-11 rounded-full overflow-hidden bg-amber-200 dark:bg-amber-900 shrink-0 flex items-center justify-center font-bold text-[#D95D24]">
                      {admitterAvatar ? (
                        <ResolvedImg src={admitterAvatar} alt={admitterNameHint} className="w-full h-full object-cover" />
                      ) : (
                        <ShieldCheck className="w-5 h-5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-bold text-amber-950 dark:text-amber-200 truncate">
                        {admitterClaimed === false
                          ? staticHost
                            ? 'लोकल ब्राउज़र एडमिटर सेटअप (ऑफलाइन मोड)'
                            : 'प्रथम बार एडमिटर सेटअप व लॉगिन'
                          : `${admitterNameHint} — एडमिटर प्रवेश`}
                      </p>
                      <p className="text-[11px] text-amber-800 dark:text-amber-300 leading-snug">
                        {admitterClaimed === false
                          ? staticHost
                            ? 'यहाँ लोकल मोबाइल व पासवर्ड केवल इसी ब्राउज़र के लिए सेट होगा — सभी जगह के डेटा के लिए ऊपर Google से लॉगिन करें।'
                            : 'अपना मोबाइल नंबर और पासवर्ड सेट करके एडमिटर पैनल सक्रिय करें।'
                          : 'एडमिटर ईमेल (क्लाउड) या मोबाइल नंबर और पासवर्ड से प्रवेश करें।'}
                      </p>
                    </div>
                  </div>

                  {admitterClaimed === false && (
                    <div className="relative">
                      <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                      <input
                        type="text"
                        value={admitterDisplayName}
                        onChange={(e) => setAdmitterDisplayName(e.target.value)}
                        placeholder="एडमिटर का नाम"
                        maxLength={80}
                        className="w-full min-h-[44px] pl-10 pr-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm"
                      />
                    </div>
                  )}

                  <div className="relative">
                    <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                    <input
                      type="text"
                      value={admitterMobile}
                      onChange={(e) => setAdmitterMobile(e.target.value)}
                      placeholder="एडमिटर मोबाइल नंबर या ईमेल"
                      autoComplete="username"
                      required
                      className="w-full min-h-[44px] pl-10 pr-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm focus:outline-none focus:ring-2 focus:ring-[#D95D24]"
                    />
                  </div>

                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                    <input
                      type={showAdmitterPassword ? 'text' : 'password'}
                      value={admitterPassword}
                      onChange={(e) => setAdmitterPassword(e.target.value)}
                      placeholder="एडमिटर पासवर्ड"
                      autoComplete="current-password"
                      required
                      className="w-full min-h-[44px] pl-10 pr-11 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm focus:outline-none focus:ring-2 focus:ring-[#D95D24]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAdmitterPassword((v) => !v)}
                      aria-label={showAdmitterPassword ? 'पासवर्ड छुपाएं' : 'पासवर्ड दिखाएं'}
                      className="absolute right-2 top-1.5 w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800"
                    >
                      {showAdmitterPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  <button
                    type="submit"
                    disabled={loading || cloudLoading || admitterClaimed === null}
                    className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#D95D24] via-[#E87A2B] to-[#146C53] text-white font-semibold text-sm flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-60"
                  >
                    <span>
                      {loading || cloudLoading
                        ? 'प्रवेश हो रहा है...'
                        : admitterClaimed === false
                          ? 'लोकल एडमिटर पासवर्ड सेट करें व लॉगिन करें'
                          : 'एडमिटर पैनल खोलें'}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
};
