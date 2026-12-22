import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CLOUD_CHUNK_RAW_BYTES,
  MAX_CLOUD_CHUNKS,
  MAX_CLOUD_MEDIA_BYTES,
  bytesToBase64,
  base64ToBytes,
  formatCloudErrorMessage,
  inferSafeExtension,
  makeCloudMediaUrl,
  makeLocalMediaUrl,
  parseVirtualMediaRef,
  reassembleBase64Chunks,
  splitBytesIntoBase64Chunks,
} from './cloudMedia.ts';
import { stripInternalMediaSignature } from './accessControl.ts';
import { validateMediaUrlForType } from './mediaValidation.ts';

test('base64 chunk splitting and reassembly preserves arbitrary bytes across chunk boundaries', () => {
  const sizes = [0, 1, 2, 3, 17, 1024, CLOUD_CHUNK_RAW_BYTES + 12345];
  for (const size of sizes) {
    const original = new Uint8Array(size);
    for (let i = 0; i < size; i++) {
      original[i] = (i * 31 + 7) % 256;
    }

    const chunks = splitBytesIntoBase64Chunks(original, 900);
    assert.ok(chunks.length >= 1);
    for (const chunk of chunks) {
      assert.ok(chunk.length <= 1204, 'each base64 chunk stays cleanly bounded');
    }
    const restored = reassembleBase64Chunks(chunks);
    assert.deepEqual(restored, original);
  }

  const sample = new TextEncoder().encode('हमर सुरता छत्तीसगढ़ 🌾');
  assert.deepEqual(base64ToBytes(bytesToBase64(sample)), sample);
});

test('default Firestore chunk size never exceeds 450000 chars', () => {
  const bytes = new Uint8Array(CLOUD_CHUNK_RAW_BYTES * 2 + 50);
  bytes.fill(170);
  const chunks = splitBytesIntoBase64Chunks(bytes);
  assert.equal(chunks.length, 3);
  assert.ok(chunks[0].length <= 450000);
  assert.ok(chunks[1].length <= 450000);
  assert.deepEqual(reassembleBase64Chunks(chunks), bytes);
});

test('hs-cloud and hs-local virtual URLs build, parse, and validate media extensions strictly', () => {
  const photoUrl = makeCloudMediaUrl('media', 'cm_abc123', '.JPG');
  assert.equal(photoUrl, 'hs-cloud://media/cm_abc123.jpg');
  const parsed = parseVirtualMediaRef(photoUrl);
  assert.deepEqual(parsed, {
    scheme: 'hs-cloud',
    scope: 'media',
    mediaId: 'cm_abc123',
    ext: '.jpg',
  });

  const localVideo = makeLocalMediaUrl('private', 'prv_999', '.mp4');
  assert.equal(localVideo, 'hs-local://private/prv_999.mp4');
  assert.equal(validateMediaUrlForType('photo', photoUrl).ok, true);
  assert.equal(validateMediaUrlForType('photo', localVideo).ok, false);
  assert.equal(validateMediaUrlForType('video', localVideo).ok, true);
  assert.equal(validateMediaUrlForType('audio', 'hs-cloud://media/cm_song1.mp3').ok, true);
  assert.equal(validateMediaUrlForType('photo', 'javascript:alert(1)').ok, false);
});

test('inferSafeExtension resolves filename or MIME types cleanly including HEIC/HEIF', () => {
  assert.equal(inferSafeExtension('festival_photo.PNG', 'image/png'), '.png');
  assert.equal(inferSafeExtension('blob', 'video/mp4; codecs=avc1'), '.mp4');
  assert.equal(inferSafeExtension('track', 'audio/mpeg'), '.mp3');
  assert.equal(inferSafeExtension('camera_shot', 'image/heic'), '.heic');
  assert.equal(inferSafeExtension('camera_shot', 'image/heif'), '.heif');
});

test('stripInternalMediaSignature preserves external HTTPS query params and strips /api/media sigs', () => {
  assert.equal(stripInternalMediaSignature('/api/media/a.jpg?sig=123.abc'), '/api/media/a.jpg');
  assert.equal(
    stripInternalMediaSignature('/api/private-media/prv_1/file.mp4?sig=xyz'),
    '/api/private-media/prv_1/file.mp4'
  );
  const firebaseStorageUrl =
    'https://firebasestorage.googleapis.com/v0/b/proj/o/pic.jpg?alt=media&token=abc-123';
  assert.equal(stripInternalMediaSignature(firebaseStorageUrl), firebaseStorageUrl);
  assert.equal(
    stripInternalMediaSignature('hs-cloud://media/cm_123.jpg'),
    'hs-cloud://media/cm_123.jpg'
  );
});

test('formatCloudErrorMessage translates raw Firestore JSON errors into readable Hindi messages', () => {
  const permJson = JSON.stringify({
    error: 'Missing or insufficient permissions.',
    operationType: 'create',
    path: 'cloud_media/cm_123',
  });
  const permFormatted = formatCloudErrorMessage(new Error(permJson));
  assert.ok(!permFormatted.includes('operationType'));
  assert.ok(permFormatted.includes('अनुमति अस्वीकृत'));

  const quotaFormatted = formatCloudErrorMessage('FirebaseError: Quota exceeded (resource-exhausted)');
  assert.ok(quotaFormatted.includes('दैनिक सीमा'));

  const offlineFormatted = formatCloudErrorMessage('Failed to get document because the client is offline.');
  assert.ok(offlineFormatted.includes('नेटवर्क'));

  assert.equal(
    formatCloudErrorMessage('यह फ़ोटो उपलब्ध नहीं है।'),
    'यह फ़ोटो उपलब्ध नहीं है।'
  );
});

test('50 MB cloud media limit fits within MAX_CLOUD_CHUNKS and Firestore chunk bounds', () => {
  assert.equal(MAX_CLOUD_MEDIA_BYTES, 50 * 1024 * 1024);
  const maxChunksNeeded = Math.ceil(MAX_CLOUD_MEDIA_BYTES / CLOUD_CHUNK_RAW_BYTES);
  assert.ok(maxChunksNeeded <= MAX_CLOUD_CHUNKS);
  assert.ok(MAX_CLOUD_CHUNKS <= 180);
});
