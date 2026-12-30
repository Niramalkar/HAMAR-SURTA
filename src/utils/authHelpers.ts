export interface FormattedAuthError {
  message: string;
  code: string;
  isUnauthorizedDomain: boolean;
  isProviderDisabled: boolean;
  needsVerification: boolean;
  needsAccountLink?: boolean;
  isRedirectInfo?: boolean;
}

export const RESERVED_USERNAMES = new Set([
  'admin',
  'administrator',
  'admitter',
  'root',
  'system',
  'support',
  'help',
  'official',
  'hamarsurta',
  'hamar_surta',
  'moderator',
  'mod',
  'staff',
  'security',
  'owner',
  'api',
  'auth',
  'login',
  'signup',
  'register',
  'settings',
  'profile',
  'null',
  'undefined',
]);

export function normalizeIdentifier(raw: string): string {
  return String(raw || '').trim().toLowerCase();
}

export function isEmailIdentifier(raw: string): boolean {
  const clean = normalizeIdentifier(raw);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
}

/**
 * Strips whitespace and a single leading '@' while preserving invalid
 * characters so validation can report exact user-facing feedback.
 */
export function normalizeUsernameInput(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/^@+/, '')
    .toLowerCase();
}

export function suggestUsernameFromSeed(displayName: string, email = ''): string {
  const emailPrefix = email && email.includes('@') ? email.split('@')[0] : '';
  const source = (displayName || emailPrefix || 'member')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/_+/g, '_');
  let candidate = source.slice(0, 24);
  if (candidate.length < 3) {
    const fallbackEmail = emailPrefix.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 20);
    candidate = fallbackEmail.length >= 3 ? fallbackEmail : `cg_member`;
  }
  if (RESERVED_USERNAMES.has(candidate)) {
    candidate = `${candidate}_cg`;
  }
  return candidate.slice(0, 30);
}

export function validateUsernameFormat(raw: string): {
  ok: boolean;
  normalized: string;
  error: string;
} {
  const normalized = normalizeUsernameInput(raw);
  if (!normalized) {
    return {
      ok: false,
      normalized,
      error: 'कृपया एक यूनीक Username चुनें (उदा. tarun123 या tarun_singpur)।',
    };
  }
  if (normalized.length < 3) {
    return {
      ok: false,
      normalized,
      error: 'Username कम से कम 3 अक्षरों का होना चाहिए (उदा. tarun123)।',
    };
  }
  if (normalized.length > 30) {
    return {
      ok: false,
      normalized,
      error: 'Username 30 अक्षरों से अधिक नहीं हो सकता।',
    };
  }
  if (!/^[a-z0-9_]+$/.test(normalized)) {
    return {
      ok: false,
      normalized,
      error: 'Username में केवल छोटे अंग्रेज़ी अक्षर (a-z), अंक (0-9) और underscore (_) ही रखें।',
    };
  }
  if (/^_+$/.test(normalized)) {
    return {
      ok: false,
      normalized,
      error: 'Username में कम से कम एक अक्षर या अंक होना चाहिए।',
    };
  }
  if (RESERVED_USERNAMES.has(normalized)) {
    return {
      ok: false,
      normalized,
      error: 'यह Username सुरक्षित (Reserved) है। कृपया कोई दूसरा Username चुनें।',
    };
  }
  return { ok: true, normalized, error: '' };
}

export function parseLoginIdentifier(raw: string): {
  kind: 'email' | 'username' | 'invalid';
  value: string;
  error: string;
} {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    return {
      kind: 'invalid',
      value: '',
      error: 'कृपया अपना Username या Gmail पता दर्ज करें।',
    };
  }
  if (trimmed.includes('@') && !trimmed.startsWith('@')) {
    const cleanEmail = normalizeIdentifier(trimmed);
    if (!isEmailIdentifier(cleanEmail)) {
      return {
        kind: 'invalid',
        value: cleanEmail,
        error: 'कृपया सही Gmail पता दर्ज करें (उदा. name@gmail.com)।',
      };
    }
    return { kind: 'email', value: cleanEmail, error: '' };
  }
  const uCheck = validateUsernameFormat(trimmed);
  if (!uCheck.ok) {
    return {
      kind: 'invalid',
      value: uCheck.normalized,
      error: 'कृपया सही Username (उदा. tarun_singpur) या Gmail पता दर्ज करें।',
    };
  }
  return { kind: 'username', value: uCheck.normalized, error: '' };
}

export function maskEmailAddress(email: string): string {
  const clean = normalizeIdentifier(email);
  const atIdx = clean.indexOf('@');
  if (atIdx <= 0) return clean;
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx + 1);
  if (local.length <= 2) return `${local[0] || '*'}***@${domain}`;
  return `${local.slice(0, 2)}***${local.slice(-1)}@${domain}`;
}

