import test from 'node:test';
import assert from 'node:assert/strict';
import {
  coerceNonNegativeInt,
  extractFileExtension,
  inferMediaKindFromUrl,
  makeDescendingPostId,
  validateMediaFileForType,
  validateMediaUrlForType,
} from './mediaValidation.ts';

test('photo target rejects video and audio files even with ambiguous or missing MIME', () => {
  const mp4Video = validateMediaFileForType('photo', { name: 'dance.mp4', type: 'video/mp4', size: 1024 });
  assert.equal(mp4Video.ok, false);

  const movNoMime = validateMediaFileForType('photo', { name: 'clip.MOV', type: '', size: 2048 });
  assert.equal(movNoMime.ok, false);

  const octetMp4 = validateMediaFileForType('photo', {
    name: 'reel.mp4',
    type: 'application/octet-stream',
    size: 4096,
  });
  assert.equal(octetMp4.ok, false);

  const mp3Audio = validateMediaFileForType('photo', { name: 'song.mp3', type: 'audio/mpeg', size: 1024 });
  assert.equal(mp3Audio.ok, false);

  const validJpg = validateMediaFileForType('photo', { name: 'bastar.jpg', type: 'image/jpeg', size: 5000 });
  assert.equal(validJpg.ok, true);
  if (validJpg.ok) assert.equal(validJpg.detectedKind, 'photo');
});

test('video and audio targets reject mismatched media types', () => {
  assert.equal(validateMediaFileForType('video', { name: 'pic.png', type: 'image/png', size: 100 }).ok, false);
  assert.equal(validateMediaFileForType('video', { name: 'reel.webm', type: 'video/webm', size: 100 }).ok, true);
  assert.equal(validateMediaFileForType('audio', { name: 'clip.mp4', type: 'video/mp4', size: 100 }).ok, false);
  assert.equal(validateMediaFileForType('audio', { name: 'sua.mp3', type: 'audio/mpeg', size: 100 }).ok, true);
  assert.equal(validateMediaFileForType('photo', { name: 'empty.jpg', type: 'image/jpeg', size: 0 }).ok, false);
});

test('URL media validation rejects video links under photo tab', () => {
  assert.equal(validateMediaUrlForType('photo', 'https://cdn.example.com/video.mp4?token=123').ok, false);
  assert.equal(validateMediaUrlForType('photo', 'https://youtu.be/abc123').ok, false);
  assert.equal(validateMediaUrlForType('photo', 'data:video/mp4;base64,AAAA').ok, false);
  assert.equal(validateMediaUrlForType('photo', 'https://cdn.example.com/photo.webp?w=800').ok, true);
  assert.equal(validateMediaUrlForType('video', 'https://cdn.example.com/photo.jpg').ok, false);
  assert.equal(extractFileExtension('https://example.com/path/clip.MP4?alt=media'), '.mp4');
  assert.equal(inferMediaKindFromUrl('/api/media/vid_123.mp4'), 'video');
});

test('descending post IDs sort newest-first lexicographically before legacy IDs', () => {
  const older = makeDescendingPostId(1797000000000, 'abc');
  const newer = makeDescendingPostId(1798000000000, 'xyz');
  assert.ok(newer < older, 'newer post ID must sort before older post ID');
  assert.ok(newer < 'cg_seed_1', 'newer post ID must sort before seed IDs');
  assert.ok(newer < 'post_1797', 'newer post ID must sort before legacy post_ IDs');
});

test('coerceNonNegativeInt safely converts invalid or negative numbers to 0', () => {
  assert.equal(coerceNonNegativeInt('not-a-num'), 0);
  assert.equal(coerceNonNegativeInt(-50), 0);
  assert.equal(coerceNonNegativeInt(123.6), 124);
});
