import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { PostItem, UserPublic } from '../types';
import { formatHindiDateTime } from '../services/api';
import type { MediaPreferences } from '../utils/mediaHub';
import { isReelPost } from '../utils/reelsEngine';
import { PostCard } from './PostCard';
import { ResolvedImg, ResolvedVideo } from './ResolvedMedia';
import { MediaActionsMenu } from './MediaActionsMenu';
import { ReelsViewerModal } from './ReelsViewerModal';
import {
  Film,
  Heart,
  LayoutGrid,
  List,
  Play,
  Search,
  Video,
} from 'lucide-react';

const LazyReelThumb: React.FC<{ post: PostItem; viewerOpen: boolean }> = ({
  post,
  viewerOpen,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    // Always prioritize static poster image — zero video decoder cost!
    if (post.coverUrl) return;
    const node = containerRef.current;
    if (!node) return;
    if (typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.some((entry) => entry.isIntersecting);
        setInView(visible);
      },
      { rootMargin: '160px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [post.coverUrl]);

  return (
    <div ref={containerRef} className="w-full h-full bg-slate-950 relative">
      {post.coverUrl ? (
        <ResolvedImg
          src={post.coverUrl}
          alt={post.caption || post.authorName}
          loading="lazy"
          decoding="async"
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
        />
      ) : inView && !viewerOpen ? (
        <ResolvedVideo
          src={post.mediaUrl}
          preload="metadata"
          muted
          playsInline
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-slate-900 via-slate-950 to-slate-900">
          <Film className="w-8 h-8 text-white/25" />
        </div>
      )}
    </div>
  );
};

interface VideoSectionViewProps {
  posts: PostItem[];
  currentProfile: UserPublic | null;
  isAdmin: boolean;
  savedIds: ReadonlySet<string>;
  mediaPrefs: MediaPreferences;
  canDownload?: boolean;
  onToggleSave: (postId: string) => void;
  onUpdateMediaPref: <K extends keyof MediaPreferences>(
    key: K,
    value: MediaPreferences[K]
  ) => void;
  onOpenVideoComposer: () => void;
  onOpenUserProfile: (uid: string) => void;
  onPostDeleted: (postId: string) => void;
  onPostUpdated?: (updated: PostItem) => void;
  onHashtagClick: (tag: string) => void;
  onRequireAuth?: () => void;
  onOpenQr?: (post: PostItem) => void;
}

export const VideoSectionView: React.FC<VideoSectionViewProps> = ({
  posts,
  currentProfile,
  isAdmin,
  savedIds,
  mediaPrefs,
  canDownload = true,
  onToggleSave,
  onUpdateMediaPref,
  onOpenVideoComposer,
  onOpenUserProfile,
  onPostDeleted,
  onPostUpdated,
  onHashtagClick,
  onRequireAuth,
  onOpenQr,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [viewMode, setViewMode] = useState<'reels' | 'feed'>('reels');
  const [categoryFilter, setCategoryFilter] = useState('सभी');
  const [activeReelIndex, setActiveReelIndex] = useState<number | null>(null);
  const [toastMsg, setToastMsg] = useState('');

  const allVideos = useMemo(() => posts.filter((p) => isReelPost(p)), [posts]);

  const categories = useMemo(() => {
    const set = new Set<string>(['सभी']);
    for (const v of allVideos) {
      if (v.chhattisgarhCategory) set.add(v.chhattisgarhCategory);
      if (v.album) set.add(v.album);
    }
    return Array.from(set).slice(0, 8);
  }, [allVideos]);

  const videoPosts = useMemo(() => {
    return allVideos.filter((p) => {
      if (
        categoryFilter !== 'सभी' &&
        p.chhattisgarhCategory !== categoryFilter &&
        p.album !== categoryFilter
      ) {
        return false;
      }
      if (!searchTerm.trim()) return true;
      const q = searchTerm.toLowerCase();
      return (
        p.caption.toLowerCase().includes(q) ||
        p.authorName.toLowerCase().includes(q) ||
        p.chhattisgarhCategory.toLowerCase().includes(q)
      );
    });
  }, [allVideos, categoryFilter, searchTerm]);

  const notify = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((prev) => (prev === msg ? '' : prev)), 2600);
  };

  return (
    <div className="space-y-5">
      <div className="bg-white/95 dark:bg-[#171A21]/95 backdrop-blur-md border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2 text-slate-900 dark:text-white">
            <Film className="w-5 h-5 text-[#D95D24]" />
            Reels और वीडियो सेक्शन
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            किसी भी वीडियो पर टैप करें और ऊपर-नीचे स्वाइप करके Instagram Reels की तरह देखें।
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenVideoComposer}
          className="hs-btn min-h-[44px] px-4 py-2 rounded-xl bg-gradient-to-r from-[#D95D24] to-[#E87A2B] text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 shadow-md hover:opacity-95 shrink-0"
        >
          <Video className="w-4 h-4" />
          वीडियो अपलोड करें
        </button>
      </div>

      {toastMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 text-xs font-semibold">
          {toastMsg}
        </div>
      )}

      {/* Search & Mode Switcher */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="वीडियो कैप्शन, कलाकार या श्रेणी खोजें..."
            className="w-full min-h-[44px] pl-10 pr-4 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#171A21] text-sm"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-white/90 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-800 rounded-xl w-fit shrink-0">
          <button
            type="button"
            onClick={() => setViewMode('reels')}
            className={`hs-btn min-h-[38px] px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
              viewMode === 'reels'
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            Reels ग्रिड
          </button>
          <button
            type="button"
            onClick={() => setViewMode('feed')}
            className={`hs-btn min-h-[38px] px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
              viewMode === 'feed'
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            फ़ीड व्यू
          </button>
        </div>
      </div>

      {/* Category Filter */}
      {categories.length > 1 && (
        <div className="flex items-center gap-1 p-1 bg-slate-100/90 dark:bg-slate-800/80 rounded-xl overflow-x-auto no-scrollbar">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`hs-btn min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 ${
                categoryFilter === cat
                  ? 'bg-white dark:bg-[#171A21] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      )}

      {videoPosts.length === 0 ? (
        <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-3 shadow-sm">
          <Film className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
          <p className="text-sm text-slate-600 dark:text-slate-400">
            अभी इस श्रेणी में कोई वीडियो उपलब्ध नहीं है। पहला वीडियो अपलोड करें!
          </p>
          <button
            type="button"
            onClick={onOpenVideoComposer}
            className="hs-btn min-h-[44px] px-5 py-2.5 rounded-xl bg-[#D95D24] text-white text-sm font-semibold shadow-md"
          >
            वीडियो जोड़ें
          </button>
        </div>
      ) : viewMode === 'reels' ? (
        <div
          data-testid="reels-grid"
          className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4"
        >
          {videoPosts.map((post, idx) => (
            <div
              key={post.id}
              data-testid="reel-grid-card"
              className="group relative aspect-[9/14] rounded-2xl overflow-hidden bg-slate-950 border border-slate-200/50 dark:border-slate-800 shadow-sm"
            >
              <button
                type="button"
                onClick={() => setActiveReelIndex(idx)}
                aria-label={`${post.caption || post.authorName} — Reels में देखें`}
                className="w-full h-full block relative text-left"
              >
                <LazyReelThumb post={post} viewerOpen={activeReelIndex !== null} />
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-black/35 flex flex-col justify-between p-3">
                  <div className="flex items-start justify-between pr-9">
                    <span className="text-[11px] font-semibold text-white/90 flex items-center gap-1 drop-shadow">
                      <Play className="w-3.5 h-3.5 fill-current" />
                      Reel
                    </span>
                  </div>
                  <div className="space-y-1 text-white">
                    <p className="text-xs font-semibold line-clamp-2 leading-snug drop-shadow">
                      {post.caption || post.authorName}
                    </p>
                    <div className="flex items-center justify-between text-[11px] text-white/80">
                      <span className="truncate max-w-[70%]">
                        {formatHindiDateTime(post.createdAtMs)}
                      </span>
                      <span className="flex items-center gap-1 tabular-nums shrink-0">
                        <Heart className="w-3 h-3" />
                        {post.likesCount}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <span className="w-12 h-12 rounded-full bg-white/25 backdrop-blur-sm border border-white/40 flex items-center justify-center text-white group-hover:scale-110 transition-transform shadow-lg">
                    <Play className="w-5 h-5 fill-current ml-0.5" />
                  </span>
                </div>
              </button>

              {/* Corner Three-Dot (⋮) Menu */}
              <div className="absolute top-2 right-2 z-10">
                <MediaActionsMenu
                  post={post}
                  currentProfile={currentProfile}
                  isAdmin={isAdmin}
                  isSaved={savedIds.has(post.id)}
                  onToggleSave={() => {
                    onToggleSave(post.id);
                    notify(savedIds.has(post.id) ? 'सेव से हटाया गया।' : 'वीडियो सेव हो गया!');
                  }}
                  onPostUpdated={onPostUpdated}
                  onPostDeleted={onPostDeleted}
                  onRequireAuth={onRequireAuth}
                  canDownload={canDownload}
                  isVideo={true}
                  videoQuality={mediaPrefs.videoQuality}
                  onChangeVideoQuality={(q) => onUpdateMediaPref('videoQuality', q)}
                  captionsEnabled={mediaPrefs.captionsEnabled}
                  onToggleCaptions={() =>
                    onUpdateMediaPref('captionsEnabled', !mediaPrefs.captionsEnabled)
                  }
                  variant="darkOverlay"
                  onFeedback={notify}
                />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-5">
          {videoPosts.map((post, idx) => (
            <PostCard
              key={post.id}
              post={post}
              currentProfile={currentProfile}
              isAdmin={isAdmin}
              isSaved={savedIds.has(post.id)}
              mediaPrefs={mediaPrefs}
              canDownload={canDownload}
              onToggleSave={onToggleSave}
              onUpdateMediaPref={onUpdateMediaPref}
              onOpenUserProfile={onOpenUserProfile}
              onPostDeleted={onPostDeleted}
              onPostUpdated={onPostUpdated}
              onHashtagClick={onHashtagClick}
              onRequireAuth={onRequireAuth}
              onOpenQr={onOpenQr}
              onOpenReelViewer={() => setActiveReelIndex(idx)}
            />
          ))}
        </div>
      )}

      {/* Full-Screen Reels Vertical Swipe Viewer */}
      {activeReelIndex !== null && videoPosts.length > 0 && (
        <ReelsViewerModal
          videos={videoPosts}
          initialIndex={activeReelIndex}
          currentProfile={currentProfile}
          isAdmin={isAdmin}
          savedIds={savedIds}
          prefs={mediaPrefs}
          canDownload={canDownload}
          onToggleSave={onToggleSave}
          onUpdatePref={onUpdateMediaPref}
          onPostUpdated={onPostUpdated}
          onPostDeleted={onPostDeleted}
          onOpenUserProfile={onOpenUserProfile}
          onRequireAuth={onRequireAuth}
          onClose={() => setActiveReelIndex(null)}
        />
      )}
    </div>
  );
};
