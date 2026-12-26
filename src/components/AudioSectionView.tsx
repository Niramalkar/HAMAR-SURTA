import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../services/api';
import { FIELD_LIMITS, type PlaylistItem, type PostItem, type UserPublic } from '../types';
import { ResolvedImg } from './ResolvedMedia';
import { MediaActionsMenu } from './MediaActionsMenu';
import {
  Music,
  Play,
  Pause,
  Volume2,
  Plus,
  Search,
  ListMusic,
  SkipBack,
  SkipForward,
  AlertCircle,
  Bookmark,
} from 'lucide-react';

const SAVED_PLAYLIST = 'पसंदीदा गीत';
const DEFAULT_AUDIO_COVER = './src/assets/images/cg_folk_music_1797066206089.jpg';

interface AudioSectionViewProps {
  posts: PostItem[];
  playlists: PlaylistItem[];
  currentProfile: UserPublic | null;
  isAdmin?: boolean;
  savedIds?: ReadonlySet<string>;
  canDownload?: boolean;
  currentTrack: PostItem | null;
  isPlaying: boolean;
  volume: number;
  currentTime: number;
  duration: number;
  onSelectTrack: (track: PostItem) => void;
  onTogglePlay: () => void;
  onVolumeChange: (val: number) => void;
  onSeek: (time: number) => void;
  onOpenAudioComposer: () => void;
  onPlaylistCreated: () => void;
  onToggleSave?: (postId: string) => void;
  onPostUpdated?: (updated: PostItem) => void;
  onPostDeleted?: (postId: string, snapshot?: PostItem) => void;
  onRequireAuth?: () => void;
}

