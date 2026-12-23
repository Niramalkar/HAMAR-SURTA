export const DEFAULT_GALLERY_PIN = '2026';
export const GALLERY_PIN_HASH_STORAGE_KEY = 'hamar_surta_gallery_pin_hash_v1';
export const GALLERY_UNLOCK_SESSION_KEY = 'hamar_surta_gallery_unlocked_v1';
export const GALLERY_HIDDEN_SEEDS_KEY = 'hamar_surta_gallery_hidden_seeds_v1';

const PIN_HASH_SALT = 'hamar_surta_gallery_lock_v1';

export function sanitizePinInput(raw: string, maxLength = 8): string {
  return String(raw || '').replace(/\D/g, '').slice(0, maxLength);
}

/**
 * Deterministic salted hash (FNV-1a double pass) for local PIN verification
 * so custom PIN overrides are not persisted in plaintext in localStorage.
 */
export function hashGalleryPin(pin: string): string {
  const clean = sanitizePinInput(pin);
  const input = `${PIN_HASH_SALT}:${clean}:cg`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i += 1) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + ((h2 << 6) >>> 0) + (h2 >>> 2);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const part2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${part1}${part2}`;
}

export function getExpectedPinHash(): string {
  if (typeof window === 'undefined') return hashGalleryPin(DEFAULT_GALLERY_PIN);
  try {
    const saved = window.localStorage.getItem(GALLERY_PIN_HASH_STORAGE_KEY);
    if (saved && /^[0-9a-f]{16}$/i.test(saved)) {
      return saved;
    }
  } catch {
    // Ignore storage access errors
  }
  return hashGalleryPin(DEFAULT_GALLERY_PIN);
}

export function verifyGalleryPin(
  enteredPin: string,
  expectedHash?: string
): { ok: true } | { ok: false; error: string } {
  const clean = sanitizePinInput(enteredPin);
  if (!clean) {
    return { ok: false, error: 'कृपया गैलरी खोलने के लिए 4 अंकों का PIN दर्ज करें।' };
  }
  if (clean.length < 4) {
    return { ok: false, error: 'PIN कम से कम 4 अंकों का होना चाहिए।' };
  }
  const target = expectedHash || getExpectedPinHash();
  if (hashGalleryPin(clean) !== target) {
    return { ok: false, error: 'गलत PIN! कृपया सही PIN दर्ज करें।' };
  }
  return { ok: true };
}

export function validateNewGalleryPin(
  pin: string,
  confirmPin: string
): { ok: true; cleanPin: string } | { ok: false; error: string } {
  const clean = sanitizePinInput(pin);
  const cleanConfirm = sanitizePinInput(confirmPin);
  if (clean.length < 4 || clean.length > 8) {
    return { ok: false, error: 'नया PIN 4 से 8 अंकों का होना चाहिए।' };
  }
  if (clean !== cleanConfirm) {
    return { ok: false, error: 'दोनों PIN मेल नहीं खा रहे हैं।' };
  }
  return { ok: true, cleanPin: clean };
}

export function saveCustomGalleryPin(pin: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(GALLERY_PIN_HASH_STORAGE_KEY, hashGalleryPin(pin));
  } catch {
    // Ignore storage access errors
  }
}

export function resetGalleryPinToDefault(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(GALLERY_PIN_HASH_STORAGE_KEY);
  } catch {
    // Ignore storage access errors
  }
}

export function isGallerySessionUnlocked(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(GALLERY_UNLOCK_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

export function setGallerySessionUnlocked(unlocked: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (unlocked) {
      window.sessionStorage.setItem(GALLERY_UNLOCK_SESSION_KEY, '1');
    } else {
      window.sessionStorage.removeItem(GALLERY_UNLOCK_SESSION_KEY);
    }
  } catch {
    // Ignore storage access errors
  }
}

export function loadHiddenBundledIds(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(GALLERY_HIDDEN_SEEDS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.map((item) => String(item)));
  } catch {
    return new Set();
  }
}

export function addHiddenBundledId(id: string): Set<string> {
  const next = loadHiddenBundledIds();
  next.add(id);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(GALLERY_HIDDEN_SEEDS_KEY, JSON.stringify(Array.from(next)));
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}

export function removeHiddenBundledId(id: string): Set<string> {
  const next = loadHiddenBundledIds();
  next.delete(id);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(GALLERY_HIDDEN_SEEDS_KEY, JSON.stringify(Array.from(next)));
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}

