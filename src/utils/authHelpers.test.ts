import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractAuthErrorCode,
  formatFirebaseAuthError,
  getFirebaseAuthConsoleUrls,
  getPasswordStrength,
  getVisibleSignupSteps,
  isEmailIdentifier,
  maskEmailAddress,
  mobilesMatch,
  normalizeIdentifier,
  normalizePhoneDigits,
  normalizeUsernameInput,
  parseLoginIdentifier,
  suggestUsernameFromSeed,
  validateSignupStep,
  validateUsernameFormat,
} from './authHelpers.ts';

test('normalizeIdentifier and isEmailIdentifier detect emails reliably across casing and whitespace', () => {
  assert.equal(normalizeIdentifier('  GangBerrt@Gmail.COM  '), 'gangberrt@gmail.com');
  assert.equal(isEmailIdentifier('  GangBerrt@Gmail.COM '), true);
  assert.equal(isEmailIdentifier('user.name+cg@example.co.in'), true);
  assert.equal(isEmailIdentifier('santosh_cg'), false);
  assert.equal(isEmailIdentifier('9876543210'), false);
  assert.equal(isEmailIdentifier('missing-at-domain.com'), false);
});

test('username validation enforces format, reserved words, length, and strips leading @', () => {
  assert.equal(normalizeUsernameInput('  @Tarun_Singpur  '), 'tarun_singpur');
  assert.equal(validateUsernameFormat('tarun123').ok, true);
  assert.equal(validateUsernameFormat('@tarun_singpur').normalized, 'tarun_singpur');
  assert.equal(validateUsernameFormat('ab').ok, false);
  assert.equal(validateUsernameFormat('tarun singpur').ok, false);
  assert.equal(validateUsernameFormat('tarun.singpur').ok, false);
  assert.equal(validateUsernameFormat('___').ok, false);
  assert.equal(validateUsernameFormat('admin').ok, false);
  assert.equal(validateUsernameFormat('a'.repeat(31)).ok, false);

  assert.equal(suggestUsernameFromSeed('Tarun Singpur', 'tarun@gmail.com'), 'tarun_singpur');
  assert.equal(suggestUsernameFromSeed('admin', 'admin@example.com'), 'admin_cg');
});

test('parseLoginIdentifier and maskEmailAddress support username or Gmail login safely', () => {
  assert.deepEqual(parseLoginIdentifier('Tarun@Gmail.COM'), {
    kind: 'email',
    value: 'tarun@gmail.com',
    error: '',
  });
  assert.deepEqual(parseLoginIdentifier('@tarun_123'), {
    kind: 'username',
    value: 'tarun_123',
    error: '',
  });
  assert.equal(parseLoginIdentifier('bad@').kind, 'invalid');
  assert.equal(parseLoginIdentifier('').kind, 'invalid');
  assert.equal(parseLoginIdentifier('ab').kind, 'invalid');
  assert.equal(maskEmailAddress('tarunsingpur@gmail.com'), 'ta***r@gmail.com');
  assert.equal(maskEmailAddress('a@gmail.com'), 'a***@gmail.com');
});

test('mobilesMatch handles +91 country codes, spaces, dashes, and leading zeroes without false positives', () => {
  assert.equal(normalizePhoneDigits('+91 98765-43210'), '919876543210');
  assert.equal(mobilesMatch('9876543210', '+91 98765-43210'), true);
  assert.equal(mobilesMatch('+919876543210', '09876543210'), true);
  assert.equal(mobilesMatch('9876543210', '9876543210'), true);
  assert.equal(mobilesMatch('9876543210', '9876543211'), false);
  assert.equal(mobilesMatch('', '9876543210'), false);
  assert.equal(mobilesMatch('1234', '1234'), false);
});

