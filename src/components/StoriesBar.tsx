import React, { useEffect, useState } from 'react';
import { apiFetch, formatRelativeTime } from '../services/api';
import type { StoryItem, StoryReaction, StoryView, UserPublic } from '../types';
import { ResolvedImg, ResolvedVideo } from './ResolvedMedia';
import { Plus, X, Eye, Trash2, ChevronLeft, ChevronRight, MoreVertical, ArrowLeft } from 'lucide-react';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';

interface StoriesBarProps {
  stories: StoryItem[];
  currentProfile: UserPublic | null;
  isAdmin: boolean;
  onAddStory: () => void;
  onStoriesUpdated: () => void;
  onRequireAuth?: () => void;
}

const REACTION_EMOJIS = ['❤️', '👏', '🔥', '🌾', '😍'];

export const StoriesBar: React.FC<StoriesBarProps> = ({
  stories,
  currentProfile,
  isAdmin,
  onAddStory,
  onStoriesUpdated,
  onRequireAuth,
}) => {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [views, setViews] = useState<StoryView[]>([]);
  const [reactions, setReactions] = useState<StoryReaction[]>([]);
  const [showViewersDrawer, setShowViewersDrawer] = useState(false);
  const [showStoryMenu, setShowStoryMenu] = useState(false);
  const [confirmDeleteStory, setConfirmDeleteStory] = useState<StoryItem | null>(null);
  const [deletingStory, setDeletingStory] = useState(false);
  const [reactionSent, setReactionSent] = useState('');

  const activeStory = activeIndex !== null ? stories[activeIndex] || null : null;

  useEffect(() => {
    if (!activeStory) return;
    setReactionSent('');
    setShowViewersDrawer(false);
    setShowStoryMenu(false);

    if (!currentProfile?.uid) {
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
  }, [activeStory?.id, currentProfile?.uid]);

  const handleReact = async (emoji: string) => {
    if (!activeStory) return;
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

  const handleDeleteStory = async (story: StoryItem) => {
    if (!currentProfile || (!isAdmin && story.authorId !== currentProfile.uid)) return;
    try {
      await apiFetch(`/api/stories/${story.id}`, { method: 'DELETE' });
      setActiveIndex(null);
      onStoriesUpdated();
    } catch {
      // Ignore
    }
  };

  useEffect(() => {
    if (activeIndex === null || !activeStory || showViewersDrawer) return;
    if (activeStory.mediaType === 'video') return;
    const timer = setTimeout(() => {
      if (activeIndex + 1 < stories.length) {
        setActiveIndex(activeIndex + 1);
      } else {
        setActiveIndex(null);
      }
    }, 6500);
    return () => clearTimeout(timer);
  }, [activeIndex, activeStory?.id, showViewersDrawer, stories.length]);

  return (
    <>
      <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
        <div className="flex items-center gap-4 overflow-x-auto no-scrollbar pb-1">
          <button
            type="button"
            onClick={onAddStory}
            className="flex flex-col items-center gap-1.5 shrink-0 group min-w-[72px]"
          >
            <div className="w-16 h-16 rounded-full p-0.5 border-2 border-dashed border-[#D95D24] flex items-center justify-center bg-amber-50/70 dark:bg-amber-950/30 group-hover:scale-105 transition-transform">
              <Plus className="w-6 h-6 text-[#D95D24]" />
            </div>
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300 truncate max-w-[74px]">
              स्टोरी जोड़ें
            </span>
          </button>

          {stories.map((story, idx) => (
            <button
              key={story.id}
              type="button"
              onClick={() => setActiveIndex(idx)}
              className="flex flex-col items-center gap-1.5 shrink-0 group min-w-[72px]"
            >
              <div className="w-16 h-16 rounded-full p-[2.5px] bg-gradient-to-tr from-[#D95D24] via-[#E87A2B] to-[#146C53] group-hover:scale-105 transition-transform">
                <div className="w-full h-full rounded-full overflow-hidden bg-slate-200 dark:bg-slate-800 border-2 border-white dark:border-[#171A21]">
                  {story.authorAvatar ? (
                    <ResolvedImg
                      src={story.authorAvatar}
                      alt={story.authorName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-sm font-bold text-[#D95D24]">
                      {story.authorName.slice(0, 1)}
                    </div>
                  )}
                </div>
              </div>
              <span className="text-xs text-slate-700 dark:text-slate-300 truncate max-w-[74px]">
                {story.authorName}
              </span>
            </button>
          ))}

          {stories.length === 0 && (
            <div className="text-xs text-slate-500 dark:text-slate-400 pl-2">
              अभी कोई सक्रिय 24 घंटे की स्टोरी नहीं है। पहली स्टोरी जोड़ें!
            </div>
          )}
        </div>
      </div>

      {activeStory && activeIndex !== null && (
        <div className="fixed inset-0 z-50 bg-black/95 flex items-center justify-center p-2 sm:p-6">
          <div className="relative max-w-md w-full h-[86vh] bg-slate-950 rounded-3xl overflow-hidden flex flex-col border border-slate-800">
            <div className="p-3 pb-0 flex gap-1 z-20">
              {stories.map((s, i) => (
                <div key={s.id} className="h-1 flex-1 rounded-full bg-white/25 overflow-hidden">
                  <div
                    className={`h-full bg-white transition-all duration-300 ${
                      i < activeIndex ? 'w-full' : i === activeIndex ? 'w-full opacity-90' : 'w-0'
                    }`}
                  />
                </div>
              ))}
            </div>

            <div className="px-3 sm:px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 flex items-center justify-between text-white z-20 bg-gradient-to-b from-black/80 to-transparent">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => setActiveIndex(null)}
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
                  <p className="text-[11px] text-white/75">{formatRelativeTime(activeStory.createdAtMs)}</p>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                {currentProfile && (activeStory.authorId === currentProfile.uid || isAdmin) && (
                  <button
                    type="button"
                    onClick={() => setShowViewersDrawer((v) => !v)}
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
                  onClick={() => setActiveIndex(null)}
                  aria-label="बंद करें"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-white/15 hover:bg-white/25"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 relative flex items-center justify-center overflow-hidden">
              {activeStory.mediaType === 'video' ? (
                <ResolvedVideo
                  src={activeStory.mediaUrl}
                  controls
                  autoPlay
                  className="max-h-full max-w-full object-contain"
                />
              ) : (
                <ResolvedImg
                  src={activeStory.mediaUrl}
                  alt={activeStory.caption || activeStory.authorName}
                  referrerPolicy="no-referrer"
                  className="max-h-full max-w-full object-contain"
                />
              )}

              {activeIndex > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveIndex(activeIndex - 1)}
                  aria-label="पिछली स्टोरी"
                  className="absolute left-2 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] rounded-full bg-black/45 text-white flex items-center justify-center hover:bg-black/70"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
              )}
              {activeIndex + 1 < stories.length && (
                <button
                  type="button"
                  onClick={() => setActiveIndex(activeIndex + 1)}
                  aria-label="अगली स्टोरी"
                  className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] rounded-full bg-black/45 text-white flex items-center justify-center hover:bg-black/70"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              )}
            </div>

            <div className="p-4 bg-gradient-to-t from-black/90 via-black/60 to-transparent text-white space-y-3 z-20">
              {activeStory.caption && (
                <p className="text-sm text-center text-white/95">{activeStory.caption}</p>
              )}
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
