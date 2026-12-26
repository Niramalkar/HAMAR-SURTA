import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyVideoError,
  detectNetworkTier,
  getVisibleReelWindow,
  isFirebaseStorageUrl,
  isGsUri,
  isReelPost,
  isValidPlayableVideoUrl,
  pickDominantVisibleIndex,
  pickQualityHintLabel,
  resolveAdaptivePreloadMode,
  shouldAutoPlayReel,
} from './reelsEngine.ts';

test('detectNetworkTier classifies slow, medium, and fast connections accurately', () => {
  assert.equal(detectNetworkTier({ saveData: true, effectiveType: '4g' }), 'slow');
  assert.equal(detectNetworkTier({ effectiveType: '2g' }), 'slow');
  assert.equal(detectNetworkTier({ effectiveType: '3g' }), 'slow');
  assert.equal(detectNetworkTier({ effectiveType: '4g', downlink: 1.2 }), 'slow');
  assert.equal(detectNetworkTier({ effectiveType: '4g', downlink: 3.0 }), 'medium');
  assert.equal(detectNetworkTier({ effectiveType: '4g', downlink: 12.0 }), 'fast');
  assert.equal(detectNetworkTier(null), 'medium');
});

test('resolveAdaptivePreloadMode avoids over-fetching on slow networks and far slots', () => {
  assert.equal(resolveAdaptivePreloadMode('far', 'auto', 'fast'), 'none');
  assert.equal(resolveAdaptivePreloadMode('active', 'auto', 'fast'), 'auto');
  assert.equal(resolveAdaptivePreloadMode('active', '480p', 'slow'), 'metadata');
  assert.equal(resolveAdaptivePreloadMode('next', 'auto', 'fast'), 'metadata');
  assert.equal(resolveAdaptivePreloadMode('next', '480p', 'fast'), 'metadata');
  assert.equal(resolveAdaptivePreloadMode('prev', 'auto', 'slow'), 'none');
});

test('getVisibleReelWindow limits mounted video slots safely for 20+ Reels', () => {
  assert.deepEqual(Array.from(getVisibleReelWindow(0, 20, 1)), [0, 1]);
  assert.deepEqual(Array.from(getVisibleReelWindow(5, 20, 1)), [4, 5, 6]);
  assert.deepEqual(Array.from(getVisibleReelWindow(19, 20, 1)), [18, 19]);
  assert.deepEqual(Array.from(getVisibleReelWindow(0, 0, 1)), []);
});

test('pickDominantVisibleIndex picks the single highest-visibility Reel', () => {
  assert.equal(
    pickDominantVisibleIndex([
      { index: 1, ratio: 0.2 },
      { index: 2, ratio: 0.85 },
      { index: 3, ratio: 0.1 },
    ]),
    2
  );
  assert.equal(
    pickDominantVisibleIndex([
      { index: 0, ratio: 0.3 },
      { index: 1, ratio: 0.4 },
    ]),
    null
  );
});

test('URL validation and Firebase Storage detection handle gs:// and reject unsafe schemes', () => {
  assert.equal(isGsUri('gs://my-bucket/videos/reel1.mp4'), true);
  assert.equal(isGsUri('https://example.com/reel1.mp4'), false);
  assert.equal(
    isFirebaseStorageUrl('https://firebasestorage.googleapis.com/v0/b/proj/o/a.mp4?alt=media'),
    true
  );
  assert.equal(isValidPlayableVideoUrl('https://example.com/a.mp4'), true);
  assert.equal(isValidPlayableVideoUrl('hs-cloud://media/cm_123.mp4'), true);
  assert.equal(isValidPlayableVideoUrl('gs://bucket/a.mp4'), true);
  assert.equal(isValidPlayableVideoUrl('javascript:alert(1)'), false);
  assert.equal(isValidPlayableVideoUrl(''), false);
});

test('classifyVideoError diagnoses offline, 404, 403, stalled, decode, and unsupported errors accurately', () => {
  assert.equal(classifyVideoError({ isOffline: true }).kind, 'offline');
  assert.equal(classifyVideoError({ httpStatus: 404, url: 'https://a.com/v.mp4' }).kind, 'not_found');
  assert.equal(classifyVideoError({ httpStatus: 403, url: 'https://a.com/v.mp4' }).kind, 'forbidden');
  assert.equal(classifyVideoError({ isStalled: true, url: 'https://a.com/v.mp4' }).kind, 'stalled');
  assert.equal(classifyVideoError({ mediaErrorCode: 4, url: 'https://a.com/v.mp4' }).kind, 'unsupported');
  assert.equal(classifyVideoError({ mediaErrorCode: 3, url: 'https://a.com/v.mp4' }).kind, 'decode');
  assert.equal(classifyVideoError({ mediaErrorCode: 2, url: 'https://a.com/v.mp4' }).kind, 'network');
  assert.equal(classifyVideoError({ url: 'javascript:bad' }).kind, 'invalid_url');
  assert.equal(pickQualityHintLabel('auto', 'slow'), 'ऑटो (डेटा सेवर)');
  assert.equal(pickQualityHintLabel('auto', 'fast'), 'ऑटो (HD)');
  assert.equal(pickQualityHintLabel('480p', 'fast'), '480p डेटा सेवर');
});

test('isReelPost classifies video posts with mediaUrl and rejects photos or empty urls', () => {
  assert.equal(isReelPost({ mediaType: 'video', mediaUrl: 'https://example.com/a.mp4' }), true);
  assert.equal(isReelPost({ mediaType: 'video', mediaUrl: 'hs-cloud://media/cm_123.mp4' }), true);
  assert.equal(isReelPost({ mediaType: 'video', mediaUrl: '' }), false);
  assert.equal(isReelPost({ mediaType: 'photo', mediaUrl: 'https://example.com/a.jpg' }), false);
  assert.equal(isReelPost(null), false);
});

test('shouldAutoPlayReel honors explicit user Play even when autoPlay preference is false', () => {
  assert.equal(
    shouldAutoPlayReel({
      isActive: true,
      isPaused: false,
      autoPlayPref: false,
      userInitiatedPlay: true,
      isOffline: false,
      hasDiagnosis: false,
    }),
    true
  );
  assert.equal(
    shouldAutoPlayReel({
      isActive: true,
      isPaused: false,
      autoPlayPref: false,
      userInitiatedPlay: false,
      isOffline: false,
      hasDiagnosis: false,
    }),
    false
  );
  assert.equal(
    shouldAutoPlayReel({
      isActive: false,
      isPaused: false,
      autoPlayPref: true,
      userInitiatedPlay: true,
      isOffline: false,
      hasDiagnosis: false,
    }),
    false
  );
});

