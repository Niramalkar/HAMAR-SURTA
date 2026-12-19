import React, { useMemo, useState } from 'react';
import type { PostItem, UserPublic } from '../types';
import { PostCard } from './PostCard';
import { Search, Video } from 'lucide-react';

interface VideoSectionViewProps {
  posts: PostItem[];
  currentProfile: UserPublic | null;
  isAdmin: boolean;
  onOpenVideoComposer: () => void;
  onOpenUserProfile: (uid: string) => void;
  onPostDeleted: (postId: string) => void;
  onHashtagClick: (tag: string) => void;
  onRequireAuth?: () => void;
  onOpenQr?: (post: PostItem) => void;
}

export const VideoSectionView: React.FC<VideoSectionViewProps> = ({
  posts,
  currentProfile,
  isAdmin,
  onOpenVideoComposer,
  onOpenUserProfile,
  onPostDeleted,
  onHashtagClick,
  onRequireAuth,
  onOpenQr,
}) => {
  const [searchTerm, setSearchTerm] = useState('');

  const videoPosts = useMemo(() => {
    return posts.filter((p) => {
      if (p.mediaType !== 'video') return false;
      if (!searchTerm.trim()) return true;
      const q = searchTerm.toLowerCase();
      return (
        p.caption.toLowerCase().includes(q) ||
        p.authorName.toLowerCase().includes(q) ||
        p.chhattisgarhCategory.toLowerCase().includes(q)
      );
    });
  }, [posts, searchTerm]);

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold">वीडियो और रील सेक्शन</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            लोकनृत्य, यात्रा, त्योहार और अपने यादगार वीडियो अपलोड करें, देखें और साझा करें।
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenVideoComposer}
          className="min-h-[44px] px-4 py-2 rounded-xl bg-gradient-to-r from-[#D95D24] to-[#E87A2B] text-white text-xs font-semibold flex items-center gap-2 hover:opacity-95 shrink-0"
        >
          <Video className="w-4 h-4" />
          वीडियो अपलोड करें
        </button>
      </div>

      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
        <input
          type="search"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="वीडियो कैप्शन, कलाकार या श्रेणी खोजें..."
          className="w-full min-h-[44px] pl-10 pr-4 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#171A21] text-sm"
        />
      </div>

      {videoPosts.length === 0 ? (
        <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-3">
          <p className="text-sm text-slate-600 dark:text-slate-400">
            अभी कोई वीडियो उपलब्ध नहीं है। पहला वीडियो अपलोड करें!
          </p>
          <button
            type="button"
            onClick={onOpenVideoComposer}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#D95D24] text-white text-sm font-semibold"
          >
            वीडियो जोड़ें
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          {videoPosts.map((post) => (
            <PostCard
              key={post.id}
              post={post}
              currentProfile={currentProfile}
              isAdmin={isAdmin}
              onOpenUserProfile={onOpenUserProfile}
              onPostDeleted={onPostDeleted}
              onHashtagClick={onHashtagClick}
              onRequireAuth={onRequireAuth}
              onOpenQr={onOpenQr}
            />
          ))}
        </div>
      )}
    </div>
  );
};
