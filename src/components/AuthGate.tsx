import React, { useEffect, useRef, useState } from 'react';
import { BrandLogo } from './BrandLogo';
import {
  checkEmailVerificationCloud,
  checkUsernameAvailabilityCloud,
  clearPendingLinkCredential,
  clearPendingSignupAvatar,
  consumeLastRedirectError,
  getFirebaseAuthorizedDomainsConsoleUrl,
  getFirebaseSignInProvidersConsoleUrl,
  getPendingLinkEmail,
  registerWithEmailCloud,
  resendVerificationEmailCloud,
  sendPasswordResetCloud,
  signInWithEmailCloud,
  signInWithGoogleCloud,
  signInWithGoogleForSignup,
  signOutFirebaseCloud,
  updateOnboardingProfileCloud,
} from '../services/firebaseCloudBridge';
import { resolveBackgroundPresentation } from '../utils/accessControl';
import {
  formatFirebaseAuthError,
  getPasswordStrength,
  getVisibleSignupSteps,
  normalizeUsernameInput,
  parseLoginIdentifier,
  suggestUsernameFromSeed,
  validateSignupStep,
  validateUsernameFormat,
  type SignupMethod,
  type SignupStepNumber,
} from '../utils/authHelpers';
import { useResolvedMediaUrl } from '../hooks/useResolvedMediaUrl';
import { ResolvedImg } from './ResolvedMedia';
import {
  FIELD_LIMITS,
  type AppSettings,
  type UserPublic,
} from '../types';
import {
  AtSign,
  Lock,
  User as UserIcon,
  Phone,
  MapPin,
  Sun,
  Moon,
  AlertCircle,
  Mail,
  Eye,
  EyeOff,
  CheckCircle2,
  RefreshCw,
  Camera,
  ArrowLeft,
  ArrowRight,
  ShieldCheck,
  Cloud,
  Music,
  Sparkles,
  Loader2,
  XCircle,
  Info,
} from 'lucide-react';

interface AuthGateProps {
  theme: 'light' | 'dark';
  appSettings: AppSettings;
  onToggleTheme: () => void;
  onAuthenticated: (user: UserPublic, options?: { fromAdminEntry?: boolean }) => void;
}

type AuthView = 'login' | 'admin' | 'signup' | 'reset';

const GoogleMark: React.FC = () => (
  <svg
    className="w-5 h-5 shrink-0 block"
    viewBox="0 0 24 24"
    width="20"
    height="20"
    aria-hidden="true"
    focusable="false"
  >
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
);

