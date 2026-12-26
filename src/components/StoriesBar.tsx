import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch, formatRelativeTime } from '../services/api';
import { backgroundUploadManager } from '../services/backgroundUploadManager';
import { preloadCloudMediaHint } from '../utils/cloudMediaCache';
import {
  type OptimisticStoryItem,
  mergeOptimisticAndServerStories,
} from '../utils/storyEngine';
import type { StoryItem, StoryReaction, StoryView, UserPublic } from '../types';
import { ResolvedImg, ResolvedVideo } from './ResolvedMedia';
import {
  AlertCircle,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Eye,
  MoreVertical,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';

interface StoriesBarProps {
  stories: StoryItem[];
  currentProfile: UserPublic | null;
  isAdmin: boolean;
  onAddStory: () => void;
  onStoriesUpdated: () => void;
  onRequireAuth?: () => void;
}

interface StoryGroup {
  authorId: string;
  authorName: string;
  authorAvatar: string;
  items: OptimisticStoryItem[];
  uploadingPct: number | null;
  hasFailed: boolean;
  failedJobId?: string;
}

const REACTION_EMOJIS = ['❤️', '👏', '🔥', '🌾', '😍'];
const PHOTO_STORY_DURATION_MS = 6500;
const RING_CIRCUMFERENCE = 2 * Math.PI * 30;

export const StoriesBar: React.FC<StoriesBarProps> = ({
  stories,
  currentProfile,
  isAdmin,
  onAddStory,
  onStoriesUpdated,
  onRequireAuth,
}) => {
  const [optimisticStories, setOptimisticStories] = useState<OptimisticStoryItem[]>([]);
  const [nowTick, setNowTick] = useState(() => Date.now());

  useEffect(() => {
    return backgroundUploadManager.subscribeOptimisticStories(setOptimisticStories);
  }, []);

  // Re-check 24h expiry once per minute so expired stories disappear automatically
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const visibleStories = useMemo(
    () => mergeOptimisticAndServerStories(stories, optimisticStories, nowTick),
    [stories, optimisticStories, nowTick]
  );

  // Group stories by authorId so each user has one ring (Instagram-style)
  const storyGroups = useMemo<StoryGroup[]>(() => {
    const map = new Map<string, StoryGroup>();
    for (const st of visibleStories) {
      const key = st.authorId || st.authorName || st.id;
      const existing = map.get(key);
      if (existing) {
        existing.items.push(st);
      } else {
        map.set(key, {
          authorId: st.authorId,
          authorName: st.authorName,
          authorAvatar: st.authorAvatar,
          items: [st],
          uploadingPct: null,
          hasFailed: false,
        });
      }
    }
    return Array.from(map.values()).map((g) => {
      const sorted = [...g.items].sort((a, b) => (a.createdAtMs || 0) - (b.createdAtMs || 0));
      const uploading = sorted.find(
        (item) => item.uploadStatus === 'uploading' || item.uploadStatus === 'publishing'
      );
      const failed = sorted.find((item) => item.uploadStatus === 'failed');
      return {
        ...g,
        items: sorted,
        uploadingPct: uploading ? Math.max(4, Math.min(99, uploading.uploadPct ?? 5)) : null,
        hasFailed: Boolean(failed),
        failedJobId: failed?.uploadJobId,
      };
    });
  }, [visibleStories]);

  const [activeGroupIdx, setActiveGroupIdx] = useState<number | null>(null);
  const [activeItemIdx, setActiveItemIdx] = useState<number>(0);
  const [progressPct, setProgressPct] = useState<number>(0);
  const [views, setViews] = useState<StoryView[]>([]);
  const [reactions, setReactions] = useState<StoryReaction[]>([]);
  const [showViewersDrawer, setShowViewersDrawer] = useState(false);
  const [showStoryMenu, setShowStoryMenu] = useState(false);
  const [confirmDeleteStory, setConfirmDeleteStory] = useState<OptimisticStoryItem | null>(null);
  const [deletingStory, setDeletingStory] = useState(false);
  const [reactionSent, setReactionSent] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const touchStartXRef = useRef<number | null>(null);

  const activeGroup = activeGroupIdx !== null ? storyGroups[activeGroupIdx] || null : null;
  const activeStory = activeGroup ? activeGroup.items[activeItemIdx] || null : null;
  const isPaused = showViewersDrawer || showStoryMenu || Boolean(confirmDeleteStory);

  // Upcoming 1-2 stories for instant zero-black-screen preloading
  const upcomingStories = useMemo<OptimisticStoryItem[]>(() => {
    if (activeGroupIdx === null || !activeGroup) return [];
    const list: OptimisticStoryItem[] = [];
    if (activeItemIdx + 1 < activeGroup.items.length) {
      list.push(activeGroup.items[activeItemIdx + 1]);
    }
    if (activeItemIdx + 2 < activeGroup.items.length) {
      list.push(activeGroup.items[activeItemIdx + 2]);
    } else if (activeGroupIdx + 1 < storyGroups.length) {
      const nextGroup = storyGroups[activeGroupIdx + 1];
      if (nextGroup.items[0]) list.push(nextGroup.items[0]);
    }
    return list;
  }, [activeGroupIdx, activeGroup, activeItemIdx, storyGroups]);

  // Warm up browser image/cloud cache for upcoming stories
  useEffect(() => {
    for (const next of upcomingStories) {
      if (!next.mediaUrl || next.mediaUrl.startsWith('blob:')) continue;
      if (next.mediaUrl.startsWith('hs-cloud://') || next.mediaUrl.startsWith('hs-local://')) {
        preloadCloudMediaHint(next.mediaUrl);
      } else if (next.mediaType === 'photo') {
        const pre = new Image();
        pre.decoding = 'async';
        pre.src = next.mediaUrl;
      }
    }
  }, [upcomingStories]);

  const closeViewer = useCallback(() => {
    setActiveGroupIdx(null);
    setActiveItemIdx(0);
    setProgressPct(0);
    setShowViewersDrawer(false);
    setShowStoryMenu(false);
  }, []);

  const goNext = useCallback(() => {
    if (activeGroupIdx === null || !activeGroup) return;
    if (activeItemIdx + 1 < activeGroup.items.length) {
      setActiveItemIdx(activeItemIdx + 1);
      setProgressPct(0);
    } else if (activeGroupIdx + 1 < storyGroups.length) {
      setActiveGroupIdx(activeGroupIdx + 1);
      setActiveItemIdx(0);
      setProgressPct(0);
    } else {
      closeViewer();
    }
  }, [activeGroupIdx, activeGroup, activeItemIdx, storyGroups.length, closeViewer]);

  const goPrev = useCallback(() => {
    if (activeGroupIdx === null || !activeGroup) return;
    if (activeItemIdx > 0) {
      setActiveItemIdx(activeItemIdx - 1);
      setProgressPct(0);
    } else if (activeGroupIdx > 0) {
      const prevGroup = storyGroups[activeGroupIdx - 1];
      setActiveGroupIdx(activeGroupIdx - 1);
      setActiveItemIdx(Math.max(0, prevGroup.items.length - 1));
      setProgressPct(0);
    }
  }, [activeGroupIdx, activeGroup, activeItemIdx, storyGroups]);

  // Load views & reactions when active story changes (skip for optimistic local previews)
  useEffect(() => {
    if (!activeStory) return;
    setReactionSent('');
    setShowViewersDrawer(false);
    setShowStoryMenu(false);
    setProgressPct(0);

    if (!currentProfile?.uid || activeStory.isOptimistic) {
      setViews([]);
      setReactions([]);
      return;
    }

    apiFetch<{ views: StoryView[]; reactions: StoryReaction[] }>(
      `/api/stories/${activeStory.id}/view`,
      { method: 'POST' }
    )
      .then((res) => {
        setViews(res.views || []);
        setReactions(res.reactions || []);
      })
      .catch(() => {
        setViews([]);
        setReactions([]);
      });
  }, [activeStory?.id, activeStory?.isOptimistic, currentProfile?.uid]);

  // Smooth animated progress bar for photo stories + pause support
  useEffect(() => {
    if (activeGroupIdx === null || !activeStory || isPaused) return;
    if (activeStory.mediaType === 'video') return;
    if (activeStory.uploadStatus === 'failed') return;

    let elapsed = (progressPct / 100) * PHOTO_STORY_DURATION_MS;
    if (elapsed >= PHOTO_STORY_DURATION_MS) elapsed = 0;
    const startedAt = performance.now() - elapsed;
    const timer = window.setInterval(() => {
      const nextElapsed = performance.now() - startedAt;
      const pct = Math.min(100, (nextElapsed / PHOTO_STORY_DURATION_MS) * 100);
      setProgressPct(pct);
      if (pct >= 100) {
        window.clearInterval(timer);
        goNext();
      }
    }, 60);

    return () => window.clearInterval(timer);
  }, [activeGroupIdx, activeStory?.id, activeStory?.uploadStatus, isPaused, goNext]);

  // Pause/resume video story when overlays open or close
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !activeStory || activeStory.mediaType !== 'video') return;
    if (isPaused) {
      vid.pause();
    } else {
      vid.play().catch(() => {});
    }
  }, [isPaused, activeStory?.id]);

  // Keyboard navigation in story viewer
  useEffect(() => {
    if (activeGroupIdx === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeViewer();
      if (e.key === 'ArrowRight') goNext();
      if (e.key === 'ArrowLeft') goPrev();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeGroupIdx, closeViewer, goNext, goPrev]);

  const handleReact = async (emoji: string) => {
    if (!activeStory || activeStory.isOptimistic) return;
    if (!currentProfile) {
      onRequireAuth?.();
      return;
    }
    try {
      await apiFetch(`/api/stories/${activeStory.id}/react`, {
        method: 'POST',
        body: JSON.stringify({ emoji }),
      });
      setReactionSent(emoji);
    } catch {
      // Ignore
    }
  };

  const handleDeleteStory = async (story: OptimisticStoryItem) => {
    if (story.isOptimistic && story.uploadJobId) {
      backgroundUploadManager.dismissStoryUpload(story.uploadJobId);
      closeViewer();
      return;
    }
    if (!currentProfile || (!isAdmin && story.authorId !== currentProfile.uid)) return;
    try {
      await apiFetch(`/api/stories/${story.id}`, { method: 'DELETE' });
      closeViewer();
      onStoriesUpdated();
    } catch {
      // Ignore
    }
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const startX = touchStartXRef.current;
    touchStartXRef.current = null;
    if (startX === null) return;
    const endX = e.changedTouches[0]?.clientX ?? startX;
    const delta = endX - startX;
    if (Math.abs(delta) > 48) {
      if (delta < 0) goNext();
      else goPrev();
    }
  };

  const hasPrev =
    activeGroupIdx !== null && (activeItemIdx > 0 || activeGroupIdx > 0);
  const hasNext =
    activeGroupIdx !== null &&
    activeGroup !== null &&
    (activeItemIdx + 1 < activeGroup.items.length || activeGroupIdx + 1 < storyGroups.length);

  return (
    <>
      <div className="bg-white/95 dark:bg-[#171A21]/95 backdrop-blur-md border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm">
        <div className="flex items-center gap-4 overflow-x-auto no-scrollbar pb-1">
          <button
            type="button"
            onClick={onAddStory}
            data-testid="add-story-btn"
            className="flex flex-col items-center gap-1.5 shrink-0 group min-w-[72px]"
          >
            <div className="w-16 h-16 rounded-full p-0.5 border-2 border-dashed border-[#D95D24] flex items-center justify-center bg-amber-50/70 dark:bg-amber-950/30 group-hover:scale-105 transition-transform">
              <Plus className="w-6 h-6 text-[#D95D24]" />
            </div>
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300 truncate max-w-[74px]">
              स्टोरी जोड़ें
            </span>
          </button>

          {storyGroups.map((group, gIdx) => {
            const latestStory = group.items[group.items.length - 1];
            const thumbSrc =
              latestStory.mediaType === 'photo' && latestStory.mediaUrl
                ? latestStory.mediaUrl
                : group.authorAvatar;
            const isVideoOnly = latestStory.mediaType === 'video' && !group.authorAvatar;
            const strokeOffset =
              group.uploadingPct !== null
                ? RING_CIRCUMFERENCE * (1 - group.uploadingPct / 100)
                : 0;

            return (
              <div
                key={group.authorId || group.authorName}
                className="flex flex-col items-center gap-1.5 shrink-0 min-w-[72px]"
              >
                <button
                  type="button"
                  onClick={() => {
                    setActiveGroupIdx(gIdx);
                    setActiveItemIdx(0);
                    setProgressPct(0);
                  }}
                  className="relative w-16 h-16 rounded-full group focus:outline-none"
                >
                  {/* Live Animated Progress Ring during optimistic background upload */}
                  {group.uploadingPct !== null ? (
                    <svg className="absolute inset-0 w-16 h-16 -rotate-90" viewBox="0 0 64 64">
                      <circle
                        cx="32"
                        cy="32"
                        r="30"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="3.5"
                        className="text-slate-200 dark:text-slate-700"
                      />
                      <circle
                        cx="32"
                        cy="32"
                        r="30"
                        fill="none"
                        stroke="#D95D24"
                        strokeWidth="3.5"
                        strokeLinecap="round"
                        strokeDasharray={RING_CIRCUMFERENCE}
                        strokeDashoffset={strokeOffset}
                        className="transition-[stroke-dashoffset] duration-200"
                      />
                    </svg>
                  ) : (
                    <div
                      className={`w-16 h-16 rounded-full p-[2.5px] group-hover:scale-105 transition-transform ${
                        group.hasFailed
                          ? 'bg-red-500'
                          : 'bg-gradient-to-tr from-[#D95D24] via-[#E87A2B] to-[#146C53]'
                      }`}
                    />
                  )}

                  <div className="absolute inset-[3px] rounded-full overflow-hidden bg-slate-200 dark:bg-slate-800 border-2 border-white dark:border-[#171A21] flex items-center justify-center">
                    {thumbSrc ? (
                      thumbSrc.startsWith('blob:') ? (
                        <img
                          src={thumbSrc}
                          alt={group.authorName}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <ResolvedImg
                          src={thumbSrc}
                          alt={group.authorName}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      )
                    ) : isVideoOnly ? (
                      <Play className="w-5 h-5 text-[#D95D24]" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-sm font-bold text-[#D95D24]">
                        {group.authorName.slice(0, 1)}
                      </div>
                    )}
                  </div>

                  {group.hasFailed ? (
                    <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-red-600 border-2 border-white dark:border-[#171A21] text-white flex items-center justify-center">
                      <AlertCircle className="w-3 h-3" />
                    </span>
                  ) : group.uploadingPct !== null ? (
                    <span className="absolute -bottom-1 inset-x-0 flex justify-center">
                      <span className="px-1.5 py-0.2 rounded-full bg-[#D95D24] text-white text-[9px] font-bold tabular-nums shadow">
                        {group.uploadingPct}%
                      </span>
                    </span>
                  ) : group.items.length > 1 ? (
                    <span className="absolute -bottom-0.5 -right-0.5 min-w-[20px] h-5 px-1 rounded-full bg-[#146C53] border-2 border-white dark:border-[#171A21] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                      {group.items.length}
                    </span>
                  ) : null}
                </button>

                {group.hasFailed && group.failedJobId ? (
                  <button
                    type="button"
                    onClick={() => backgroundUploadManager.retryStoryUpload(group.failedJobId!)}
                    className="text-[10px] font-bold text-red-600 hover:underline flex items-center gap-0.5"
                  >
                    <RefreshCw className="w-2.5 h-2.5" />
                    Retry
                  </button>
                ) : (
                  <span className="text-xs text-slate-700 dark:text-slate-300 truncate max-w-[74px]">
                    {group.uploadingPct !== null ? 'अपलोड...' : group.authorName}
                  </span>
                )}
              </div>
            );
          })}

          {storyGroups.length === 0 && (
            <div className="text-xs text-slate-500 dark:text-slate-400 pl-2">
              अभी कोई सक्रिय 24 घंटे की स्टोरी नहीं है। पहली स्टोरी जोड़ें!
            </div>
          )}
        </div>
      </div>

      {activeStory && activeGroup && activeGroupIdx !== null && (
        <div
          className="fixed inset-0 z-50 bg-black/95 flex items-center justify-center p-0 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={`${activeStory.authorName} की स्टोरी`}
        >
          {/* Hidden preload elements for next video story */}
          <div className="sr-only" aria-hidden="true">
            {upcomingStories.map((next) =>
              next.mediaType === 'video' && next.mediaUrl && !next.mediaUrl.startsWith('hs-cloud://') ? (
                <video key={`pre_${next.id}`} src={next.mediaUrl} preload="metadata" muted />
              ) : null
            )}
          </div>

          <div
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
            className="relative max-w-md w-full h-full sm:h-[88vh] bg-slate-950 sm:rounded-3xl overflow-hidden flex flex-col border border-slate-800 shadow-2xl"
          >
            {/* Live Smooth Progress Bars for this user's story group */}
            <div className="p-3 pb-0 flex gap-1 z-20">
              {activeGroup.items.map((s, i) => {
                const width =
                  i < activeItemIdx ? 100 : i === activeItemIdx ? progressPct : 0;
                return (
                  <div
                    key={s.id}
                    className="h-1 flex-1 rounded-full bg-white/25 overflow-hidden"
                  >
                    <div
                      className="h-full bg-white transition-[width] duration-75 ease-linear"
                      style={{ width: `${width}%` }}
                    />
                  </div>
                );
              })}
            </div>

            <div className="px-3 sm:px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 flex items-center justify-between text-white z-20 bg-gradient-to-b from-black/80 to-transparent">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={closeViewer}
                  aria-label="वापस जाएं"
                  data-testid="story-back-btn"
                  className="hs-btn min-h-[38px] px-2.5 rounded-full bg-black/65 hover:bg-black/85 border border-white/30 text-white text-xs font-bold flex items-center gap-1 shrink-0"
                >
                  <ArrowLeft className="w-4 h-4 shrink-0" />
                  <span className="hidden sm:inline">वापस</span>
                </button>
                <div className="w-9 h-9 rounded-full overflow-hidden bg-slate-800 shrink-0 flex items-center justify-center text-sm font-bold">
                  {activeStory.authorAvatar ? (
                    <ResolvedImg
                      src={activeStory.authorAvatar}
                      alt={activeStory.authorName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    activeStory.authorName.slice(0, 1)
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold truncate">{activeStory.authorName}</p>
                  <p className="text-[11px] text-white/75">
                    {activeStory.uploadStatus === 'uploading' || activeStory.uploadStatus === 'publishing'
                      ? `बैकग्राउंड में अपलोड हो रहा है (${activeStory.uploadPct ?? 0}%)`
                      : activeStory.uploadStatus === 'failed'
                        ? 'अपलोड असफल — नीचे Retry दबाएं'
                        : formatRelativeTime(activeStory.createdAtMs)}
                    {activeGroup.items.length > 1 && ` · ${activeItemIdx + 1}/${activeGroup.items.length}`}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                {currentProfile &&
                  !activeStory.isOptimistic &&
                  (activeStory.authorId === currentProfile.uid || isAdmin) && (
                    <button
                      type="button"
                      onClick={() => setShowViewersDrawer((v) => !v)}
                      aria-label="व्यूअर देखें"
                      className="min-h-[40px] px-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-medium flex items-center gap-1"
                    >
                      <Eye className="w-4 h-4" />
                      <span className="tabular-nums">{views.length}</span>
                    </button>
                  )}
                {currentProfile && (isAdmin || activeStory.authorId === currentProfile.uid) && (
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setShowStoryMenu((v) => !v)}
                      aria-label="अधिक विकल्प"
                      className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-white/15 hover:bg-white/25"
                    >
                      <MoreVertical className="w-4 h-4" />
                    </button>
                    {showStoryMenu && (
                      <div
                        role="menu"
                        className="absolute right-0 top-full mt-1.5 w-44 z-50 bg-white dark:bg-[#171A21] text-slate-800 dark:text-slate-100 rounded-2xl shadow-2xl py-1.5 overflow-hidden border border-slate-200 dark:border-slate-700"
                      >
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setShowStoryMenu(false);
                            setConfirmDeleteStory(activeStory);
                          }}
                          className="w-full min-h-[40px] px-3.5 py-2 text-left text-xs font-semibold flex items-center gap-2 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-600"
                        >
                          <Trash2 className="w-4 h-4 text-slate-500" />
                          <span>डिलीट करें</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
                <button
                  type="button"
                  onClick={closeViewer}
                  aria-label="बंद करें"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-white/15 hover:bg-white/25"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 relative flex items-center justify-center overflow-hidden bg-black">
              {activeStory.mediaType === 'video' ? (
                activeStory.mediaUrl.startsWith('blob:') ? (
                  <video
                    ref={videoRef}
                    src={activeStory.mediaUrl}
                    autoPlay
                    playsInline
                    controls
                    onTimeUpdate={(e) => {
                      const el = e.currentTarget;
                      if (el.duration > 0) {
                        setProgressPct(Math.min(100, (el.currentTime / el.duration) * 100));
                      }
                    }}
                    onEnded={goNext}
                    className="max-h-full max-w-full object-contain relative z-10"
                  />
                ) : (
                  <ResolvedVideo
                    ref={videoRef}
                    src={activeStory.mediaUrl}
                    autoPlay
                    playsInline
                    controls
                    preload="auto"
                    onTimeUpdate={(e) => {
                      const el = e.currentTarget;
                      if (el.duration > 0) {
                        setProgressPct(Math.min(100, (el.currentTime / el.duration) * 100));
                      }
                    }}
                    onEnded={goNext}
                    className="max-h-full max-w-full object-contain relative z-10"
                  />
                )
              ) : activeStory.mediaUrl.startsWith('blob:') ? (
                <img
                  src={activeStory.mediaUrl}
                  alt={activeStory.caption || activeStory.authorName}
                  className="max-h-full max-w-full object-contain select-none"
                />
              ) : (
                <ResolvedImg
                  src={activeStory.mediaUrl}
                  alt={activeStory.caption || activeStory.authorName}
                  loading="eager"
                  referrerPolicy="no-referrer"
                  className="max-h-full max-w-full object-contain select-none"
                />
              )}

              {/* Retry banner inside viewer if optimistic upload failed */}
              {activeStory.uploadStatus === 'failed' && activeStory.uploadJobId && (
                <div className="absolute inset-x-4 bottom-4 z-30 p-3 rounded-2xl bg-red-950/90 border border-red-600/60 text-white text-xs space-y-2 shadow-xl">
                  <p className="font-semibold">
                    {activeStory.uploadError || 'स्टोरी अपलोड असफल रहा। आपका प्रीव्यू सुरक्षित है।'}
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => backgroundUploadManager.retryStoryUpload(activeStory.uploadJobId!)}
                      className="flex-1 min-h-[36px] rounded-xl bg-[#D95D24] text-white font-bold flex items-center justify-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Retry (पुनः प्रयास)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        backgroundUploadManager.dismissStoryUpload(activeStory.uploadJobId!);
                        closeViewer();
                      }}
                      className="px-3 min-h-[36px] rounded-xl bg-white/15 font-semibold"
                    >
                      हटाएं
                    </button>
                  </div>
                </div>
              )}

              {/* Instagram-style invisible tap zones for quick photo navigation */}
              {activeStory.mediaType !== 'video' && activeStory.uploadStatus !== 'failed' && (
                <>
                  <button
                    type="button"
                    aria-label="पिछली स्टोरी"
                    onClick={goPrev}
                    className="absolute inset-y-0 left-0 w-1/3 z-10 bg-transparent cursor-pointer"
                  />
                  <button
                    type="button"
                    aria-label="अगली स्टोरी"
                    onClick={goNext}
                    className="absolute inset-y-0 right-0 w-2/3 z-10 bg-transparent cursor-pointer"
                  />
                </>
              )}

              {hasPrev && (
                <button
                  type="button"
                  onClick={goPrev}
                  aria-label="पिछली स्टोरी"
                  className="hidden sm:flex absolute left-2 top-1/2 -translate-y-1/2 z-20 min-h-[44px] min-w-[44px] rounded-full bg-black/45 text-white items-center justify-center hover:bg-black/70"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
              )}
              {hasNext && (
                <button
                  type="button"
                  onClick={goNext}
                  aria-label="अगली स्टोरी"
                  className="hidden sm:flex absolute right-2 top-1/2 -translate-y-1/2 z-20 min-h-[44px] min-w-[44px] rounded-full bg-black/45 text-white items-center justify-center hover:bg-black/70"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              )}
            </div>

            <div className="p-4 bg-gradient-to-t from-black/90 via-black/60 to-transparent text-white space-y-3 z-20">
              {activeStory.caption && (
                <p className="text-sm text-center text-white/95">{activeStory.caption}</p>
              )}
              {!activeStory.isOptimistic && (
                <div className="flex items-center justify-center gap-2">
                  {REACTION_EMOJIS.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => handleReact(em)}
                      className={`min-h-[44px] min-w-[44px] rounded-full text-xl flex items-center justify-center transition-transform hover:scale-110 ${
                        reactionSent === em ? 'bg-white/30 scale-110' : 'bg-white/10 hover:bg-white/20'
                      }`}
                    >
                      {em}
                    </button>
                  ))}
                </div>
              )}
              {reactionSent && (
                <p className="text-center text-xs text-emerald-300">
                  आपका रिएक्शन {reactionSent} भेजा गया!
                </p>
              )}
            </div>

            {showViewersDrawer && (
              <div className="absolute inset-x-0 bottom-0 max-h-[55%] bg-[#171A21] text-slate-100 rounded-t-3xl p-5 overflow-y-auto z-30 border-t border-slate-700 space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-semibold">
                    स्टोरी व्यूअर ({views.length}) · रिएक्शन ({reactions.length})
                  </h4>
                  <button
                    type="button"
                    onClick={() => setShowViewersDrawer(false)}
                    className="text-xs text-slate-400 hover:text-white"
                  >
                    बंद करें
                  </button>
                </div>

                {reactions.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-medium text-slate-400">रिएक्शन</p>
                    {reactions.map((r) => (
                      <div key={r.uid} className="flex items-center justify-between text-sm">
                        <span>{r.reactorName}</span>
                        <span className="text-lg">{r.emoji}</span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-2">
                  <p className="text-xs font-medium text-slate-400">देखने वाले</p>
                  {views.length === 0 ? (
                    <p className="text-xs text-slate-500">अभी तक किसी ने नहीं देखा।</p>
                  ) : (
                    views.map((v) => (
                      <div key={v.uid} className="flex items-center justify-between text-sm">
                        <span>{v.viewerName}</span>
                        <span className="text-xs text-slate-400">{formatRelativeTime(v.viewedAtMs)}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {confirmDeleteStory && (
        <ConfirmDeleteModal
          title="क्या आप वाकई इस स्टोरी को डिलीट करना चाहते हैं?"
          itemLabel="यह स्टोरी"
          isPermanent={true}
          requireDoubleConfirm={false}
          busy={deletingStory}
          onCancel={() => {
            if (!deletingStory) setConfirmDeleteStory(null);
          }}
          onConfirm={async () => {
            setDeletingStory(true);
            try {
              await handleDeleteStory(confirmDeleteStory);
              setConfirmDeleteStory(null);
            } finally {
              setDeletingStory(false);
            }
          }}
        />
      )}
    </>
  );
};