export function normalizePhoneDigits(raw: string): string {
  return String(raw || '').replace(/[^0-9]/g, '').slice(-15);
}

/**
 * Compares two mobile numbers safely so "+91 98765 43210", "09876543210",
 * and "9876543210" all match without mutating stored user records.
 */
export function mobilesMatch(storedRaw: string, inputRaw: string): boolean {
  const a = normalizePhoneDigits(storedRaw);
  const b = normalizePhoneDigits(inputRaw);
  if (a.length < 8 || b.length < 8) return false;
  if (a === b) return true;
  if (a.length >= 10 && b.length >= 10) {
    return a.slice(-10) === b.slice(-10);
  }
  return false;
}

export function getFirebaseAuthConsoleUrls(projectId?: string): {
  authorizedDomainsUrl: string;
  signInProvidersUrl: string;
} {
  const pid = encodeURIComponent(projectId || 'project-64e4fc38-84d5-4d53-91c');
  return {
    authorizedDomainsUrl: `https://console.firebase.google.com/project/${pid}/authentication/settings`,
    signInProvidersUrl: `https://console.firebase.google.com/project/${pid}/authentication/providers`,
  };
}

export function extractAuthErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string') {
    return (err as { code: string }).code;
  }
  const msg = err instanceof Error ? err.message : String(err || '');
  const match = msg.match(/\b(auth\/[a-z0-9-]+)\b/i);
  return match ? match[1].toLowerCase() : '';
}

