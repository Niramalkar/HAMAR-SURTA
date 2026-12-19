import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_USER_PERMISSIONS,
  RESTRICTED_USER_PERMISSIONS,
  computeCulturalMeter,
  evaluateUserAccess,
  resolveBackgroundPresentation,
  sanitizeAppSettingsPatch,
} from './accessControl';

test('blocked user is denied all access even if previously approved', () => {
  const result = evaluateUserAccess(
    {
      role: 'member',
      isApproved: true,
      isBlocked: true,
      blockedReason: 'सुरक्षा नियम उल्लंघन',
      permissions: DEFAULT_USER_PERMISSIONS,
    },
    DEFAULT_APP_SETTINGS
  );

  assert.equal(result.status, 'blocked');
  assert.equal(result.canAccessApp, false);
  assert.equal(result.canViewGallery, false);
  assert.equal(result.canUploadPhotos, false);
  assert.equal(result.canDownloadMedia, false);
  assert.equal(result.reason, 'सुरक्षा नियम उल्लंघन');
});

test('unblocking an approved member restores full permitted access immediately', () => {
  const result = evaluateUserAccess(
    {
      role: 'member',
      isApproved: true,
      isBlocked: false,
      blockedReason: '',
      permissions: { ...DEFAULT_USER_PERMISSIONS, canUploadVideoAudio: false },
    },
    DEFAULT_APP_SETTINGS
  );

  assert.equal(result.status, 'active');
  assert.equal(result.canAccessApp, true);
  assert.equal(result.canViewGallery, true);
  assert.equal(result.canUploadPhotos, true);
  assert.equal(result.canUploadVideoAudio, false);
  assert.equal(result.canDownloadMedia, true);
});

test('unapproved member stays on pending admission gate', () => {
  const result = evaluateUserAccess(
    {
      role: 'member',
      isApproved: false,
      isBlocked: false,
      permissions: RESTRICTED_USER_PERMISSIONS,
    },
    DEFAULT_APP_SETTINGS
  );

  assert.equal(result.status, 'pending_admission');
  assert.equal(result.canAccessApp, false);
  assert.equal(result.canViewGallery, false);
});

test('maintenance mode pauses members while keeping admitter active', () => {
  const settings = { ...DEFAULT_APP_SETTINGS, maintenanceMode: true, maintenanceMessage: 'रखरखाव चालू' };
  const memberRes = evaluateUserAccess(
    {
      role: 'member',
      isApproved: true,
      isBlocked: false,
      permissions: DEFAULT_USER_PERMISSIONS,
    },
    settings
  );
  const admitterRes = evaluateUserAccess(
    {
      role: 'admitter',
      isApproved: true,
      isBlocked: false,
      permissions: DEFAULT_USER_PERMISSIONS,
    },
    settings
  );

  assert.equal(memberRes.status, 'maintenance');
  assert.equal(memberRes.canAccessApp, false);
  assert.equal(admitterRes.status, 'admitter');
  assert.equal(admitterRes.canAccessApp, true);
});

test('global download switch overrides individual download permission', () => {
  const result = evaluateUserAccess(
    {
      role: 'member',
      isApproved: true,
      isBlocked: false,
      permissions: DEFAULT_USER_PERMISSIONS,
    },
    { ...DEFAULT_APP_SETTINGS, allowMemberDownloads: false }
  );

  assert.equal(result.status, 'active');
  assert.equal(result.canDownloadMedia, false);
});

test('background presentation resolves custom image and clamps blur/overlay bounds', () => {
  const sanitized = sanitizeAppSettingsPatch(
    {
      backgroundPreset: 'custom_image',
      customBackgroundUrl: '/api/media/bg.jpg?sig=old',
      backgroundBlur: 99,
      backgroundOverlayOpacity: 5,
      accentColor: '#146C53',
    },
    DEFAULT_APP_SETTINGS
  );

  assert.equal(sanitized.customBackgroundUrl, '/api/media/bg.jpg');
  assert.equal(sanitized.backgroundBlur, 24);
  assert.equal(sanitized.backgroundOverlayOpacity, 20);
  assert.equal(sanitized.accentColor, '#146C53');

  const resolved = resolveBackgroundPresentation(sanitized, 'light');
  assert.equal(resolved.backgroundImageUrl, '/api/media/bg.jpg');
  assert.equal(resolved.blurPx, 24);
  assert.equal(resolved.overlayOpacity, 20);
});

test('cultural meter aggregates counts and bounds percentage between 12 and 100', () => {
  const meter = computeCulturalMeter(
    [
      { mediaType: 'photo', chhattisgarhCategory: 'संस्कृति', likesCount: 3, commentsCount: 1, sharesCount: 0 },
      { mediaType: 'text', chhattisgarhCategory: 'श्लोक अउ दोहा', likesCount: 2, commentsCount: 0, sharesCount: 1 },
      { mediaType: 'audio', chhattisgarhCategory: 'लोकगीत', likesCount: 1, commentsCount: 0, sharesCount: 0 },
    ],
    [
      { role: 'admitter', isApproved: true, isBlocked: false },
      { role: 'member', isApproved: true, isBlocked: false },
      { role: 'member', isApproved: true, isBlocked: true },
    ],
    [{ id: 's1' }],
    100
  );

  assert.equal(meter.photosCount, 1);
  assert.equal(meter.shlokCount, 1);
  assert.equal(meter.audioVideoCount, 1);
  assert.equal(meter.admittedMembersCount, 1);
  assert.equal(meter.engagementCount, 8);
  assert.ok(meter.percent >= 12 && meter.percent <= 100);
});

test('resolveAssetUrl converts root-relative src assets to relative subpath URLs for GitHub Pages', async () => {
  const { resolveAssetUrl } = await import('./accessControl');
  assert.equal(
    resolveAssetUrl('/src/assets/images/cg_chitrakote_falls_1797066204959.jpg'),
    './src/assets/images/cg_chitrakote_falls_1797066204959.jpg'
  );
  assert.equal(resolveAssetUrl('/api/media/photo.jpg?sig=1'), '/api/media/photo.jpg?sig=1');
  assert.equal(resolveAssetUrl('https://example.com/a.jpg'), 'https://example.com/a.jpg');
});

test('parseCookieValue extracts matching cookie safely across encoded values', async () => {
  const { parseCookieValue } = await import('./accessControl');
  const header = 'theme=dark; hs_session=abc.def%2B123; other=value%3D1';
  assert.equal(parseCookieValue(header, 'hs_session'), 'abc.def+123');
  assert.equal(parseCookieValue(header, 'theme'), 'dark');
  assert.equal(parseCookieValue(header, 'missing'), '');
  assert.equal(parseCookieValue(undefined, 'hs_session'), '');
});


