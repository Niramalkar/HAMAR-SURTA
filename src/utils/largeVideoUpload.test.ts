import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_FIRESTORE_FALLBACK_BYTES,
  MAX_STORAGE_VIDEO_BYTES,
  buildUploadFingerprint,
  formatUploadSpeedAndEta,
  hasDuplicateActiveSession,
  normalizeVideoMimeType,
  validateLargeUploadSize,
} from './largeVideoUpload.ts';

test('normalizeVideoMimeType infers valid video MIME types when browser leaves type empty', () => {
  assert.equal(normalizeVideoMimeType('dance.mp4', ''), 'video/mp4');
  assert.equal(normalizeVideoMimeType('clip.MOV', ''), 'video/quicktime');
  assert.equal(normalizeVideoMimeType('reel.webm', 'video/webm; codecs=vp9'), 'video/webm');
  assert.equal(normalizeVideoMimeType('photo.jpg', 'image/jpeg'), 'image/jpeg');
});

test('validateLargeUploadSize allows 100MB, 250MB, 500MB, and 1GB videos via Firebase Storage', () => {
  const sizes = [100, 250, 500, 1024];
  for (const mb of sizes) {
    const res = validateLargeUploadSize(mb * 1024 * 1024, 'video/mp4', `big_${mb}.mp4`);
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.isVideo, true);
      assert.equal(res.requiresFirebaseStorage, true);
    }
  }
  const smallVideo = validateLargeUploadSize(12 * 1024 * 1024, 'video/mp4', 'small.mp4');
  assert.equal(smallVideo.ok, true);
  if (smallVideo.ok) {
    assert.equal(smallVideo.requiresFirebaseStorage, false);
  }
  assert.equal(
    validateLargeUploadSize(MAX_STORAGE_VIDEO_BYTES + 1, 'video/mp4', 'too_big.mp4').ok,
    false
  );
  assert.equal(
    validateLargeUploadSize(MAX_FIRESTORE_FALLBACK_BYTES + 1, 'image/jpeg', 'huge.jpg').ok,
    false
  );
  assert.equal(validateLargeUploadSize(0, 'video/mp4', 'empty.mp4').ok, false);
});

test('formatUploadSpeedAndEta computes readable MB/s and remaining time', () => {
  const res = formatUploadSpeedAndEta(10 * 1024 * 1024, 50 * 1024 * 1024, 2000);
  assert.equal(res.speedLabel, '5.0 MB/s');
  assert.equal(res.etaLabel, '8 से');
  assert.equal(formatUploadSpeedAndEta(100, 1000, 100).speedLabel, 'गणना हो रही है...');
});

test('hasDuplicateActiveSession detects in-progress duplicate uploads by fingerprint', () => {
  const fp = buildUploadFingerprint({ name: 'festival.mp4', size: 250_000_000, lastModified: 123 });
  assert.equal(
    hasDuplicateActiveSession(
      [
        {
          id: 'u1',
          fingerprint: fp,
          fileName: 'festival.mp4',
          mimeType: 'video/mp4',
          totalBytes: 250_000_000,
          loadedBytes: 100_000,
          percent: 1,
          status: 'uploading',
          requiresFirebaseStorage: true,
          updatedAtMs: Date.now(),
        },
      ],
      fp
    ),
    true
  );
  assert.equal(
    hasDuplicateActiveSession(
      [
        {
          id: 'u2',
          fingerprint: fp,
          fileName: 'festival.mp4',
          mimeType: 'video/mp4',
          totalBytes: 250_000_000,
          loadedBytes: 250_000_000,
          percent: 100,
          status: 'completed',
          requiresFirebaseStorage: true,
          updatedAtMs: Date.now(),
        },
      ],
      fp
    ),
    false
  );
});
