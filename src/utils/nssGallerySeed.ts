import type { PostItem } from '../types';

export const NSS_ALBUM_NAME = 'NSS शिविर 2026';
export const NSS_EVENT_DATE_LABEL = '12/10/2026';
export const NSS_EVENT_TIMESTAMP_MS = Date.UTC(2026, 9, 12, 10, 20, 0);

export interface NssPhotoSeedEntry {
  index: number;
  filename: string;
  caption: string;
}

const ORDERED_FILENAMES: string[] = [
  '1__1__02b35292.jpeg',
  '1__2__2c5f9774.jpeg',
  '1__3__b2216402.jpeg',
  '1__4__2252c733.jpeg',
  '1__5__4f732e0b.jpeg',
  '1__6__0231254a.jpeg',
  '1__7__dcb13b33.jpeg',
  '1__8__eeda8ec2.jpeg',
  '1__9__fc90f850.jpeg',
  '1__10__5f480997.jpeg',
  '1__11__5bd49976.jpeg',
  '1__12__25e21eb9.jpeg',
  '1__13__4e7f60f4.jpeg',
  '1__14__88df0fce.jpeg',
  '1__15__616a50a3.jpeg',
  '1__16__91af0549.jpeg',
  '1__17__b71cdef8.jpeg',
  '1__18__cf3a9552.jpeg',
  '1__19__9f63ed7e.jpeg',
  '1__20__d5dba0f8.jpeg',
  '1__21__e60062cd.jpeg',
  '1__22__62df8c4c.jpeg',
  '1__23__6e170b4e.jpeg',
  '1__24__c52cae8e.jpeg',
  '1__25__7e6ba2d7.jpeg',
  '1__26__802a63b6.jpeg',
  '1__27__3163a45a.jpeg',
  '1__28__e591c686.jpeg',
  '1__29__79a0d173.jpeg',
  '1__30__b8783fec.jpeg',
  '1__31__ccb09497.jpeg',
  '1__32__a6a2957b.jpeg',
  '1__33__037fb60d.jpeg',
  '1__34__4a430a3d.jpeg',
  '1__35__8566f11f.jpeg',
  '1__36__d763274f.jpeg',
  '1__37__dea77943.jpeg',
  '1__38__c5696bb0.jpeg',
  '1__39__0e3e85e2.jpeg',
  '1__40__35be733c.jpeg',
  '1__41__90448ed2.jpeg',
  '1__42__f1572b0f.jpeg',
  '1__43__c2318b17.jpeg',
  '1__44__718f1fb1.jpeg',
  '1__45__457b647b.jpeg',
  '1__46__e4d26d26.jpeg',
  '1__47__afe37e52.jpeg',
  '1__48__ba10658e.jpeg',
  '1__49__d3dca6a5.jpeg',
  '1__50__a9c9afe9.jpeg',
];

export const NSS_GALLERY_ENTRIES: NssPhotoSeedEntry[] = ORDERED_FILENAMES.map((filename, i) => {
  const num = i + 1;
  return {
    index: num,
    filename,
    caption: `राष्ट्रीय सेवा योजना (NSS) प्रशस्ति-पत्र वितरण समारोह — स्वामी आत्मानंद उत्कृष्ट (हिन्दी) विद्यालय सिंगपुर (फ़ोटो #${num}, दिनांक ${NSS_EVENT_DATE_LABEL})। #NSS #सिंगपुर #हमरसुरता #प्रशस्तिपत्र #2026`,
  };
});

export function getNssPostId(index: number): string {
  return `nss_2026_${String(index).padStart(2, '0')}`;
}

export function isNssGalleryPost(post: Pick<PostItem, 'id' | 'album'>): boolean {
  return post.id.startsWith('nss_2026_') || post.album === NSS_ALBUM_NAME;
}

export function buildNssGalleryPosts(
  authorId = 'admitter_primary',
  authorName = 'हमर सुरता एडमिटर',
  authorUsername = 'admitter',
  authorAvatar = './src/assets/images/cg_artist_portrait_1797066206454.jpg'
): PostItem[] {
  return NSS_GALLERY_ENTRIES.map((entry) => {
    // Keep #1 newest within the NSS album so photos appear in 1..50 order
    const createdAtMs = NSS_EVENT_TIMESTAMP_MS + (ORDERED_FILENAMES.length - entry.index) * 1000;
    return {
      id: getNssPostId(entry.index),
      authorId,
      authorName,
      authorUsername,
      authorAvatar,
      mediaType: 'photo',
      mediaUrl: `/assets/aistudio/${entry.filename}`,
      coverUrl: '',
      caption: entry.caption,
      album: NSS_ALBUM_NAME,
      playlist: '',
      chhattisgarhCategory: 'संस्कृति',
      hashtags: ['#NSS', '#सिंगपुर', '#हमरसुरता', '#प्रशस्तिपत्र', '#2026'],
      isCloudGallery: true,
      isFullSize: true,
      fileSizeBytes: 0,
      likesCount: 0,
      commentsCount: 0,
      sharesCount: 0,
      likedByMe: false,
      isFeatured: true,
      status: 'active',
      createdAtMs,
      updatedAtMs: createdAtMs,
    };
  });
}

export function mergeGalleryPosts(
  serverPosts: PostItem[],
  hiddenIds?: ReadonlySet<string>,
  hideBundledSeeds = false
): PostItem[] {
  const seenIds = new Set<string>();
  const merged: PostItem[] = [];

  for (const post of serverPosts) {
    if (hiddenIds?.has(post.id)) continue;
    if (hideBundledSeeds && post.id.startsWith('nss_2026_')) continue;
    if (post.status === 'removed') continue;
    if (seenIds.has(post.id)) continue;
    seenIds.add(post.id);
    merged.push(post);
  }

  if (!hideBundledSeeds) {
    for (const seed of buildNssGalleryPosts()) {
      if (hiddenIds?.has(seed.id)) continue;
      if (seenIds.has(seed.id)) continue;
      seenIds.add(seed.id);
      merged.push(seed);
    }
  }

  return merged.sort((a, b) => b.createdAtMs - a.createdAtMs);
}