export function formatFirebaseAuthError(err: unknown, currentHost = ''): FormattedAuthError {
  const code = extractAuthErrorCode(err);
  const rawMsg = err instanceof Error ? err.message : String(err || '');
  const hostLabel = currentHost ? ` (${currentHost})` : '';

  if (code === 'AUTH_REDIRECT_STARTED') {
    return {
      code,
      message: 'Google लॉगिन पेज पर भेजा जा रहा है...',
      isUnauthorizedDomain: false,
      isProviderDisabled: false,
      needsVerification: false,
      isRedirectInfo: true,
    };
  }

  if (code === 'email_not_verified' || code === 'EMAIL_NOT_VERIFIED') {
    return {
      code: 'EMAIL_NOT_VERIFIED',
      message:
        'आपका ईमेल अभी सत्यापित (Verified) नहीं है। कृपया इनबॉक्स/Spam/Promotions में भेजे गए लिंक पर क्लिक करें, फिर "सत्यापन जांचें" दबाएं।',
      isUnauthorizedDomain: false,
      isProviderDisabled: false,
      needsVerification: true,
    };
  }

  if (code === 'USERNAME_TAKEN') {
    return {
      code,
      message: 'यह Username पहले से किसी अन्य सदस्य ने ले लिया है। कृपया दूसरा Username चुनें।',
      isUnauthorizedDomain: false,
      isProviderDisabled: false,
      needsVerification: false,
    };
  }

  if (code === 'USERNAME_NOT_FOUND') {
    return {
      code,
      message: 'यह Username किसी खाते से नहीं जुड़ा है। कृपया सही Username या अपना Gmail पता दर्ज करें।',
      isUnauthorizedDomain: false,
      isProviderDisabled: false,
      needsVerification: false,
    };
  }

  if (code === 'USERNAME_RULES_MISSING') {
    return {
      code,
      message:
        'Username से लॉगिन के लिए Firebase Console में अपडेट किए गए Firestore Rules प्रकाशित होना बाकी है। अभी कृपया अपने Gmail पते से लॉगिन करें।',
      isUnauthorizedDomain: false,
      isProviderDisabled: false,
      needsVerification: false,
    };
  }

  switch (code) {
    case 'auth/unauthorized-domain':
      return {
        code,
        message: `यह वेबसाइट डोमेन${hostLabel} Firebase Authorized Domains में नहीं जुड़ा है। कृपया Firebase Console → Authentication → Settings → Authorized domains में इसे जोड़ें।`,
        isUnauthorizedDomain: true,
        isProviderDisabled: false,
        needsVerification: false,
      };
    case 'auth/operation-not-allowed':
      return {
        code,
        message:
          'Firebase Console में यह लॉगिन विकल्प चालू नहीं है। कृपया Authentication → Sign-in method में "Email/Password" और "Google" को Enable करें।',
        isUnauthorizedDomain: false,
        isProviderDisabled: true,
        needsVerification: false,
      };
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/invalid-login-credentials':
      return {
        code,
        message:
          'Username/Gmail या पासवर्ड गलत है। कृपया सही जानकारी जांचें, या नीचे "पासवर्ड भूल गए?" से नया पासवर्ड रीसेट लिंक मंगाएं।',
        isUnauthorizedDomain: false,
        isProviderDisabled: false,
        needsVerification: false,
      };
    case 'auth/user-not-found':
      return {
        code,
        message:
          'यह खाता पंजीकृत नहीं है। कृपया नया अकाउंट बनाएं या सही Gmail पता दर्ज करें।',
        isUnauthorizedDomain: false,
        isProviderDisabled: false,
        needsVerification: false,
      };
    case 'auth/invalid-email':
      return {
        code,
        message: 'कृपया सही Gmail पता दर्ज करें (उदा. name@gmail.com)।',
        isUnauthorizedDomain: false,
        isProviderDisabled: false,
        needsVerification: false,
      };
    case 'auth/email-already-in-use':
      return {
        code,
        message:
          'यह Gmail पहले से पंजीकृत है। डुप्लीकेट अकाउंट बनाने के बजाय Google से लॉगिन करें, पासवर्ड डालकर लॉगिन करें या "पासवर्ड भूल गए?" चुनें।',
        isUnauthorizedDomain: false,
        isProviderDisabled: false,
        needsVerification: false,
      };
    case 'auth/account-exists-with-different-credential':
      return {
        code,
        message:
          'इस Gmail से पहले से एक अकाउंट मौजूद है। सुरक्षित रूप से दोनों को जोड़ने (Link) के लिए एक बार अपना ईमेल और पासवर्ड डालकर लॉगिन करें — Google लॉगिन उसी खाते से जुड़ जाएगा।',
        isUnauthorizedDomain: false,
        isProviderDisabled: false,
        needsVerification: false,
        needsAccountLink: true,
      };
    case 'auth/credential-already-in-use':
      return {
        code,
        message:
          'यह लॉगिन विकल्प पहले से दूसरे अकाउंट से जुड़ा हुआ है। कृपया अपने पुराने Gmail या Google अकाउंट से लॉगिन करें।',
        isUnauthorizedDomain: false,
        isProviderDisabled: false,
        needsVerification: false,
      };
    case 'auth/weak-password':
      return {
        code,
        message: 'पासवर्ड बहुत कमजोर है। कृपया कम से कम 6 अक्षरों का मजबूत पासवर्ड रखें।',
        isUnauthorizedDomain: false,
        isProviderDisabled: false,
        needsVerification: false,
      };
    case 'auth/too-many-requests':
      return {
        code,
        message:
          'बहुत अधिक प्रयास हुए हैं। सुरक्षा कारणों से कृपया कुछ मिनट बाद पुनः प्रयास करें या पासवर्ड रीसेट लिंक मंगाएं।',
        isUnauthorizedDomain: false,
        isProviderDisabled: false,
        needsVerification: false,
      };
    case 'auth/network-request-failed':
      return {
        code,
        message: 'इंटरनेट कनेक्शन समस्या के कारण लॉगिन नहीं हो सका। कृपया नेटवर्क जांचकर पुनः प्रयास करें।',
        isUnauthorizedDomain: false,
        isProviderDisabled: false,
        needsVerification: false,
      };
    case 'auth/user-disabled':
      return {
        code,
        message: 'यह खाता Firebase में निष्क्रिय (Disabled) कर दिया गया है। कृपया एडमिटर से संपर्क करें।',
        isUnauthorizedDomain: false,
        isProviderDisabled: false,
        needsVerification: false,
      };
    case 'auth/popup-blocked':
      return {
        code,
        message:
          'ब्राउज़र ने Google लॉगिन पॉपअप रोक दिया। कृपया पॉपअप अनुमति दें या दोबारा दबाकर रीडायरेक्ट लॉगिन पूरा करें।',
        isUnauthorizedDomain: false,
        isProviderDisabled: false,
        needsVerification: false,
      };
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return {
        code,
        message: 'Google लॉगिन रद्द कर दिया गया या विंडो बंद हो गई। कृपया दोबारा प्रयास करें।',
        isUnauthorizedDomain: false,
        isProviderDisabled: false,
        needsVerification: false,
      };
    case 'auth/requires-recent-login':
      return {
        code,
        message: 'सुरक्षा के लिए कृपया एक बार लॉगआउट करके दोबारा लॉगिन करें, फिर पासवर्ड बदलें।',
        isUnauthorizedDomain: false,
        isProviderDisabled: false,
        needsVerification: false,
      };
    default:
      if (rawMsg.includes('auth/unauthorized-domain')) {
        return {
          code: 'auth/unauthorized-domain',
          message: `यह वेबसाइट डोमेन${hostLabel} Firebase Authorized Domains में नहीं जुड़ा है।`,
          isUnauthorizedDomain: true,
          isProviderDisabled: false,
          needsVerification: false,
        };
      }
      return {
        code,
        message: rawMsg || 'लॉगिन असफल रहा। कृपया पुनः प्रयास करें।',
        isUnauthorizedDomain: false,
        isProviderDisabled: false,
        needsVerification: false,
      };
  }
}