export const AudioSectionView: React.FC<AudioSectionViewProps> = ({
  posts,
  playlists,
  currentProfile,
  isAdmin = false,
  savedIds,
  canDownload = true,
  currentTrack,
  isPlaying,
  volume,
  currentTime,
  duration,
  onSelectTrack,
  onTogglePlay,
  onVolumeChange,
  onSeek,
  onOpenAudioComposer,
  onPlaylistCreated,
  onToggleSave,
  onPostUpdated,
  onPostDeleted,
  onRequireAuth,
}) => {
  const [selectedPlaylist, setSelectedPlaylist] = useState('सभी');
  const [searchTerm, setSearchTerm] = useState('');
  const [showNewPlaylist, setShowNewPlaylist] = useState(false);
  const [newPlTitle, setNewPlTitle] = useState('');
  const [newPlDesc, setNewPlDesc] = useState('');
  const [plError, setPlError] = useState('');
  const [savingPl, setSavingPl] = useState(false);
  const [shareToast, setShareToast] = useState('');

  const canUploadAudio = Boolean(
    isAdmin || (currentProfile?.isApproved && currentProfile?.permissions?.canUploadVideoAudio)
  );

  const audioPosts = useMemo(() => {
    return posts.filter((p) => {
      if (p.mediaType !== 'audio') return false;
      if (selectedPlaylist === SAVED_PLAYLIST) {
        if (!savedIds?.has(p.id)) return false;
      } else if (selectedPlaylist !== 'सभी' && p.playlist !== selectedPlaylist) {
        return false;
      }
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        return (
          p.caption.toLowerCase().includes(q) ||
          p.authorName.toLowerCase().includes(q) ||
          p.playlist.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [posts, selectedPlaylist, searchTerm, savedIds]);

  const savedAudioCount = useMemo(
    () => posts.filter((p) => p.mediaType === 'audio' && savedIds?.has(p.id)).length,
    [posts, savedIds]
  );

  const playlistNames = useMemo(() => {
    const set = new Set<string>(['सुआ अउ ददरिया', 'करमा अउ पंथी', 'लोकगीत', 'भक्ति']);
    playlists.forEach((pl) => set.add(pl.title));
    posts.filter((p) => p.mediaType === 'audio' && p.playlist).forEach((p) => set.add(p.playlist));
    return ['सभी', SAVED_PLAYLIST, ...Array.from(set)];
  }, [playlists, posts]);

  const handleCreatePlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    setPlError('');
    if (!currentProfile) {
      onRequireAuth?.();
      return;
    }
    const title = newPlTitle.trim();
    if (!title) return;
    setSavingPl(true);
    try {
      await apiFetch('/api/playlists', {
        method: 'POST',
        body: JSON.stringify({
          title: title.slice(0, FIELD_LIMITS.playlistTitleMax),
          description: newPlDesc.trim().slice(0, FIELD_LIMITS.playlistDescMax),
        }),
      });
      setNewPlTitle('');
      setNewPlDesc('');
      setShowNewPlaylist(false);
      onPlaylistCreated();
    } catch (err) {
      setPlError(err instanceof Error ? err.message : 'प्लेलिस्ट नहीं बन सकी।');
    } finally {
      setSavingPl(false);
    }
  };

  const handleStepTrack = useCallback(
    (dir: -1 | 1) => {
      if (audioPosts.length === 0) return;
      const idx = currentTrack ? audioPosts.findIndex((t) => t.id === currentTrack.id) : -1;
      const nextIdx =
        idx === -1 ? 0 : (idx + dir + audioPosts.length) % audioPosts.length;
      onSelectTrack(audioPosts[nextIdx]);
    },
    [audioPosts, currentTrack, onSelectTrack]
  );

  // Background playback & lock-screen controls via Media Session API
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !currentTrack) {
      return;
    }
    try {
      const ms = navigator.mediaSession;
      if (typeof MediaMetadata !== 'undefined') {
        ms.metadata = new MediaMetadata({
          title: currentTrack.caption || 'हमर सुरता गीत',
          artist: currentTrack.authorName || 'छत्तीसगढ़ी लोकसंगीत',
          album: currentTrack.playlist || 'हमर सुरता',
          artwork: [
            {
              src: currentTrack.coverUrl || DEFAULT_AUDIO_COVER,
              sizes: '512x512',
              type: 'image/jpeg',
            },
          ],
        });
      }
      ms.playbackState = isPlaying ? 'playing' : 'paused';
      ms.setActionHandler('play', () => {
        if (!isPlaying) onTogglePlay();
      });
      ms.setActionHandler('pause', () => {
        if (isPlaying) onTogglePlay();
      });
      ms.setActionHandler('previoustrack', () => handleStepTrack(-1));
      ms.setActionHandler('nexttrack', () => handleStepTrack(1));
    } catch {
      // Ignore Media Session errors on unsupported browsers
    }
  }, [currentTrack, isPlaying, onTogglePlay, handleStepTrack]);

  const handleShareAudio = async (track: PostItem) => {
    const text = `हमर सुरता पर सुनें: ${track.caption} — ${track.authorName}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: 'हमर सुरता संगीत', text, url: window.location.href });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(`${text}\n${window.location.href}`);
      }
      setShareToast('गाने का लिंक शेयर किया गया!');
      setTimeout(() => setShareToast(''), 2500);
    } catch {
      // Cancelled
    }
  };

  const formatTime = (sec: number) => {
    if (!Number.isFinite(sec) || sec <= 0) return '0:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold">गाना, लोकगीत और ऑडियो प्लेयर</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            सुआ, ददरिया, करमा, पंथी और अपने पसंदीदा गीतों की प्लेलिस्ट सुनें व साझा करें।
          </p>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (!currentProfile) {
                onRequireAuth?.();
                return;
              }
              if (!canUploadAudio) {
                onOpenAudioComposer();
                return;
              }
              setShowNewPlaylist((v) => !v);
            }}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Plus className="w-4 h-4" />
            नई प्लेलिस्ट
          </button>
          <button
            type="button"
            onClick={onOpenAudioComposer}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-gradient-to-r from-[#D95D24] to-[#E87A2B] text-white text-xs font-semibold flex items-center gap-2 hover:opacity-95"
          >
            <Music className="w-4 h-4" />
            ऑडियो अपलोड
          </button>
        </div>
      </div>

      {showNewPlaylist && (
        <form
          onSubmit={handleCreatePlaylist}
          className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3"
        >
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <ListMusic className="w-4 h-4 text-[#D95D24]" />
            नई संगीत प्लेलिस्ट बनाएं
          </h3>
          {plError && (
            <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{plError}</span>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={newPlTitle}
              onChange={(e) => setNewPlTitle(e.target.value)}
              maxLength={FIELD_LIMITS.playlistTitleMax}
              required
              placeholder="प्लेलिस्ट का नाम (उदा. तीजा विशेष)"
              className="min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm"
            />
            <input
              type="text"
              value={newPlDesc}
              onChange={(e) => setNewPlDesc(e.target.value)}
              maxLength={FIELD_LIMITS.playlistDescMax}
              placeholder="संक्षिप्त विवरण (वैकल्पिक)"
              className="min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowNewPlaylist(false)}
              className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium"
            >
              रद्द करें
            </button>
            <button
              type="submit"
              disabled={savingPl}
              className="min-h-[40px] px-4 rounded-xl bg-[#D95D24] text-white text-xs font-semibold disabled:opacity-60"
            >
              {savingPl ? 'सहेजा जा रहा है...' : 'प्लेलिस्ट सहेजें'}
            </button>
          </div>
        </form>
      )}

      {/* Active Player Deck */}
      {currentTrack && (
        <div className="bg-gradient-to-r from-[#1A1D24] to-[#232833] text-white rounded-3xl p-5 space-y-4 shadow-sm">
          <div className="flex items-center gap-4">
            <ResolvedImg
              src={currentTrack.coverUrl || DEFAULT_AUDIO_COVER}
              alt={currentTrack.playlist || 'ऑडियो'}
              referrerPolicy="no-referrer"
              className="w-16 h-16 rounded-2xl object-cover shrink-0"
            />
            <div className="flex-1 min-w-0">
              <p className="text-xs text-amber-300 font-medium truncate">
                {currentTrack.playlist || 'छत्तीसगढ़ी लोकगीत'} · {currentTrack.authorName}
              </p>
              <p className="text-base font-bold truncate">{currentTrack.caption}</p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => handleStepTrack(-1)}
                aria-label="पिछला गाना"
                className="min-h-[40px] min-w-[40px] rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center"
              >
                <SkipBack className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onTogglePlay}
                aria-label={isPlaying ? 'रोकें' : 'चलाएं'}
                className="min-h-[46px] min-w-[46px] rounded-full bg-[#E87A2B] hover:opacity-95 flex items-center justify-center"
              >
                {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
              </button>
              <button
                type="button"
                onClick={() => handleStepTrack(1)}
                aria-label="अगला गाना"
                className="min-h-[40px] min-w-[40px] rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center"
              >
                <SkipForward className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-4 text-xs">
            <div className="flex-1 flex items-center gap-2">
              <span className="tabular-nums w-9 text-white/75">{formatTime(currentTime)}</span>
              <input
                type="range"
                min={0}
                max={duration || 1}
                step={0.5}
                value={currentTime}
                onChange={(e) => onSeek(parseFloat(e.target.value))}
                className="flex-1 accent-[#E87A2B]"
                aria-label="गाने की समय स्थिति"
              />
              <span className="tabular-nums w-9 text-white/75 text-right">{formatTime(duration)}</span>
            </div>
            <div className="flex items-center gap-2 sm:w-36">
              <Volume2 className="w-4 h-4 text-white/80 shrink-0" />
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={volume}
                onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
                className="w-full accent-[#E87A2B]"
                aria-label="वॉल्यूम"
              />
            </div>
          </div>
        </div>
      )}

      {/* Playlists & Search */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-xl overflow-x-auto no-scrollbar">
          {playlistNames.map((pl) => (
            <button
              key={pl}
              type="button"
              onClick={() => setSelectedPlaylist(pl)}
              className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                selectedPlaylist === pl
                  ? 'bg-white dark:bg-[#171A21] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {pl === SAVED_PLAYLIST && <Bookmark className="w-3.5 h-3.5 text-[#D95D24]" />}
              <span>{pl === SAVED_PLAYLIST ? `${pl} (${savedAudioCount})` : pl}</span>
            </button>
          ))}
        </div>

        <div className="relative min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="गाना या कलाकार खोजें..."
            className="w-full min-h-[42px] pl-10 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#171A21] text-sm"
          />
        </div>
      </div>

      {shareToast && <p className="text-xs font-medium text-[#146C53] dark:text-emerald-400">{shareToast}</p>}

      {audioPosts.length === 0 ? (
        <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-3">
          <p className="text-sm text-slate-600 dark:text-slate-400">इस प्लेलिस्ट में अभी कोई गीत नहीं है।</p>
          <button
            type="button"
            onClick={onOpenAudioComposer}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#D95D24] text-white text-sm font-semibold"
          >
            पहला गाना अपलोड करें
          </button>
        </div>
      ) : (
        <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
          {audioPosts.map((track) => {
            const active = currentTrack?.id === track.id;
            return (
              <div key={track.id} className="p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="relative w-12 h-12 rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 shrink-0">
                    <ResolvedImg
                      src={track.coverUrl || DEFAULT_AUDIO_COVER}
                      alt={track.caption || 'ऑडियो कवर'}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => (active ? onTogglePlay() : onSelectTrack(track))}
                      aria-label={active && isPlaying ? 'रोकें' : 'चलाएं'}
                      className={`absolute inset-0 flex items-center justify-center transition-colors ${
                        active
                          ? 'bg-[#D95D24]/80 text-white'
                          : 'bg-black/35 text-white hover:bg-black/55'
                      }`}
                    >
                      {active && isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5 fill-current" />}
                    </button>
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {track.caption}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {track.authorName} · {track.playlist || 'लोकगीत'}
                      {savedIds?.has(track.id) ? ' · पसंदीदा' : ''}
                    </p>
                  </div>
                </div>

                <div className="shrink-0">
                  <MediaActionsMenu
                    post={track}
                    currentProfile={currentProfile}
                    isAdmin={isAdmin}
                    isSaved={Boolean(savedIds?.has(track.id))}
                    onToggleSave={() => {
                      onToggleSave?.(track.id);
                      setShareToast(savedIds?.has(track.id) ? 'सेव से हटाया गया।' : 'गीत सेव हो गया!');
                      setTimeout(() => setShareToast(''), 2500);
                    }}
                    onShare={() => void handleShareAudio(track)}
                    onPostUpdated={onPostUpdated}
                    onPostDeleted={(id) => onPostDeleted?.(id, track)}
                    onRequireAuth={onRequireAuth}
                    canDownload={canDownload}
                    isVideo={false}
                    onFeedback={(msg) => {
                      setShareToast(msg);
                      setTimeout(() => setShareToast(''), 2500);
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