test('formatFirebaseAuthError returns clear Hindi guidance and actionable flags for key Firebase codes', () => {
  const unauth = formatFirebaseAuthError(
    Object.assign(new Error('Firebase: Error (auth/unauthorized-domain).'), {
      code: 'auth/unauthorized-domain',
    }),
    'niramalkar.github.io'
  );
  assert.equal(unauth.isUnauthorizedDomain, true);
  assert.ok(unauth.message.includes('niramalkar.github.io'));

  const disabled = formatFirebaseAuthError({ code: 'auth/operation-not-allowed' });
  assert.equal(disabled.isProviderDisabled, true);
  assert.ok(disabled.message.includes('Email/Password'));

  const badCred = formatFirebaseAuthError({ code: 'auth/invalid-credential' });
  assert.equal(badCred.isUnauthorizedDomain, false);
  assert.ok(badCred.message.includes('पासवर्ड गलत'));

  const notVerified = formatFirebaseAuthError({ code: 'EMAIL_NOT_VERIFIED' });
  assert.equal(notVerified.needsVerification, true);

  const linkNeeded = formatFirebaseAuthError({ code: 'auth/account-exists-with-different-credential' });
  assert.equal(linkNeeded.needsAccountLink, true);
  assert.ok(linkNeeded.message.includes('Link'));

  const taken = formatFirebaseAuthError({ code: 'USERNAME_TAKEN' });
  assert.ok(taken.message.includes('Username'));

  const notFound = formatFirebaseAuthError({ code: 'USERNAME_NOT_FOUND' });
  assert.ok(notFound.message.includes('Gmail'));

  const rulesMissing = formatFirebaseAuthError({ code: 'USERNAME_RULES_MISSING' });
  assert.ok(rulesMissing.message.includes('Firestore Rules'));

  const redirect = formatFirebaseAuthError({ code: 'AUTH_REDIRECT_STARTED' });
  assert.equal(redirect.isRedirectInfo, true);

  const wrappedCode = extractAuthErrorCode(
    new Error('Firebase: Error (auth/email-already-in-use).')
  );
  assert.equal(wrappedCode, 'auth/email-already-in-use');
});

test('getFirebaseAuthConsoleUrls targets exact project settings and providers pages', () => {
  const urls = getFirebaseAuthConsoleUrls('project-64e4fc38-84d5-4d53-91c');
  assert.equal(
    urls.authorizedDomainsUrl,
    'https://console.firebase.google.com/project/project-64e4fc38-84d5-4d53-91c/authentication/settings'
  );
  assert.equal(
    urls.signInProvidersUrl,
    'https://console.firebase.google.com/project/project-64e4fc38-84d5-4d53-91c/authentication/providers'
  );
});

test('5-step signup helpers enforce name, method, unique username, password skip for Google, and profile/terms setup', () => {
  assert.deepEqual(getVisibleSignupSteps('email'), [1, 2, 3, 4, 5]);
  assert.deepEqual(getVisibleSignupSteps('google'), [1, 2, 3, 5]);

  assert.equal(getPasswordStrength('').score, 0);
  assert.equal(getPasswordStrength('12345').tone, 'weak');
  assert.equal(getPasswordStrength('Surta123').tone, 'strong');

  const base = {
    displayName: 'तरुण सिंगपुर',
    email: 'tarun@example.com',
    username: 'tarun_singpur',
    usernameAvailable: true,
    password: 'Password123',
    confirmPassword: 'Password123',
    phone: '',
    bio: 'छत्तीसगढ़ी लोकसंगीत प्रेमी।',
    termsAccepted: true,
  };

  assert.equal(validateSignupStep(1, 'email', { ...base, displayName: ' ' }).ok, false);
  assert.equal(validateSignupStep(1, 'email', base).ok, true);
  assert.equal(validateSignupStep(2, 'email', { ...base, email: 'invalid' }).ok, false);
  assert.equal(validateSignupStep(2, 'google', { ...base, email: '' }).ok, true);
  assert.equal(validateSignupStep(3, 'email', { ...base, username: 'ab' }).ok, false);
  assert.equal(validateSignupStep(3, 'email', { ...base, usernameAvailable: false }).ok, false);
  assert.equal(validateSignupStep(3, 'google', base).ok, true);
  assert.equal(validateSignupStep(4, 'email', { ...base, password: '123' }).ok, false);
  assert.equal(validateSignupStep(4, 'email', { ...base, confirmPassword: '' }).ok, false);
  assert.equal(validateSignupStep(4, 'email', { ...base, confirmPassword: 'other' }).ok, false);
  assert.equal(validateSignupStep(4, 'google', { ...base, password: '', confirmPassword: '' }).ok, true);
  assert.equal(validateSignupStep(5, 'email', { ...base, phone: '1234' }).ok, false);
  assert.equal(validateSignupStep(5, 'email', { ...base, phone: '+91 9876543210' }).ok, true);
  assert.equal(validateSignupStep(5, 'email', { ...base, bio: 'a'.repeat(301) }).ok, false);
  assert.equal(validateSignupStep(5, 'email', { ...base, termsAccepted: false }).ok, false);
  assert.equal(validateSignupStep(5, 'email', base).ok, true);
});
