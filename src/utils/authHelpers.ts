export interface FormattedAuthError {
  message: string;
  code: string;
  isUnauthorizedDomain: boolean;
  isProviderDisabled: boolean;
  needsVerification: boolean;
  needsAccountLink?: boolean;
}

export function normalizeIdentifier(raw: string): string {
  return String(raw || '').trim().toLowerCase();
}

export function isEmailIdentifier(raw: string): boolean {
  const clean = normalizeIdentifier(raw);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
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

  if (code === 'email_not_verified' || code === 'EMAIL_NOT_VERIFIED') {
    return {
      code: 'EMAIL_NOT_VERIFIED',
      message:
        'आपका ईमेल अभी सत्यापित (Verified) नहीं है। कृपया इनबॉक्स/स्पैम में भेजे गए लिंक पर क्लिक करें, फिर "ईमेल सत्यापन जांचें" दबाएं।',
      isUnauthorizedDomain: false,
      isProviderDisabled: false,
      needsVerification: true,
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
          'Firebase Console में Email/Password लॉगिन चालू नहीं है। कृपया Authentication → Sign-in method में "Email/Password" को Enable करें (या Google से लॉगिन करें)।',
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
          'ईमेल या पासवर्ड गलत है। कृपया सही जानकारी दर्ज करें, या नीचे "पासवर्ड रीसेट करें" से नया पासवर्ड सेट करें। यदि यह खाता पहले लोकल Preview में बना था, तो ऊपर नया Firebase क्लाउड खाता बनाएं या Google से लॉगिन करें।',
        isUnauthorizedDomain: false,
        isProviderDisabled: false,
        needsVerification: false,
      };
    case 'auth/user-not-found':
      return {
        code,
        message:
          'यह ईमेल Firebase क्लाउड खाते में पंजीकृत नहीं है। कृपया पहले "नया क्लाउड खाता बनाएं" या Google से लॉगिन करें।',
        isUnauthorizedDomain: false,
        isProviderDisabled: false,
        needsVerification: false,
      };
    case 'auth/invalid-email':
      return {
        code,
        message: 'कृपया सही ईमेल पता दर्ज करें (उदा. name@gmail.com)।',
        isUnauthorizedDomain: false,
        isProviderDisabled: false,
        needsVerification: false,
      };
    case 'auth/email-already-in-use':
      return {
        code,
        message:
          'यह ईमेल पहले से पंजीकृत है। नया डुप्लीकेट अकाउंट बनाने के बजाय ऊपर Google से लॉगिन करें, ईमेल-पासवर्ड डालकर लॉगिन करें या "पासवर्ड भूल गए?" से पासवर्ड रीसेट करें।',
        isUnauthorizedDomain: false,
        isProviderDisabled: false,
        needsVerification: false,
      };
    case 'auth/account-exists-with-different-credential':
      return {
        code,
        message:
          'इस ईमेल से पहले से एक अकाउंट मौजूद है। सुरक्षित रूप से दोनों को जोड़ने (Link) के लिए कृपया एक बार अपना ईमेल और पासवर्ड डालकर लॉगिन करें — आपका Google लॉगिन अपने-आप उसी पुराने अकाउंट से जुड़ जाएगा।',
        isUnauthorizedDomain: false,
        isProviderDisabled: false,
        needsVerification: false,
        needsAccountLink: true,
      };
    case 'auth/credential-already-in-use':
      return {
        code,
        message:
          'यह लॉगिन विकल्प पहले से दूसरे अकाउंट से जुड़ा हुआ है। कृपया अपने पुराने ईमेल या Google अकाउंट से लॉगिन करें।',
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
          'बहुत अधिक गलत प्रयास हुए हैं। सुरक्षा कारणों से कृपया कुछ मिनट बाद पुनः प्रयास करें या पासवर्ड रीसेट करें।',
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
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return {
        code,
        message: 'Google लॉगिन विंडो बंद हो गई। कृपया दोबारा प्रयास करें।',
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
  if (method === 'google') return [1, 2, 4, 5];
  return [1, 2, 3, 4, 5];
}

export function validateSignupStep(
  step: SignupStepNumber,
  method: SignupMethod | null,
  values: {
    displayName: string;
    email: string;
    password: string;
    confirmPassword: string;
    phone: string;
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
      return { ok: false, error: 'कृपया सही ईमेल पता दर्ज करें (उदा. name@gmail.com)।' };
    }
    return { ok: true, error: '' };
  }

  if (step === 3) {
    if (method === 'google') return { ok: true, error: '' };
    if (values.password.length < 6) {
      return { ok: false, error: 'पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।' };
    }
    if (values.confirmPassword && values.password !== values.confirmPassword) {
      return { ok: false, error: 'दोनों पासवर्ड एक जैसे नहीं हैं। कृपया दोबारा जांचें।' };
    }
    return { ok: true, error: '' };
  }

  if (step === 4) {
    const cleanPhone = values.phone.trim().replace(/[\s-]/g, '');
    if (cleanPhone && !/^(?:\+?91|0)?[6-9]\d{9}$/.test(cleanPhone)) {
      return { ok: false, error: 'कृपया सही 10 अंकों का मोबाइल नंबर दर्ज करें (या खाली छोड़ दें)।' };
    }
    return { ok: true, error: '' };
  }

  if (step === 5) {
    if (!values.termsAccepted) {
      return { ok: false, error: 'आगे बढ़ने के लिए कृपया नियम एवं शर्तें स्वीकार करें।' };
    }
    return { ok: true, error: '' };
  }

  return { ok: true, error: '' };
}