export type SignupMethod = 'email' | 'google';
/**
 * Exact 5-step registration wizard + step 6 internal completion/verification view:
 * 1: Full Name (पूरा नाम)
 * 2: Login Method (Google or Email)
 * 3: Unique Username (tarun123 / tarun_singpur)
 * 4: Password (Email ONLY — skipped automatically for Google!)
 * 5: Profile Setup (Photo, optional Mobile, optional Location, Bio, Terms)
 * 6: Completion / Email Verification Screen
 */
export type SignupStepNumber = 1 | 2 | 3 | 4 | 5 | 6;

export interface PasswordStrengthInfo {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  tone: 'weak' | 'fair' | 'good' | 'strong';
}

export function getPasswordStrength(password: string): PasswordStrengthInfo {
  const pw = String(password || '');
  if (pw.length === 0) {
    return { score: 0, label: '', tone: 'weak' };
  }
  let score = 0;
  if (pw.length >= 6) score += 1;
  if (pw.length >= 8) score += 1;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
  if (/[0-9]/.test(pw) || /[^A-Za-z0-9]/.test(pw)) score += 1;
  const clamped = Math.min(4, Math.max(0, score)) as 0 | 1 | 2 | 3 | 4;
  if (pw.length < 6 || clamped <= 1) {
    return { score: clamped, label: 'कमज़ोर पासवर्ड (कम से कम 6 अक्षर)', tone: 'weak' };
  }
  if (clamped === 2) {
    return { score: 2, label: 'ठीक-ठाक पासवर्ड', tone: 'fair' };
  }
  if (clamped === 3) {
    return { score: 3, label: 'अच्छा पासवर्ड', tone: 'good' };
  }
  return { score: 4, label: 'मजबूत पासवर्ड', tone: 'strong' };
}

export function getVisibleSignupSteps(method: SignupMethod | null): SignupStepNumber[] {
  if (method === 'google') return [1, 2, 3, 5];
  return [1, 2, 3, 4, 5];
}

export function validateSignupStep(
  step: SignupStepNumber,
  method: SignupMethod | null,
  values: {
    displayName: string;
    email: string;
    username: string;
    usernameAvailable?: boolean | null;
    password: string;
    confirmPassword: string;
    phone: string;
    bio?: string;
    termsAccepted: boolean;
  }
): { ok: boolean; error: string } {
  if (step === 1) {
    const cleanName = values.displayName.trim();
    if (cleanName.length < 2) {
      return { ok: false, error: 'कृपया अपना पूरा नाम दर्ज करें (कम से कम 2 अक्षर)।' };
    }
    return { ok: true, error: '' };
  }

  if (step === 2) {
    if (method === 'google') return { ok: true, error: '' };
    if (!isEmailIdentifier(values.email)) {
      return { ok: false, error: 'कृपया सही Gmail पता दर्ज करें (उदा. name@gmail.com)।' };
    }
    return { ok: true, error: '' };
  }

  if (step === 3) {
    const check = validateUsernameFormat(values.username);
    if (!check.ok) {
      return { ok: false, error: check.error };
    }
    if (values.usernameAvailable === false) {
      return {
        ok: false,
        error: 'यह Username पहले से लिया जा चुका है। कृपया कोई दूसरा Username चुनें।',
      };
    }
    return { ok: true, error: '' };
  }

  if (step === 4) {
    if (method === 'google') return { ok: true, error: '' };
    if (values.password.length < 6) {
      return { ok: false, error: 'पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।' };
    }
    if (!values.confirmPassword) {
      return { ok: false, error: 'कृपया Confirm Password में पासवर्ड दोबारा लिखें।' };
    }
    if (values.password !== values.confirmPassword) {
      return { ok: false, error: 'दोनों पासवर्ड एक जैसे नहीं हैं। कृपया दोबारा जांचें।' };
    }
    return { ok: true, error: '' };
  }

  if (step === 5) {
    const cleanPhone = values.phone.trim().replace(/[\s-]/g, '');
    if (cleanPhone && !/^(?:\+?91|0)?[6-9]\d{9}$/.test(cleanPhone)) {
      return { ok: false, error: 'कृपया सही 10 अंकों का मोबाइल नंबर दर्ज करें (या खाली छोड़ दें)।' };
    }
    if (values.bio && values.bio.trim().length > 300) {
      return { ok: false, error: 'बायो 300 अक्षरों से अधिक नहीं हो सकता।' };
    }
    if (!values.termsAccepted) {
      return { ok: false, error: 'रजिस्ट्रेशन पूरा करने के लिए कृपया नियम एवं शर्तें स्वीकार करें।' };
    }
    return { ok: true, error: '' };
  }

  return { ok: true, error: '' };
}
