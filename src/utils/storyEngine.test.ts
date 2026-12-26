import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STORY_BG_PRESETS,
  STORY_FILTERS,
  computeStoryCoverCrop,
  filterActiveStories,
  getStoryBgCss,
  getStoryFilterCss,
  mergeOptimisticAndServerStories,
  wrapStoryTextLines,
} from './storyEngine.ts';

test('story presets include at least 10 backgrounds and 5 filters', () => {
  assert.ok(STORY_BG_PRESETS.length >= 10);
  assert.equal(STORY_FILTERS.length, 5);
  assert.equal(getStoryFilterCss('noir').includes('grayscale'), true);
  assert.equal(getStoryFilterCss('normal'), 'none');
  assert.equal(getStoryBgCss('terracotta', '#123456'), '#123456');
});

test('filterActiveStories strictly excludes expired stories', () => {
  const now = 1_700_000_000_000;
  const result = filterActiveStories(
    [
      { id: 'expired', expiresAtMs: now - 1000 },
      { id: 'active', expiresAtMs: now + 60_000 },
      { id: 'missing', expiresAtMs: undefined },
    ],
    now
  );
  assert.deepEqual(
    result.map((r) => r.id),
    ['active']
  );
});

test('mergeOptimisticAndServerStories deduplicates completed story IDs safely', () => {
  const now = 1_700_000_000_000;
  const base = {
    authorId: 'u1',
    authorName: 'A',
    authorAvatar: '',
    mediaType: 'photo' as const,
    mediaUrl: 'https://example.com/1.jpg',
    caption: '',
    createdAtMs: now,
    expiresAtMs: now + 3600_000,
  };
  const merged = mergeOptimisticAndServerStories(
    [{ ...base, id: 'st_1' }],
    [
      { ...base, id: 'st_1', isOptimistic: true },
      { ...base, id: 'opt_2', isOptimistic: true, uploadStatus: 'uploading', uploadPct: 40 },
    ],
    now
  );
  assert.deepEqual(
    merged.map((m) => m.id),
    ['st_1', 'opt_2']
  );
});

test('computeStoryCoverCrop fits landscape photos cleanly inside 1080x1920 with zoom and pan', () => {
  const cover = computeStoryCoverCrop(1920, 1080, 1080, 1920, 'cover', 1, 0, 0);
  assert.ok(cover.dh >= 1920);
  assert.ok(cover.dw > 1080);
  const contain = computeStoryCoverCrop(1920, 1080, 1080, 1920, 'contain', 1, 0, 0);
  assert.equal(Math.round(contain.dw), 1080);
  assert.ok(contain.dh < 1920);
  const zoomed = computeStoryCoverCrop(1080, 1920, 1080, 1920, 'cover', 1.5, 1, 0);
  assert.ok(zoomed.dw > 1080);
});

test('wrapStoryTextLines splits long text cleanly without losing words', () => {
  const lines = wrapStoryTextLines('हमर छत्तीसगढ़ सुग्घर छत्तीसगढ़ जय जोहार संगवारी हो', 16);
  assert.ok(lines.length >= 3);
  assert.ok(lines.join(' ').includes('जोहार'));
});
