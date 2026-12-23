import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPostShareLink,
  canDeletePost,
  canEditPost,
  clampIndex,
  clampZoomScale,
  computePinchDistance,
  formatPlaybackTime,
  getVideoPreloadForQuality,
  getVideoQualityLabel,
  isDoubleTapEvent,
  nextCircularIndex,
  prevCircularIndex,
  resolveSwipeDirection,
} from './mediaHub.ts';

test('post edit and delete permissions restrict actions strictly to owner or admin', () => {
  const userPost = { id: 'post_1', authorId: 'user_a' };
  const bundledPost = { id: 'nss_2026_01', authorId: 'admitter_primary' };

  const owner = { uid: 'user_a', role: 'member' as const };
  const stranger = { uid: 'user_b', role: 'member' as const };
  const admin = { uid: 'admin_1', role: 'admitter' as const };

  assert.equal(canDeletePost(userPost, owner, false), true);
  assert.equal(canEditPost(userPost, owner, false), true);
  assert.equal(canDeletePost(userPost, stranger, false), false);
  assert.equal(canEditPost(userPost, stranger, false), false);
  assert.equal(canDeletePost(userPost, admin, true), true);
  assert.equal(canDeletePost(userPost, null, false), false);

  // Bundled gallery seeds require admin role
  assert.equal(canDeletePost(bundledPost, owner, false), false);
  assert.equal(canDeletePost(bundledPost, admin, true), true);
});

test('circular indexing, clamping, swipe direction, double tap, and pinch zoom math behave accurately', () => {
  assert.equal(clampIndex(-2, 5), 0);
  assert.equal(clampIndex(3, 5), 3);
  assert.equal(clampIndex(9, 5), 4);
  assert.equal(clampIndex(0, 0), 0);

  assert.equal(nextCircularIndex(4, 5), 0);
  assert.equal(prevCircularIndex(0, 5), 4);

  assert.equal(resolveSwipeDirection(-80, 12), 'left');
  assert.equal(resolveSwipeDirection(90, -10), 'right');
  assert.equal(resolveSwipeDirection(10, -90), 'up');
  assert.equal(resolveSwipeDirection(8, 75), 'down');
  assert.equal(resolveSwipeDirection(20, 20), null);

  assert.equal(isDoubleTapEvent(1000, 1240), true);
  assert.equal(isDoubleTapEvent(1000, 1500), false);
  assert.equal(isDoubleTapEvent(0, 200), false);

  assert.equal(computePinchDistance({ x: 0, y: 0 }, { x: 30, y: 40 }), 50);
  assert.equal(clampZoomScale(0.2), 1);
  assert.equal(clampZoomScale(2.5), 2.5);
  assert.equal(clampZoomScale(10), 4);
});

test('playback formatting, quality labels, preload modes, and share links work cleanly', () => {
  assert.equal(formatPlaybackTime(0), '0:00');
  assert.equal(formatPlaybackTime(65), '1:05');
  assert.equal(formatPlaybackTime(125.9), '2:05');
  assert.equal(formatPlaybackTime(Number.NaN), '0:00');

  assert.equal(getVideoQualityLabel('auto'), 'ऑटो (Auto)');
  assert.equal(getVideoQualityLabel('480p'), 'डेटा सेवर (480p)');
  assert.equal(getVideoPreloadForQuality('480p'), 'metadata');
  assert.equal(getVideoPreloadForQuality('1080p'), 'auto');

  assert.equal(
    buildPostShareLink('nss_2026_01', 'https://niramalkar.github.io/HAMAR-SURTA/?foo=bar#old'),
    'https://niramalkar.github.io/HAMAR-SURTA/#post-nss_2026_01'
  );
});
