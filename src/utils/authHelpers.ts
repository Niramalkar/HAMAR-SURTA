export interface FormattedAuthError {
  message: string;
  code: string;
  isUnauthorizedDomain: boolean;
  isProviderDisabled: boolean;
  needsVerification: boolean;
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
          'यह ईमेल पहले से पंजीकृत है। कृपया लॉगिन करें या "पासवर्ड रीसेट करें" विकल्प का उपयोग करें।',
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