export const AuthGate: React.FC<AuthGateProps> = ({
  theme,
  appSettings,
  onToggleTheme,
  onAuthenticated,
}) => {
  const [view, setView] = useState<AuthView>('login');
  const [resetReturnView, setResetReturnView] = useState<'login' | 'admin'>('login');

  // Shared Firebase Auth fields
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // 5-Step Registration state
  const [signupStep, setSignupStep] = useState<SignupStepNumber>(1);
  const [signupMethod, setSignupMethod] = useState<SignupMethod | null>(null);
  const [googleSignupUser, setGoogleSignupUser] = useState<UserPublic | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [usernameCheckState, setUsernameCheckState] = useState<
    'idle' | 'checking' | 'available' | 'taken' | 'invalid' | 'rules_pending'
  >('idle');
  const [usernameCheckMessage, setUsernameCheckMessage] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('रायपुर');
  const [bio, setBio] = useState('');
  const [isArtist, setIsArtist] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState('');
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const [completedUser, setCompletedUser] = useState<UserPublic | null>(null);

  // Status & feedback
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [pendingVerifyEmail, setPendingVerifyEmail] = useState('');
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

  // Surface any Google OAuth redirect error captured during app boot
  useEffect(() => {
    const redirectErr = consumeLastRedirectError();
    if (redirectErr) {
      const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';
      const formatted = formatFirebaseAuthError(redirectErr, currentHost);
      setError(formatted.message);
      setUnauthorizedDomain(formatted.isUnauthorizedDomain ? currentHost || 'this-domain' : '');
      setProviderDisabled(formatted.isProviderDisabled);
    }
  }, []);

  // Debounced real-time Username availability check on Step 3
  useEffect(() => {
    if (view !== 'signup' || signupStep !== 3) return;
    const raw = username.trim();
    if (!raw) {
      setUsernameCheckState('idle');
      setUsernameCheckMessage('');
      return;
    }
    const formatCheck = validateUsernameFormat(raw);
    if (!formatCheck.ok) {
      setUsernameCheckState('invalid');
      setUsernameCheckMessage(formatCheck.error);
      return;
    }
    let cancelled = false;
    setUsernameCheckState('checking');
    setUsernameCheckMessage('उपलब्धता जांची जा रही है...');
    const timer = window.setTimeout(async () => {
      try {
        const res = await checkUsernameAvailabilityCloud(
          formatCheck.normalized,
          googleSignupUser?.uid
        );
        if (cancelled) return;
        if (res.reason === 'taken') {
          setUsernameCheckState('taken');
          setUsernameCheckMessage(
            res.error || 'यह Username पहले से लिया जा चुका है। कृपया कोई दूसरा चुनें।'
          );
        } else if (res.reason === 'rules_pending') {
          setUsernameCheckState('rules_pending');
          setUsernameCheckMessage(
            'फॉर्मेट सही है। Firebase Firestore Rules अपडेट होने के बाद ग्लोबल Username लॉगिन चालू होगा।'
          );
        } else if (res.available) {
          setUsernameCheckState('available');
          setUsernameCheckMessage(`@${res.normalized} उपलब्ध है!`);
        } else {
          setUsernameCheckState('invalid');
          setUsernameCheckMessage(res.error || 'कृपया सही Username दर्ज करें।');
        }
      } catch {
        if (!cancelled) {
          setUsernameCheckState('idle');
          setUsernameCheckMessage('');
        }
      }
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [username, view, signupStep, googleSignupUser?.uid]);

  const resetSignupWizard = async (shouldSignOutPendingGoogle = false) => {
    if (shouldSignOutPendingGoogle && googleSignupUser && !completedUser) {
      await signOutFirebaseCloud();
    }
    setSignupStep(1);
    setSignupMethod(null);
    setGoogleSignupUser(null);
    setCompletedUser(null);
    setUsername('');
    setUsernameCheckState('idle');
    setUsernameCheckMessage('');
    setConfirmPassword('');
    setBio('');
    setTermsAccepted(false);
  };

  const switchView = (next: AuthView) => {
    clearFeedback();
    if (view === 'signup' && next !== 'signup' && googleSignupUser && !completedUser) {
      void signOutFirebaseCloud();
      setGoogleSignupUser(null);
    }
    if (next === 'reset') {
      setResetReturnView(view === 'admin' ? 'admin' : 'login');
    }
    if (next !== 'login' && next !== 'admin') {
      clearPendingLinkCredential();
    }
    if (next === 'signup') {
      setSignupStep(1);
      setSignupMethod(null);
      setCompletedUser(null);
      setGoogleSignupUser(null);
      setUsername('');
      setUsernameCheckState('idle');
      setUsernameCheckMessage('');
      setConfirmPassword('');
      setTermsAccepted(false);
      setPendingVerifyEmail('');
    }
    setView(next);
  };

  const applyFirebaseError = (err: unknown, fallbackEmail = '') => {
    const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';
    const formatted = formatFirebaseAuthError(err, currentHost);
    if (formatted.isRedirectInfo) {
      setNotice(formatted.message);
      setError('');
      return;
    }
    setError(formatted.message);
    setUnauthorizedDomain(formatted.isUnauthorizedDomain ? currentHost || 'this-domain' : '');
    setProviderDisabled(formatted.isProviderDisabled);
    if (formatted.needsVerification && fallbackEmail) {
      setPendingVerifyEmail(fallbackEmail);
    }
    if (formatted.needsAccountLink) {
      const conflictEmail = getPendingLinkEmail();
      if (conflictEmail) {
        setLoginIdentifier(conflictEmail);
        setEmail(conflictEmail);
      }
      setView('login');
    }
  };

  useEffect(() => {
    return () => {
      if (avatarPreview) {
        URL.revokeObjectURL(avatarPreview);
      }
      clearPendingSignupAvatar();
    };
  }, [avatarPreview]);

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
    if (avatarPreview) {
      URL.revokeObjectURL(avatarPreview);
    }
    setAvatarFile(file);
    setAvatarPreview(URL.createObjectURL(file));
    setError('');
  };

  // --- Shared Google Sign-In (User Login & Admin Login) ---
  const handleGoogleSignIn = async (fromAdminEntry: boolean) => {
    clearFeedback();
    setGoogleLoading(true);
    try {
      const user = await signInWithGoogleCloud();
      if (fromAdminEntry && user.role !== 'admitter') {
        await signOutFirebaseCloud();
        setError(
          'इस Google खाते के पास एडमिटर (Admin) अधिकार नहीं हैं। सामान्य सदस्य लॉगिन के लिए "सामान्य लॉगिन पर वापस जाएं" चुनें।'
        );
        return;
      }
      setPendingVerifyEmail('');
      onAuthenticated(user, { fromAdminEntry });
    } catch (err) {
      applyFirebaseError(err);
    } finally {
      setGoogleLoading(false);
    }
  };

  // --- Shared Username OR Gmail + Password Login (User Login & Admin Login) ---
  const handleLoginSubmit = async (e: React.FormEvent, fromAdminEntry: boolean) => {
    e.preventDefault();
    clearFeedback();
    const parsed = parseLoginIdentifier(loginIdentifier);
    if (parsed.kind === 'invalid') {
      setError(parsed.error);
      return;
    }
    if (password.length < 6) {
      setError('पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।');
      return;
    }

    setLoading(true);
    try {
      const user = await signInWithEmailCloud(loginIdentifier, password);
      if (fromAdminEntry && user.role !== 'admitter') {
        await signOutFirebaseCloud();
        setError(
          'इस खाते के पास एडमिटर (Admin) अधिकार नहीं हैं। सामान्य सदस्य के रूप में जुड़ने के लिए "सामान्य लॉगिन पर वापस जाएं" चुनें।'
        );
        return;
      }
      setPendingVerifyEmail('');
      onAuthenticated(user, { fromAdminEntry });
    } catch (err) {
      applyFirebaseError(err, parsed.kind === 'email' ? parsed.value : '');
    } finally {
      setLoading(false);
    }
  };

  // --- 5-Step Registration Handlers ---
  const visibleSteps = getVisibleSignupSteps(signupMethod);
  const currentStepIdx = Math.max(0, visibleSteps.indexOf(signupStep));
  const totalWizardSteps = visibleSteps.length;
  const passwordStrength = getPasswordStrength(password);

  const ensureSuggestedUsername = (nameSeed: string, emailSeed = '') => {
    if (!username.trim()) {
      setUsername(suggestUsernameFromSeed(nameSeed, emailSeed));
    }
  };

  const handleSignupNextStep = async (targetMethod?: SignupMethod) => {
    clearFeedback();
    const effectiveMethod = targetMethod || signupMethod;
    const isUsernameAvailable =
      usernameCheckState === 'taken'
        ? false
        : usernameCheckState === 'available' || usernameCheckState === 'rules_pending'
          ? true
          : null;

    const validation = validateSignupStep(signupStep, effectiveMethod, {
      displayName,
      email,
      username,
      usernameAvailable: isUsernameAvailable,
      password,
      confirmPassword,
      phone,
      bio,
      termsAccepted,
    });
    if (!validation.ok) {
      setError(validation.error);
      return;
    }

    if (signupStep === 1) {
      setSignupStep(2);
      return;
    }
    if (signupStep === 2) {
      setSignupMethod('email');
      ensureSuggestedUsername(displayName, email);
      setSignupStep(3);
      return;
    }
    if (signupStep === 3) {
      // Perform final authoritative availability check before advancing
      setLoading(true);
      try {
        const res = await checkUsernameAvailabilityCloud(username, googleSignupUser?.uid);
        if (!res.available) {
          setUsernameCheckState(res.reason === 'taken' ? 'taken' : 'invalid');
          setUsernameCheckMessage(res.error || 'यह Username उपलब्ध नहीं है।');
          setError(res.error || 'यह Username उपलब्ध नहीं है।');
          return;
        }
        setUsername(res.normalized);
        setUsernameCheckState(res.reason === 'rules_pending' ? 'rules_pending' : 'available');
        // Google users skip Step 4 (Password) automatically!
        setSignupStep(effectiveMethod === 'google' ? 5 : 4);
      } catch (err) {
        applyFirebaseError(err);
      } finally {
        setLoading(false);
      }
      return;
    }
    if (signupStep === 4) {
      setSignupStep(5);
    }
  };

  const handleSignupPrevStep = () => {
    clearFeedback();
    if (signupStep === 1) {
      void resetSignupWizard(true);
      setView('login');
      return;
    }
    if (signupStep === 5 && signupMethod === 'google') {
      setSignupStep(3);
      return;
    }
    setSignupStep((s) => Math.max(1, s - 1) as SignupStepNumber);
  };

  const handleSignupGoogleConnect = async () => {
    clearFeedback();
    if (!appSettings.allowRegistrations) {
      setError('एडमिटर द्वारा नए पंजीकरण अभी अस्थायी रूप से बंद किए गए हैं।');
      return;
    }
    setGoogleLoading(true);
    try {
      const { user, isNewUser } = await signInWithGoogleForSignup(displayName.trim());
      if (!isNewUser) {
        // Existing Google account detected — log right in with zero duplicate accounts!
        onAuthenticated(user, { fromAdminEntry: false });
        return;
      }
      setGoogleSignupUser(user);
      setSignupMethod('google');
      setEmail(user.mobile || '');
      const seedName = displayName.trim() || user.displayName || '';
      if (!displayName.trim() && user.displayName) {
        setDisplayName(user.displayName);
      }
      setUsername(
        user.username && user.username.length >= 3
          ? normalizeUsernameInput(user.username)
          : suggestUsernameFromSeed(seedName, user.mobile || '')
      );
      setNotice('Google अकाउंट जुड़ गया! अब अपना यूनीक Username चुनें — अलग पासवर्ड की जरूरत नहीं है।');
      setSignupStep(3);
    } catch (err) {
      applyFirebaseError(err);
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleSignupFinalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const validation = validateSignupStep(5, signupMethod, {
      displayName,
      email,
      username,
      usernameAvailable: usernameCheckState === 'taken' ? false : true,
      password,
      confirmPassword,
      phone,
      bio,
      termsAccepted,
    });
    if (!validation.ok) {
      setError(validation.error);
      return;
    }

    if (!appSettings.allowRegistrations && !googleSignupUser) {
      setError('एडमिटर द्वारा नए पंजीकरण अभी अस्थायी रूप से बंद किए गए हैं।');
      return;
    }

    const cleanUsername = normalizeUsernameInput(username);
    setLoading(true);
    try {
      if (signupMethod === 'google' && googleSignupUser) {
        const updatedUser = await updateOnboardingProfileCloud({
          displayName: displayName.trim(),
          username: cleanUsername,
          bio: bio.trim(),
          phone: phone.trim(),
          city: city.trim() || 'छत्तीसगढ़',
          isArtist,
          reason: bio.trim() || 'Google क्लाउड अकाउंट द्वारा नया सदस्य एडमिशन अनुरोध।',
          avatarFile,
        });
        setCompletedUser(updatedUser);
        setSignupStep(6);
        setNotice('बधाई हो! आपका हमर सुरता अकाउंट तैयार हो गया है।');
        return;
      }

      const cleanEmail = email.trim().toLowerCase();
      const res = await registerWithEmailCloud({
        displayName: displayName.trim(),
        username: cleanUsername,
        email: cleanEmail,
        password,
        phone: phone.trim(),
        city: city.trim() || 'छत्तीसगढ़',
        bio: bio.trim(),
        isArtist,
        reason: bio.trim() || 'Firebase क्लाउड अकाउंट द्वारा नया सदस्य एडमिशन अनुरोध।',
        avatarFile,
      });
      setPendingVerifyEmail(res.email);
      setSignupStep(6);
      setNotice(
        `अकाउंट बन गया! ${res.email} पर सत्यापन (Verification) लिंक भेजा गया है। Spam / Promotions फ़ोल्डर भी जांच लें।`
      );
    } catch (err) {
      applyFirebaseError(err, email.trim().toLowerCase());
    } finally {
      setLoading(false);
    }
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const parsed = parseLoginIdentifier(loginIdentifier);
    if (parsed.kind === 'invalid') {
      setError(parsed.error);
      return;
    }
    setLoading(true);
    try {
      const { sentToLabel } = await sendPasswordResetCloud(loginIdentifier);
      setNotice(
        `${sentToLabel} पर Password Reset Link भेज दिया गया है (यह OTP नहीं, सुरक्षित ईमेल लिंक है)। कृपया इनबॉक्स, Spam और Promotions फ़ोल्डर जांचें।`
      );
    } catch (err) {
      applyFirebaseError(err);
    } finally {
      setLoading(false);
    }
  };

  const handleResendVerification = async () => {
    clearFeedback();
    setLoading(true);
    try {
      await resendVerificationEmailCloud();
      setNotice('सत्यापन ईमेल दोबारा भेज दिया गया है। कृपया इनबॉक्स, Spam और Promotions फ़ोल्डर जांचें।');
    } catch (err) {
      applyFirebaseError(err, pendingVerifyEmail);
    } finally {
      setLoading(false);
    }
  };

  const handleCheckVerification = async () => {
    clearFeedback();
    setLoading(true);
    try {
      const user = await checkEmailVerificationCloud();
      setPendingVerifyEmail('');
      onAuthenticated(user, { fromAdminEntry: view === 'admin' });
    } catch (err) {
      applyFirebaseError(err, pendingVerifyEmail);
    } finally {
      setLoading(false);
    }
  };

  const isBusy = loading || googleLoading;
  const bgPresentation = resolveBackgroundPresentation(appSettings, theme);
  const resolvedBgUrl = useResolvedMediaUrl(bgPresentation.backgroundImageUrl);

  const isAdminView = view === 'admin';
  const showPasswordToggleButton = (
    <button
      type="button"
      onClick={() => setShowPassword((v) => !v)}
      aria-label={showPassword ? 'पासवर्ड छुपाएं' : 'पासवर्ड दिखाएं'}
      className="absolute right-2 top-1.5 w-9 h-9 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors"
    >
      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
    </button>
  );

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

      {/* Minimal Top Bar */}
      <header className="relative z-10 w-full max-w-6xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-end">
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label="थीम बदलें"
          className="min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-white/85 dark:bg-[#171A21]/85 backdrop-blur-md flex items-center gap-2 text-xs sm:text-sm font-medium hover:bg-white dark:hover:bg-[#1E222B] transition-colors whitespace-nowrap shrink-0"
        >
          {theme === 'dark' ? (
            <Sun className="w-4 h-4 text-amber-400" />
          ) : (
            <Moon className="w-4 h-4 text-slate-700" />
          )}
          <span className="hidden sm:inline">{theme === 'dark' ? 'लाइट थीम' : 'डार्क थीम'}</span>
        </button>
      </header>

      <main className="relative z-10 flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 pb-8 sm:pb-12 flex items-center justify-center">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* Desktop Brand Showcase */}
          <section className="hidden lg:flex lg:col-span-6 flex-col space-y-7">
            <div className="space-y-4">
              <p className="text-sm font-semibold text-[#146C53] dark:text-emerald-400">
                छत्तीसगढ़ी संस्कृति · एक ही सुरक्षित अकाउंट
              </p>
              <h1 className="text-4xl font-bold leading-tight text-slate-950 dark:text-white max-w-lg [text-wrap:balance]">
                {appSettings.welcomeTitle}
              </h1>
              <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-md">
                {appSettings.appTagline} — Username, Gmail या Google से एक ही Firebase खाते में जुड़ें और अपनी फ़ोटो, रील्स, लोकगीत व यादें हर डिवाइस पर संजोएं।
              </p>
            </div>

            <div className="grid grid-cols-3 gap-3.5 max-w-xl">
              <div className="rounded-2xl overflow-hidden border border-white/70 dark:border-slate-800 bg-white/85 dark:bg-[#171A21]/85">
                <div className="h-28 bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <ResolvedImg
                    src="./src/assets/images/cg_chitrakote_falls_1797066204959.jpg"
                    alt="बस्तर चित्रकोट जलप्रपात"
                    className="w-full h-full object-cover"
                  />
                </div>
                <p className="p-2.5 text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <Cloud className="w-3.5 h-3.5 text-[#146C53] shrink-0" />
                  <span className="truncate">क्लाउड गैलरी</span>
                </p>
              </div>
              <div className="rounded-2xl overflow-hidden border border-white/70 dark:border-slate-800 bg-white/85 dark:bg-[#171A21]/85">
                <div className="h-28 bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <ResolvedImg
                    src="./src/assets/images/cg_folk_music_1797066206089.jpg"
                    alt="छत्तीसगढ़ी लोकसंगीत"
                    className="w-full h-full object-cover"
                  />
                </div>
                <p className="p-2.5 text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <Music className="w-3.5 h-3.5 text-[#D95D24] shrink-0" />
                  <span className="truncate">श्लोक व गीत</span>
                </p>
              </div>
              <div className="rounded-2xl overflow-hidden border border-white/70 dark:border-slate-800 bg-white/85 dark:bg-[#171A21]/85">
                <div className="h-28 bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <ResolvedImg
                    src="./src/assets/images/cg_dhokra_art_1797066204813.jpg"
                    alt="बस्तर ढोकरा कला"
                    className="w-full h-full object-cover"
                  />
                </div>
                <p className="p-2.5 text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#D95D24] shrink-0" />
                  <span className="truncate">सुरक्षित प्रवेश</span>
                </p>
              </div>
            </div>
          </section>

          {/* UNIFIED AUTH CARD */}
          <section className="lg:col-span-6 w-full max-w-[436px] mx-auto">
            <div className="bg-white/95 dark:bg-[#171A21]/95 backdrop-blur-xl border border-slate-200/90 dark:border-slate-800 rounded-3xl px-6 py-7 sm:px-8 sm:py-8 shadow-xl space-y-5">
              {/* App Logo & View Title */}
              <div className="flex flex-col items-center text-center space-y-2">
                {isAdminView ? (
                  <div className="flex flex-col items-center gap-2">
                    <div className="w-12 h-12 rounded-2xl bg-[#D95D24]/12 dark:bg-[#D95D24]/20 text-[#D95D24] flex items-center justify-center">
                      <ShieldCheck className="w-6 h-6" />
                    </div>
                    <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                      एडमिटर (Admin) लॉगिन
                    </h2>
                  </div>
                ) : (
                  <BrandLogo size="lg" />
                )}

                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                  {view === 'login'
                    ? 'अपनी यादों और समुदाय से जुड़ें'
                    : view === 'admin'
                      ? 'केवल अधिकृत एडमिटर खातों के लिए सुरक्षित प्रवेश'
                      : view === 'signup'
                        ? signupStep === 6
                          ? 'आपका स्वागत है!'
                          : 'नया हमर सुरता अकाउंट बनाएं'
                        : 'पासवर्ड रीसेट लिंक प्राप्त करें'}
                </p>
              </div>

              {/* 5-Step Progress Indicator (Signup Steps 1-5) */}
              {view === 'signup' && signupStep <= 5 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    <span>
                      STEP {currentStepIdx + 1} / {totalWizardSteps}
                    </span>
                    <span className="text-[#146C53] dark:text-emerald-400">
                      {signupStep === 1 && 'पूरा नाम'}
                      {signupStep === 2 && 'Login Method'}
                      {signupStep === 3 && 'Unique Username'}
                      {signupStep === 4 && 'पासवर्ड'}
                      {signupStep === 5 && 'प्रोफ़ाइल सेटअप'}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#146C53] transition-all duration-300"
                      style={{
                        width: `${Math.round(((currentStepIdx + 1) / totalWizardSteps) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Feedback Banners */}
              {notice && (
                <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200 text-xs leading-relaxed flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{notice}</span>
                </div>
              )}

              {error && (
                <div className="p-3 rounded-2xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-xs leading-relaxed flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {/* VIEW 1: NORMAL USER LOGIN & DEDICATED ADMIN LOGIN */}
              {(view === 'login' || view === 'admin') && (
                <div className="space-y-4">
                  <button
                    type="button"
                    onClick={() => handleGoogleSignIn(isAdminView)}
                    disabled={isBusy}
                    className="w-full min-h-[48px] px-4 py-2.5 rounded-2xl bg-white dark:bg-[#11141B] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-semibold text-sm flex items-center justify-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/80 active:scale-[0.99] transition-all disabled:opacity-60 shadow-sm"
                  >
                    <GoogleMark />
                    <span>
                      {googleLoading
                        ? 'Google से जुड़ रहा है...'
                        : isAdminView
                          ? 'Google से एडमिटर लॉगिन'
                          : 'Continue with Google'}
                    </span>
                  </button>

                  <div className="flex items-center gap-3 text-xs text-slate-400">
                    <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                    <span>या</span>
                    <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                  </div>

                  <form
                    onSubmit={(e) => handleLoginSubmit(e, isAdminView)}
                    className="space-y-3.5"
                  >
                    <div className="relative">
                      <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                      <input
                        type="text"
                        value={loginIdentifier}
                        onChange={(e) => setLoginIdentifier(e.target.value)}
                        placeholder={
                          isAdminView
                            ? 'Admin Gmail या Username'
                            : 'Username या Gmail पता'
                        }
                        autoComplete="username"
                        autoCapitalize="none"
                        spellCheck={false}
                        required
                        className="w-full min-h-[46px] pl-10 pr-3.5 py-2 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-[#11141B] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#146C53]"
                      />
                    </div>

                    <div className="space-y-2">
                      <div className="relative">
                        <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                        <input
                          type={showPassword ? 'text' : 'password'}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="पासवर्ड"
                          autoComplete="current-password"
                          required
                          minLength={6}
                          className="w-full min-h-[46px] pl-10 pr-11 py-2 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-[#11141B] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#146C53]"
                        />
                        {showPasswordToggleButton}
                      </div>

                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-500 dark:text-slate-400">
                          {isAdminView ? 'अधिकृत एडमिटर केवल' : 'उदा. tarun123 या name@gmail.com'}
                        </span>
                        <button
                          type="button"
                          onClick={() => switchView('reset')}
                          className="font-medium text-[#146C53] dark:text-emerald-400 hover:underline py-1 shrink-0"
                        >
                          {isAdminView ? 'Admin पासवर्ड रीसेट?' : 'पासवर्ड भूल गए?'}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isBusy}
                      className={`w-full min-h-[48px] px-4 py-2.5 rounded-2xl text-white font-semibold text-sm active:scale-[0.99] transition-all disabled:opacity-60 ${
                        isAdminView
                          ? 'bg-[#D95D24] hover:bg-[#c24f1c]'
                          : 'bg-[#146C53] hover:bg-[#0f5a44]'
                      }`}
                    >
                      {loading
                        ? 'सत्यापन हो रहा है...'
                        : isAdminView
                          ? 'एडमिटर डैशबोर्ड खोलें'
                          : 'लॉगिन करें'}
                    </button>
                  </form>

                  {/* Footer Actions */}
                  {isAdminView ? (
                    <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800 space-y-2 text-center">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        सुरक्षा: सामान्य यूज़र अकाउंट एडमिटर पैनल नहीं खोल सकते।
                      </p>
                      <button
                        type="button"
                        onClick={() => switchView('login')}
                        className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300 hover:text-[#146C53] dark:hover:text-emerald-400"
                      >
                        <ArrowLeft className="w-4 h-4" />
                        <span>सामान्य लॉगिन पर वापस जाएं</span>
                      </button>
                    </div>
                  ) : (
                    <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800 space-y-3 text-center">
                      <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                        नए सदस्य हैं?{' '}
                        <button
                          type="button"
                          onClick={() => switchView('signup')}
                          className="font-semibold text-[#146C53] dark:text-emerald-400 hover:underline"
                        >
                          नया अकाउंट बनाएं
                        </button>
                      </p>

                      <div>
                        <button
                          type="button"
                          onClick={() => switchView('admin')}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-[#D95D24] dark:hover:text-amber-400 transition-colors"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>एडमिटर (Admin) लॉगिन</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* VIEW 2: 5-STEP REGISTRATION WIZARD */}
              {view === 'signup' && (
                <div className="space-y-4">
                  {/* STEP 1: Full Name */}
                  {signupStep === 1 && (
                    <div className="space-y-4">
                      <div className="space-y-1">
                        <h3 className="text-base font-bold text-slate-900 dark:text-white">
                          STEP 1 · आपका पूरा नाम
                        </h3>
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          यह नाम आपकी हमर सुरता प्रोफ़ाइल पर दिखाई देगा।
                        </p>
                      </div>
                      <div className="relative">
                        <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                        <input
                          type="text"
                          value={displayName}
                          onChange={(e) => setDisplayName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleSignupNextStep();
                            }
                          }}
                          placeholder="पूरा नाम (उदा. तरुण सिंगपुर)"
                          maxLength={FIELD_LIMITS.displayNameMax}
                          autoFocus
                          className="w-full min-h-[48px] pl-10 pr-3.5 py-2 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-[#11141B] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#146C53]"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleSignupNextStep()}
                        className="w-full min-h-[48px] px-4 py-2.5 rounded-2xl bg-[#146C53] text-white font-semibold text-sm flex items-center justify-center gap-2 hover:bg-[#0f5a44] active:scale-[0.99] transition-all"
                      >
                        <span>आगे बढ़ें</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </div>
                  )}

                  {/* STEP 2: Login Method (Google or Email) */}
                  {signupStep === 2 && (
                    <div className="space-y-4">
                      <div className="space-y-1">
                        <h3 className="text-base font-bold text-slate-900 dark:text-white">
                          STEP 2 · Login Method चुनें
                        </h3>
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          Google चुनने पर अलग पासवर्ड बनाने की जरूरत नहीं होगी।
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={handleSignupGoogleConnect}
                        disabled={isBusy}
                        className="w-full min-h-[48px] px-4 py-2.5 rounded-2xl bg-white dark:bg-[#11141B] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-semibold text-sm flex items-center justify-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/80 active:scale-[0.99] transition-all disabled:opacity-60 shadow-sm"
                      >
                        <GoogleMark />
                        <span>
                          {googleLoading
                            ? 'Google से जुड़ रहा है...'
                            : 'Continue with Google'}
                        </span>
                      </button>

                      <div className="flex items-center gap-3 text-xs text-slate-400">
                        <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                        <span>या Gmail से रजिस्टर करें</span>
                        <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                      </div>

                      <div className="relative">
                        <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                        <input
                          type="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleSignupNextStep('email');
                            }
                          }}
                          placeholder="आपका Gmail पता (उदा. name@gmail.com)"
                          autoComplete="email"
                          className="w-full min-h-[48px] pl-10 pr-3.5 py-2 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-[#11141B] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#146C53]"
                        />
                      </div>

                      <div className="flex gap-2.5">
                        <button
                          type="button"
                          onClick={handleSignupPrevStep}
                          className="min-h-[46px] px-4 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          पीछे
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleSignupNextStep('email')}
                          disabled={isBusy}
                          className="flex-1 min-h-[46px] px-4 rounded-2xl bg-[#146C53] text-white font-semibold text-sm flex items-center justify-center gap-2 hover:bg-[#0f5a44] disabled:opacity-60"
                        >
                          <span>Register with Email</span>
                          <ArrowRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}

                  {/* STEP 3: Unique Username */}
                  {signupStep === 3 && (
                    <div className="space-y-4">
                      <div className="space-y-1">
                        <h3 className="text-base font-bold text-slate-900 dark:text-white">
                          STEP 3 · Unique Username चुनें
                        </h3>
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          यह आपका विशेष लॉगिन नाम होगा (उदा. tarun123 या tarun_singpur)। बाद में Profile Settings से बदल भी सकते हैं।
                        </p>
                      </div>

                      <div className="space-y-2">
                        <div className="relative">
                          <AtSign className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                          <input
                            type="text"
                            value={username}
                            onChange={(e) => setUsername(normalizeUsernameInput(e.target.value))}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleSignupNextStep();
                              }
                            }}
                            placeholder="tarun_singpur"
                            autoCapitalize="none"
                            spellCheck={false}
                            maxLength={30}
                            autoFocus
                            className={`w-full min-h-[48px] pl-10 pr-10 py-2 rounded-2xl border bg-slate-50/80 dark:bg-[#11141B] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                              usernameCheckState === 'taken' || usernameCheckState === 'invalid'
                                ? 'border-red-400 dark:border-red-600 focus:ring-red-400'
                                : usernameCheckState === 'available'
                                  ? 'border-emerald-500 focus:ring-emerald-500'
                                  : 'border-slate-200 dark:border-slate-700 focus:ring-[#146C53]'
                            }`}
                          />
                          <span className="absolute right-3 top-3.5">
                            {usernameCheckState === 'checking' && (
                              <Loader2 className="w-4 h-4 animate-spin text-slate-400" />
                            )}
                            {usernameCheckState === 'available' && (
                              <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                            )}
                            {(usernameCheckState === 'taken' || usernameCheckState === 'invalid') && (
                              <XCircle className="w-4 h-4 text-red-500" />
                            )}
                            {usernameCheckState === 'rules_pending' && (
                              <Info className="w-4 h-4 text-amber-500" />
                            )}
                          </span>
                        </div>

                        {usernameCheckMessage && (
                          <p
                            className={`text-[11px] font-medium px-1 leading-snug ${
                              usernameCheckState === 'available'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : usernameCheckState === 'taken' || usernameCheckState === 'invalid'
                                  ? 'text-red-600 dark:text-red-400'
                                  : usernameCheckState === 'rules_pending'
                                    ? 'text-amber-700 dark:text-amber-300'
                                    : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {usernameCheckMessage}
                          </p>
                        )}
                      </div>

                      <div className="flex gap-2.5">
                        <button
                          type="button"
                          onClick={handleSignupPrevStep}
                          className="min-h-[46px] px-4 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          पीछे
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleSignupNextStep()}
                          disabled={
                            isBusy ||
                            usernameCheckState === 'checking' ||
                            usernameCheckState === 'taken' ||
                            usernameCheckState === 'invalid'
                          }
                          className="flex-1 min-h-[46px] px-4 rounded-2xl bg-[#146C53] text-white font-semibold text-sm flex items-center justify-center gap-2 hover:bg-[#0f5a44] disabled:opacity-60"
                        >
                          <span>{loading ? 'जांचा जा रहा है...' : 'आगे बढ़ें'}</span>
                          <ArrowRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}

                  {/* STEP 4: Password (Email Registration Only — Google Users Skip Automatically) */}
                  {signupStep === 4 && (
                    <div className="space-y-4">
                      <div className="space-y-1">
                        <h3 className="text-base font-bold text-slate-900 dark:text-white">
                          STEP 4 · पासवर्ड बनाएं
                        </h3>
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          यह केवल हमर सुरता का पासवर्ड है (अपना Google पासवर्ड यहाँ न लिखें)। यह Firebase Authentication में सुरक्षित रहता है।
                        </p>
                      </div>

                      <div className="space-y-2.5">
                        <div className="relative">
                          <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                          <input
                            type={showPassword ? 'text' : 'password'}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="पासवर्ड (कम से कम 6 अक्षर)"
                            autoComplete="new-password"
                            minLength={6}
                            className="w-full min-h-[46px] pl-10 pr-11 py-2 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-[#11141B] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#146C53]"
                          />
                          {showPasswordToggleButton}
                        </div>

                        {password.length > 0 && (
                          <div className="space-y-1 px-1">
                            <div className="grid grid-cols-4 gap-1">
                              {[1, 2, 3, 4].map((seg) => (
                                <span
                                  key={seg}
                                  className={`h-1.5 rounded-full transition-colors ${
                                    passwordStrength.score >= seg
                                      ? passwordStrength.tone === 'weak'
                                        ? 'bg-red-500'
                                        : passwordStrength.tone === 'fair'
                                          ? 'bg-amber-500'
                                          : 'bg-[#146C53]'
                                      : 'bg-slate-200 dark:bg-slate-700'
                                  }`}
                                />
                              ))}
                            </div>
                            <p className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                              {passwordStrength.label}
                            </p>
                          </div>
                        )}

                        <div className="relative">
                          <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                          <input
                            type={showPassword ? 'text' : 'password'}
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleSignupNextStep();
                              }
                            }}
                            placeholder="Confirm Password (पासवर्ड दोबारा लिखें)"
                            autoComplete="new-password"
                            className="w-full min-h-[46px] pl-10 pr-3.5 py-2 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-[#11141B] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#146C53]"
                          />
                        </div>
                      </div>

                      <div className="flex gap-2.5">
                        <button
                          type="button"
                          onClick={handleSignupPrevStep}
                          className="min-h-[46px] px-4 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          पीछे
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleSignupNextStep()}
                          className="flex-1 min-h-[46px] px-4 rounded-2xl bg-[#146C53] text-white font-semibold text-sm flex items-center justify-center gap-2 hover:bg-[#0f5a44]"
                        >
                          <span>आगे बढ़ें</span>
                          <ArrowRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}

                  {/* STEP 5: Profile Setup & Finish Registration */}
                  {signupStep === 5 && (
                    <form onSubmit={handleSignupFinalSubmit} className="space-y-3.5">
                      <div className="space-y-1">
                        <h3 className="text-base font-bold text-slate-900 dark:text-white">
                          STEP 5 · प्रोफ़ाइल सेटअप
                        </h3>
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          प्रोफ़ाइल फ़ोटो, मोबाइल, शहर और Bio वैकल्पिक हैं — बाद में भी बदल सकते हैं।
                        </p>
                      </div>

                      <div className="flex items-center gap-3 p-2.5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 bg-slate-50/80 dark:bg-[#11141B]">
                        <div className="w-12 h-12 rounded-full overflow-hidden bg-slate-200 dark:bg-slate-800 flex items-center justify-center shrink-0">
                          {avatarPreview ? (
                            <img
                              src={avatarPreview}
                              alt="प्रोफ़ाइल फ़ोटो प्रीव्यू"
                              className="w-full h-full object-cover"
                            />
                          ) : googleSignupUser?.avatarUrl ? (
                            <img
                              src={googleSignupUser.avatarUrl}
                              alt="Google प्रोफ़ाइल फ़ोटो"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <UserIcon className="w-5 h-5 text-slate-400" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                            प्रोफ़ाइल फ़ोटो
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {avatarFile ? avatarFile.name : 'वैकल्पिक — बाद में भी बदल सकते हैं'}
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

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div className="relative">
                          <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                          <input
                            type="tel"
                            value={phone}
                            onChange={(e) => setPhone(e.target.value)}
                            placeholder="मोबाइल (वैकल्पिक)"
                            maxLength={15}
                            className="w-full min-h-[44px] pl-10 pr-3 py-2 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-[#11141B] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#146C53]"
                          />
                        </div>
                        <div className="relative">
                          <MapPin className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                          <input
                            type="text"
                            value={city}
                            onChange={(e) => setCity(e.target.value)}
                            placeholder="शहर / जिला (वैकल्पिक)"
                            maxLength={FIELD_LIMITS.cityMax}
                            className="w-full min-h-[44px] pl-10 pr-3 py-2 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-[#11141B] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#146C53]"
                          />
                        </div>
                      </div>

                      <textarea
                        rows={2}
                        value={bio}
                        onChange={(e) => setBio(e.target.value)}
                        maxLength={300}
                        placeholder="छोटा Bio / परिचय (वैकल्पिक)"
                        className="w-full px-3.5 py-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-[#11141B] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 leading-snug resize-none focus:outline-none focus:ring-2 focus:ring-[#146C53]"
                      />

                      <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer px-1">
                        <input
                          type="checkbox"
                          checked={isArtist}
                          onChange={(e) => setIsArtist(e.target.checked)}
                          className="rounded accent-[#146C53] w-4 h-4 shrink-0"
                        />
                        <span>मैं छत्तीसगढ़ी कलाकार / लोक रचनाकार हूँ</span>
                      </label>

                      <label className="flex items-start gap-2.5 text-xs text-slate-800 dark:text-slate-200 cursor-pointer px-1 pt-1">
                        <input
                          type="checkbox"
                          checked={termsAccepted}
                          onChange={(e) => setTermsAccepted(e.target.checked)}
                          className="mt-0.5 rounded accent-[#146C53] w-4 h-4 shrink-0"
                        />
                        <span>
                          मैं हमर सुरता के सम्मानजनक व सुरक्षित समुदाय नियम स्वीकार करता/करती हूँ।
                        </span>
                      </label>

                      <div className="flex gap-2.5 pt-1">
                        <button
                          type="button"
                          onClick={handleSignupPrevStep}
                          disabled={isBusy}
                          className="min-h-[46px] px-4 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60"
                        >
                          पीछे
                        </button>
                        <button
                          type="submit"
                          disabled={isBusy}
                          className="flex-1 min-h-[48px] px-4 rounded-2xl bg-[#146C53] text-white font-semibold text-sm hover:bg-[#0f5a44] active:scale-[0.99] transition-all disabled:opacity-60"
                        >
                          {loading ? 'अकाउंट तैयार हो रहा है...' : 'Finish Registration'}
                        </button>
                      </div>
                    </form>
                  )}

                  {/* STEP 6: Account Created / Email Verification */}
                  {signupStep === 6 && (
                    <div className="text-center space-y-4 py-2">
                      <div className="w-14 h-14 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-[#146C53] dark:text-emerald-400 flex items-center justify-center mx-auto">
                        <Sparkles className="w-7 h-7" />
                      </div>
                      {completedUser ? (
                        <>
                          <div className="space-y-1">
                            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                              स्वागत है, {completedUser.displayName}!
                            </h3>
                            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                              आपका Username <strong>@{completedUser.username}</strong> सुरक्षित हो गया है। अब आप सभी डिवाइस पर इसी Firebase खाते से जुड़ सकते हैं।
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => onAuthenticated(completedUser, { fromAdminEntry: false })}
                            className="w-full min-h-[48px] px-4 py-2.5 rounded-2xl bg-[#146C53] text-white font-semibold text-sm hover:bg-[#0f5a44]"
                          >
                            Home Page पर जाएं
                          </button>
                        </>
                      ) : (
                        <>
                          <div className="space-y-1.5">
                            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                              ईमेल सत्यापित (Verify) करें
                            </h3>
                            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                              हमने <strong>{pendingVerifyEmail}</strong> पर सत्यापन लिंक भेजा है। ईमेल (या Spam / Promotions फ़ोल्डर) में लिंक पर क्लिक करें, फिर नीचे दबाएं:
                            </p>
                          </div>
                          <div className="flex flex-col gap-2">
                            <button
                              type="button"
                              onClick={handleCheckVerification}
                              disabled={isBusy}
                              className="w-full min-h-[48px] px-4 rounded-2xl bg-[#146C53] text-white font-semibold text-sm flex items-center justify-center gap-2 hover:bg-[#0f5a44] disabled:opacity-60"
                            >
                              <RefreshCw className="w-4 h-4" />
                              <span>सत्यापन जांचें और Home पर जाएं</span>
                            </button>
                            <button
                              type="button"
                              onClick={handleResendVerification}
                              disabled={isBusy}
                              className="w-full min-h-[42px] px-4 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-60"
                            >
                              Verification लिंक पुनः भेजें
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  {/* Footer Return Link */}
                  {signupStep <= 5 && (
                    <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800 text-center">
                      <button
                        type="button"
                        onClick={() => switchView('login')}
                        className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300 hover:text-[#146C53] dark:hover:text-emerald-400"
                      >
                        <ArrowLeft className="w-4 h-4" />
                        <span>पहले से खाता है? लॉगिन करें</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* VIEW 3: FORGOT PASSWORD (Honest Firebase Reset Link — NO Fake OTP) */}
              {view === 'reset' && (
                <form onSubmit={handleResetSubmit} className="space-y-4">
                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#11141B] border border-slate-200/80 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                    Firebase Authentication सुरक्षित <strong>Password Reset Link</strong> आपके पंजीकृत Gmail पर भेजता है (OTP नहीं)। लिंक न दिखे तो <strong>Spam / Promotions</strong> फ़ोल्डर जरूर जांचें।
                  </div>

                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                    <input
                      type="text"
                      value={loginIdentifier}
                      onChange={(e) => setLoginIdentifier(e.target.value)}
                      placeholder="पंजीकृत Gmail पता या Username"
                      autoComplete="username"
                      autoCapitalize="none"
                      spellCheck={false}
                      required
                      className="w-full min-h-[46px] pl-10 pr-3.5 py-2 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-[#11141B] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#146C53]"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={isBusy}
                    className="w-full min-h-[48px] px-4 py-2.5 rounded-2xl bg-[#146C53] text-white font-semibold text-sm hover:bg-[#0f5a44] active:scale-[0.99] transition-all disabled:opacity-60"
                  >
                    {loading ? 'भेजा जा रहा है...' : 'Password Reset Link भेजें'}
                  </button>

                  <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800 text-center">
                    <button
                      type="button"
                      onClick={() => switchView(resetReturnView)}
                      className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300 hover:text-[#146C53] dark:hover:text-emerald-400"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>
                        {resetReturnView === 'admin'
                          ? 'एडमिटर लॉगिन पर वापस जाएं'
                          : 'लॉगिन पर वापस जाएं'}
                      </span>
                    </button>
                  </div>
                </form>
              )}

              {/* Email Verification Helper (shown on Login/Admin view if unverified email tries to log in) */}
              {pendingVerifyEmail && view !== 'signup' && (
                <div className="p-3.5 rounded-2xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 text-xs text-blue-900 dark:text-blue-200 space-y-2.5">
                  <p className="leading-snug">
                    <strong>{pendingVerifyEmail}</strong> पर भेजे गए लिंक से ईमेल सत्यापित करें (Spam / Promotions भी देखें), फिर नीचे दबाएं:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleCheckVerification}
                      disabled={isBusy}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#146C53] text-white font-semibold flex items-center gap-1.5 disabled:opacity-60"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      सत्यापन जांचें
                    </button>
                    <button
                      type="button"
                      onClick={handleResendVerification}
                      disabled={isBusy}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-white dark:bg-[#11141B] border border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-200 font-semibold disabled:opacity-60"
                    >
                      लिंक पुनः भेजें
                    </button>
                  </div>
                </div>
              )}

              {/* Actionable Firebase Console Helpers (shown only on error) */}
              {unauthorizedDomain && (
                <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-[11px] text-amber-900 dark:text-amber-200 space-y-1">
                  <p>
                    Firebase Console → Authorized domains में <strong>{unauthorizedDomain}</strong> जोड़ें।
                  </p>
                  <a
                    href={getFirebaseAuthorizedDomainsConsoleUrl()}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-block text-[#146C53] dark:text-emerald-400 font-semibold underline"
                  >
                    Authorized Domains खोलें
                  </a>
                </div>
              )}

              {providerDisabled && (
                <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-[11px] text-amber-900 dark:text-amber-200 space-y-1">
                  <p>
                    Firebase Console → Sign-in method में <strong>Google</strong> और <strong>Email/Password</strong> चालू करें।
                  </p>
                  <a
                    href={getFirebaseSignInProvidersConsoleUrl()}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-block text-[#146C53] dark:text-emerald-400 font-semibold underline"
                  >
                    Sign-in Providers खोलें
                  </a>
                </div>
              )}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
};
