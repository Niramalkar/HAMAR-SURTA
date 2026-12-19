import React, { useMemo, useState } from 'react';
import { apiFetch } from '../services/api';
import type { FollowItem, FriendRequestItem, UserPublic } from '../types';
import { ResolvedImg } from './ResolvedMedia';
import {
  Search,
  UserPlus,
  UserMinus,
  Check,
  X,
  Users,
  Handshake,
} from 'lucide-react';

interface FriendsFollowViewProps {
  currentProfile: UserPublic;
  users: UserPublic[];
  followingList: FollowItem[];
  followersList: FollowItem[];
  friendRequests: FriendRequestItem[];
  onOpenUserProfile: (uid: string) => void;
  onSocialUpdated: () => void;
}

export const FriendsFollowView: React.FC<FriendsFollowViewProps> = ({
  currentProfile,
  users,
  followingList,
  followersList,
  friendRequests,
  onOpenUserProfile,
  onSocialUpdated,
}) => {
  const [tab, setTab] = useState<'discover' | 'friends' | 'followers' | 'following'>('discover');
  const [searchTerm, setSearchTerm] = useState('');
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState('');

  const followingSet = useMemo(
    () => new Set(followingList.map((f) => f.targetId)),
    [followingList]
  );

  const incomingPending = useMemo(
    () => friendRequests.filter((r) => r.toUid === currentProfile.uid && r.status === 'pending'),
    [friendRequests, currentProfile.uid]
  );

  const acceptedFriends = useMemo(
    () => friendRequests.filter((r) => r.status === 'accepted'),
    [friendRequests]
  );

  const requestStatusMap = useMemo(() => {
    const map = new Map<string, FriendRequestItem>();
    friendRequests.forEach((r) => {
      const otherUid = r.fromUid === currentProfile.uid ? r.toUid : r.fromUid;
      map.set(otherUid, r);
    });
    return map;
  }, [friendRequests, currentProfile.uid]);

  const filteredUsers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return users.filter((u) => {
      if (u.uid === currentProfile.uid || u.isBlocked) return false;
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        u.city.toLowerCase().includes(q)
      );
    });
  }, [users, currentProfile.uid, searchTerm]);

  const handleToggleFollow = async (target: UserPublic) => {
    setBusyUid(target.uid);
    setErrMsg('');
    try {
      await apiFetch(`/api/social/follow/${target.uid}`, { method: 'POST' });
      onSocialUpdated();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'फॉलो अपडेट नहीं हो सका।');
    } finally {
      setBusyUid(null);
    }
  };

  const handleSendFriendRequest = async (target: UserPublic) => {
    setBusyUid(target.uid);
    setErrMsg('');
    try {
      await apiFetch(`/api/social/friend-request/${target.uid}`, { method: 'POST' });
      onSocialUpdated();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'रिक्वेस्ट भेजी नहीं जा सकी।');
    } finally {
      setBusyUid(null);
    }
  };

  const handleRespondFriendRequest = async (
    reqItem: FriendRequestItem,
    decision: 'accepted' | 'rejected'
  ) => {
    setBusyUid(reqItem.fromUid);
    setErrMsg('');
    try {
      await apiFetch(`/api/social/friend-request/${reqItem.fromUid}/respond`, {
        method: 'POST',
        body: JSON.stringify({ status: decision }),
      });
      onSocialUpdated();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'अनुरोध अपडेट नहीं हो सका।');
    } finally {
      setBusyUid(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
        <div>
          <h2 className="text-xl font-bold">दोस्त, फॉलोअर्स और समुदाय</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            संगवारी खोजें, फॉलो करें, और फ्रेंड रिक्वेस्ट भेजें या स्वीकार करें।
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-xl overflow-x-auto no-scrollbar">
          {[
            { id: 'discover' as const, label: 'यूजर खोजें' },
            { id: 'friends' as const, label: `दोस्त व रिक्वेस्ट (${incomingPending.length})` },
            { id: 'followers' as const, label: `फॉलोअर्स (${followersList.length})` },
            { id: 'following' as const, label: `फॉलोइंग (${followingList.length})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`min-h-[40px] px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                tab === t.id
                  ? 'bg-white dark:bg-[#171A21] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {errMsg && (
        <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-xs">
          {errMsg}
        </div>
      )}

      {tab === 'discover' && (
        <div className="space-y-4">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="नाम, @यूजरनेम या शहर से खोजें..."
              className="w-full min-h-[44px] pl-10 pr-4 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#171A21] text-sm"
            />
          </div>

          {filteredUsers.length === 0 ? (
            <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center text-sm text-slate-500">
              कोई अन्य यूजर नहीं मिला।
            </div>
          ) : (
            <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
              {filteredUsers.map((u) => {
                const isFollowing = followingSet.has(u.uid);
                const req = requestStatusMap.get(u.uid);
                return (
                  <div key={u.uid} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => onOpenUserProfile(u.uid)}
                      className="flex items-center gap-3 text-left min-w-0"
                    >
                      <div className="w-11 h-11 rounded-full overflow-hidden bg-amber-100 dark:bg-amber-950/60 shrink-0 flex items-center justify-center font-bold text-[#D95D24]">
                        {u.avatarUrl ? (
                          <ResolvedImg
                            src={u.avatarUrl}
                            alt={u.displayName}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          u.displayName.slice(0, 1)
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold truncate">{u.displayName}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          @{u.username} · {u.city}
                          {u.isArtist ? ' · कलाकार' : ''}
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busyUid === u.uid}
                        onClick={() => handleToggleFollow(u)}
                        className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                          isFollowing
                            ? 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                            : 'bg-[#D95D24] text-white hover:opacity-95'
                        }`}
                      >
                        {isFollowing ? <UserMinus className="w-3.5 h-3.5" /> : <UserPlus className="w-3.5 h-3.5" />}
                        {isFollowing ? 'अनफॉलो' : 'फॉलो करें'}
                      </button>

                      {!req ? (
                        <button
                          type="button"
                          disabled={busyUid === u.uid}
                          onClick={() => handleSendFriendRequest(u)}
                          className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Handshake className="w-3.5 h-3.5 text-[#146C53]" />
                          दोस्त बनाएं
                        </button>
                      ) : (
                        <span className="text-xs text-slate-500 px-2">
                          {req.status === 'accepted'
                            ? 'दोस्त'
                            : req.status === 'pending'
                              ? 'रिक्वेस्ट लंबित'
                              : 'अस्वीकृत'}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'friends' && (
        <div className="space-y-5">
          {incomingPending.length > 0 && (
            <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
              <h3 className="text-sm font-bold">नई फ्रेंड रिक्वेस्ट ({incomingPending.length})</h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {incomingPending.map((req) => (
                  <div key={`${req.fromUid}_${req.toUid}`} className="py-3 flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => onOpenUserProfile(req.fromUid)}
                      className="flex items-center gap-3 text-left min-w-0"
                    >
                      <div className="w-10 h-10 rounded-full overflow-hidden bg-slate-200 dark:bg-slate-800 shrink-0 flex items-center justify-center font-bold text-xs">
                        {req.fromAvatar ? (
                          <ResolvedImg src={req.fromAvatar} alt={req.fromName} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                        ) : (
                          req.fromName.slice(0, 1)
                        )}
                      </div>
                      <span className="text-sm font-semibold truncate">{req.fromName}</span>
                    </button>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busyUid === req.fromUid}
                        onClick={() => handleRespondFriendRequest(req, 'accepted')}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#146C53] text-white text-xs font-semibold flex items-center gap-1"
                      >
                        <Check className="w-3.5 h-3.5" />
                        स्वीकार करें
                      </button>
                      <button
                        type="button"
                        disabled={busyUid === req.fromUid}
                        onClick={() => handleRespondFriendRequest(req, 'rejected')}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1"
                      >
                        <X className="w-3.5 h-3.5" />
                        हटाएं
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Users className="w-4 h-4 text-[#146C53]" />
              मेरे दोस्त ({acceptedFriends.length})
            </h3>
            {acceptedFriends.length === 0 ? (
              <p className="text-xs text-slate-500">अभी कोई दोस्त नहीं जुड़ा है।</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {acceptedFriends.map((fr) => {
                  const isSender = fr.fromUid === currentProfile.uid;
                  const friendUid = isSender ? fr.toUid : fr.fromUid;
                  const friendName = isSender ? fr.toName : fr.fromName;
                  const friendAvatar = isSender ? fr.toAvatar : fr.fromAvatar;
                  return (
                    <button
                      key={`${fr.fromUid}_${fr.toUid}`}
                      type="button"
                      onClick={() => onOpenUserProfile(friendUid)}
                      className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 px-2 rounded-xl"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-full overflow-hidden bg-slate-200 dark:bg-slate-800 shrink-0 flex items-center justify-center font-bold text-xs">
                          {friendAvatar ? (
                            <ResolvedImg src={friendAvatar} alt={friendName} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                          ) : (
                            friendName.slice(0, 1)
                          )}
                        </div>
                        <span className="text-sm font-semibold truncate">{friendName}</span>
                      </div>
                      <span className="text-xs text-[#146C53] font-medium">प्रोफ़ाइल देखें</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'followers' && (
        <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 divide-y divide-slate-100 dark:divide-slate-800">
          {followersList.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-6">अभी कोई फॉलोअर नहीं है।</p>
          ) : (
            followersList.map((f) => (
              <button
                key={`${f.followerId}_${f.targetId}`}
                type="button"
                onClick={() => onOpenUserProfile(f.followerId)}
                className="w-full py-3 flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 px-2 rounded-xl"
              >
                <span className="text-sm font-semibold">{f.followerName}</span>
                <span className="text-xs text-slate-500">प्रोफ़ाइल देखें</span>
              </button>
            ))
          )}
        </div>
      )}

      {tab === 'following' && (
        <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 divide-y divide-slate-100 dark:divide-slate-800">
          {followingList.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-6">आपने अभी किसी को फॉलो नहीं किया है।</p>
          ) : (
            followingList.map((f) => (
              <button
                key={`${f.followerId}_${f.targetId}`}
                type="button"
                onClick={() => onOpenUserProfile(f.targetId)}
                className="w-full py-3 flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 px-2 rounded-xl"
              >
                <span className="text-sm font-semibold">{f.targetName}</span>
                <span className="text-xs text-slate-500">प्रोफ़ाइल देखें</span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
};
