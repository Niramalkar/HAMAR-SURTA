import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractAuthErrorCode,
  formatFirebaseAuthError,
  getFirebaseAuthConsoleUrls,
  isEmailIdentifier,
  mobilesMatch,
  normalizeIdentifier,
  normalizePhoneDigits,
} from './authHelpers.ts';

test('normalizeIdentifier and isEmailIdentifier detect emails reliably across casing and whitespace', () => {
  assert.equal(normalizeIdentifier('  GangBerrt@Gmail.COM  '), 'gangberrt@gmail.com');
  assert.equal(isEmailIdentifier('  GangBerrt@Gmail.COM '), true);
  assert.equal(isEmailIdentifier('user.name+cg@example.co.in'), true);
  assert.equal(isEmailIdentifier('santosh_cg'), false);
  assert.equal(isEmailIdentifier('9876543210'), false);
  assert.equal(isEmailIdentifier('missing-at-domain.com'), false);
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
  assert.ok(badCred.message.includes('ईमेल या पासवर्ड गलत है'));

  const notVerified = formatFirebaseAuthError({ code: 'EMAIL_NOT_VERIFIED' });
  assert.equal(notVerified.needsVerification, true);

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
