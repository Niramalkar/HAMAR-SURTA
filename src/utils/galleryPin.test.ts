import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_GALLERY_PIN,
  hashGalleryPin,
  sanitizePinInput,
  validateNewGalleryPin,
  verifyGalleryPin,
} from './galleryPin';
import {
  NSS_ALBUM_NAME,
  NSS_GALLERY_ENTRIES,
  buildNssGalleryPosts,
  mergeGalleryPosts,
} from './nssGallerySeed';
import { resolveAssetUrl } from './accessControl';

test('default gallery PIN is 2026 and unlocks correctly', () => {
  assert.equal(DEFAULT_GALLERY_PIN, '2026');
  assert.deepEqual(verifyGalleryPin('2026'), { ok: true });
  assert.deepEqual(verifyGalleryPin(' 2026 '), { ok: true });
});

test('wrong or incomplete PIN is rejected with Hindi error message', () => {
  const emptyRes = verifyGalleryPin('');
  assert.equal(emptyRes.ok, false);
  assert.ok(!emptyRes.ok && emptyRes.error.includes('PIN'));

  const shortRes = verifyGalleryPin('20');
  assert.equal(shortRes.ok, false);

  const wrongRes = verifyGalleryPin('1234');
  assert.equal(wrongRes.ok, false);
  assert.ok(!wrongRes.ok && wrongRes.error.includes('गलत PIN'));
});

test('custom PIN hash overrides default PIN verification', () => {
  const customHash = hashGalleryPin('9876');
  assert.equal(verifyGalleryPin('9876', customHash).ok, true);
  assert.equal(verifyGalleryPin('2026', customHash).ok, false);
});

test('PIN input sanitization keeps digits only and validates new PIN confirmation', () => {
  assert.equal(sanitizePinInput('ab20cd26ef'), '2026');
  assert.equal(sanitizePinInput('1234567890', 8), '12345678');

  assert.equal(validateNewGalleryPin('123', '123').ok, false);
  assert.equal(validateNewGalleryPin('4567', '7654').ok, false);
  assert.deepEqual(validateNewGalleryPin('4567', '4567'), {
    ok: true,
    cleanPin: '4567',
  });
});

test('NSS gallery seed includes all 50 unique photos with existing local asset files', () => {
  assert.equal(NSS_GALLERY_ENTRIES.length, 50);
  const posts = buildNssGalleryPosts();
  assert.equal(posts.length, 50);

  const ids = new Set<string>();
  const urls = new Set<string>();
  for (const post of posts) {
    assert.equal(post.mediaType, 'photo');
    assert.equal(post.album, NSS_ALBUM_NAME);
    assert.equal(post.isCloudGallery, true);
    assert.equal(post.status, 'active');
    assert.ok(!ids.has(post.id), `Duplicate id: ${post.id}`);
    assert.ok(!urls.has(post.mediaUrl), `Duplicate url: ${post.mediaUrl}`);
    ids.add(post.id);
    urls.add(post.mediaUrl);

    const diskPath = path.resolve(process.cwd(), 'public', post.mediaUrl.replace(/^\//, ''));
    assert.ok(fs.existsSync(diskPath), `Missing image asset on disk: ${diskPath}`);
    assert.equal(resolveAssetUrl(post.mediaUrl), `.${post.mediaUrl}`);
  }
});

test('mergeGalleryPosts combines server posts and NSS seeds without duplicates and honors hidden IDs', () => {
  const existing = buildNssGalleryPosts().slice(0, 2);
  existing[0] = { ...existing[0], likesCount: 7 };

  const customVideo = {
    ...existing[0],
    id: 'vid_new_1',
    mediaType: 'video' as const,
    mediaUrl: '/uploads/public/sample.mp4',
    createdAtMs: Date.now(),
    updatedAtMs: Date.now(),
  };

  const hidden = new Set(['nss_2026_50']);
  const merged = mergeGalleryPosts([customVideo, ...existing], hidden);

  assert.equal(merged.length, 50); // 49 NSS + 1 custom video
  assert.equal(merged[0].id, 'vid_new_1');
  assert.equal(merged.find((p) => p.id === 'nss_2026_01')?.likesCount, 7);
  assert.equal(merged.find((p) => p.id === 'nss_2026_50'), undefined);
});

test('mergeGalleryPosts hides all 50 bundled NSS seeds when hideBundledSeeds is true while preserving user uploads', () => {
  const sample = buildNssGalleryPosts().slice(0, 1)[0];
  const userPhoto = {
    ...sample,
    id: 'user_photo_999',
    mediaUrl: 'hs-cloud://media_user_999.jpg',
    createdAtMs: Date.now(),
    updatedAtMs: Date.now(),
  };
  const userVideo = {
    ...sample,
    id: 'user_video_999',
    mediaType: 'video' as const,
    mediaUrl: 'hs-cloud://media_vid_999.mp4',
    createdAtMs: Date.now() - 1000,
    updatedAtMs: Date.now() - 1000,
  };

  const merged = mergeGalleryPosts([sample, userPhoto, userVideo], new Set(), true);
  assert.equal(merged.length, 2);
  assert.deepEqual(
    merged.map((p) => p.id),
    ['user_photo_999', 'user_video_999']
  );
});

