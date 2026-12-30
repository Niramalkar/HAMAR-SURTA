import React, { useEffect, useState } from 'react';
import { apiFetch, uploadPublicMediaWithProgress } from '../services/api';
import {
  checkUsernameAvailabilityCloud,
  isFirebaseCloudMode,
} from '../services/firebaseCloudBridge';
import { isStaticHostMode } from '../services/staticHostBridge';
import {
  normalizeUsernameInput,
  validateUsernameFormat,
} from '../utils/authHelpers';
import { validateMediaFileForType } from '../utils/mediaValidation';
import {
  FIELD_LIMITS,
  type PostItem,
  type UserPublic,
} from '../types';
import {
  loadLocalTrashEntries,
  loadMediaPreferences,
  loadSavedPostIds,
  type MediaPreferences,
  updateMediaPreference,
  getVideoQualityLabel,
  type VideoQualitySetting,
} from '../utils/mediaHub';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';
import { PostCard } from './PostCard';
import { ResolvedImg } from './ResolvedMedia';
import {
  AlertCircle,
  ArrowLeft,
  AtSign,
  Bookmark,
  Camera,
  Check,
  CheckCircle2,
  Edit3,
  KeyRound,
  Loader2,
  LogOut,
  MapPin,
  Phone,
  RotateCcw,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  XCircle,
} from 'lucide-react';

interface ProfileViewProps {
  profile: UserPublic;
  currentProfile: UserPublic | null;
  posts: PostItem[];
  deletedPosts?: PostItem[];
  isAdmin: boolean;
  savedIds?: ReadonlySet<string>;
  mediaPrefs?: MediaPreferences;
  canDownload?: boolean;
  onToggleSave?: (postId: string) => void;
  onUpdateMediaPref?: <K extends keyof MediaPreferences>(
    key: K,
    value: MediaPreferences[K]
  ) => void;
  onBackToOwnProfile?: () => void;
  onOpenUserProfile: (uid: string) => void;
  onProfileUpdated: () => void;
  onPostDeleted: (postId: string, snapshot?: PostItem) => void;
  onPostUpdated?: (updated: PostItem) => void;
  onRestorePost?: (post: PostItem) => Promise<void> | void;
  onPermanentDeletePost?: (post: PostItem) => Promise<void> | void;
  onLogout: () => void;
  onRequireAuth?: () => void;
  onOpenQr?: (post: PostItem) => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  profile,
  currentProfile,
  posts,
  deletedPosts = [],
  isAdmin,
  savedIds: controlledSavedIds,
  mediaPrefs: controlledPrefs,
  canDownload = true,
  onToggleSave,
  onUpdateMediaPref,
  onBackToOwnProfile,
  onOpenUserProfile,
  onProfileUpdated,
  onPostDeleted,
  onPostUpdated,
  onRestorePost,
  onPermanentDeletePost,
  onLogout,
  onRequireAuth,
  onOpenQr,
}) => {
  const isOwn = Boolean(currentProfile && profile.uid === currentProfile.uid);
  const userPosts = posts.filter((p) => p.authorId === profile.uid && p.status !== 'removed');
  const [profileTab, setProfileTab] = useState<'posts' | 'saved' | 'trash' | 'privacy'>('posts');
  const [permanentDeleteTarget, setPermanentDeleteTarget] = useState<PostItem | null>(null);
  const [localPrefs, setLocalPrefs] = useState<MediaPreferences>(() => loadMediaPreferences());

  const activeSavedIds = controlledSavedIds ?? loadSavedPostIds(currentProfile?.uid);
  const activePrefs = controlledPrefs ?? localPrefs;
  const savedPosts = posts.filter((p) => p.status !== 'removed' && activeSavedIds.has(p.id));
  const localTrash = loadLocalTrashEntries().map((e) => e.post);
  const trashMap = new Map<string, PostItem>();
  for (const dp of deletedPosts) {
    if (isAdmin || dp.authorId === currentProfile?.uid) {
      trashMap.set(dp.id, dp);
    }
  }
  for (const lp of localTrash) {
    if (!trashMap.has(lp.id) && (isAdmin || lp.authorId === currentProfile?.uid)) {
      trashMap.set(lp.id, lp);
    }
  }
  const trashPosts = Array.from(trashMap.values());

  const updatePref = <K extends keyof MediaPreferences>(key: K, value: MediaPreferences[K]) => {
    if (onUpdateMediaPref) {
      onUpdateMediaPref(key, value);
      return;
    }
    setLocalPrefs(updateMediaPreference(key, value));
  };

  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [username, setUsername] = useState(profile.username);
  const [usernameState, setUsernameState] = useState<
    'idle' | 'checking' | 'available' | 'taken' | 'invalid'
  >('idle');
  const [usernameHint, setUsernameHint] = useState('');
  const [bio, setBio] = useState(profile.bio);
  const [city, setCity] = useState(profile.city);
  const [isArtist, setIsArtist] = useState(profile.isArtist);
  const [artistSpecialty, setArtistSpecialty] = useState(profile.artistSpecialty);

  const [newPassword, setNewPassword] = useState('');
  const [showPasswordBox, setShowPasswordBox] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDisplayName(profile.displayName);
    setUsername(profile.username);
    setUsernameState('idle');
    setUsernameHint('');
    setBio(profile.bio);
    setCity(profile.city);
    setIsArtist(profile.isArtist);
    setArtistSpecialty(profile.artistSpecialty);
  }, [profile]);

  useEffect(() => {
    if (!editing || !isOwn) return;
    const normalized = normalizeUsernameInput(username);
    if (!normalized || normalized === profile.username.toLowerCase()) {
      setUsernameState('idle');
      setUsernameHint('');
      return;
    }
    const fmt = validateUsernameFormat(normalized);
    if (!fmt.ok) {
      setUsernameState('invalid');
      setUsernameHint(fmt.error);
      return;
    }
    if (!isFirebaseCloudMode()) {
      setUsernameState('available');
      setUsernameHint(`@${fmt.normalized} मान्य है।`);
      return;
    }
    let cancelled = false;
    setUsernameState('checking');
    setUsernameHint('उपलब्धता जांची जा रही है...');
    const timer = window.setTimeout(async () => {
      try {
        const res = await checkUsernameAvailabilityCloud(fmt.normalized, profile.uid);
        if (cancelled) return;
        if (res.available) {
          setUsernameState('available');
          setUsernameHint(`@${res.normalized} उपलब्ध है!`);
        } else {
          setUsernameState(res.reason === 'taken' ? 'taken' : 'invalid');
          setUsernameHint(res.error || 'यह Username उपलब्ध नहीं है।');
        }
      } catch {
        if (!cancelled) {
          setUsernameState('idle');
          setUsernameHint('');
        }
      }
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [username, editing, isOwn, profile.uid, profile.username]);

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !isOwn) return;
    const check = validateMediaFileForType('photo', file);
    if (!check.ok) {
      e.target.value = '';
      setErrorMsg(check.error);
      return;
    }
    setErrorMsg('');
    setStatusMsg('');
    setSaving(true);
    try {
      const uploaded = await uploadPublicMediaWithProgress(file, file.name, undefined, 'avatar');
      await apiFetch('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({ avatarUrl: uploaded.url }),
      });
      setStatusMsg('प्रोफ़ाइल फोटो अपडेट हो गई!');
      onProfileUpdated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'फोटो अपडेट नहीं हो सकी।');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');

    const cleanName = displayName.trim();
    if (!cleanName || cleanName.length > FIELD_LIMITS.displayNameMax) {
      setErrorMsg('कृपया मान्य नाम दर्ज करें।');
      return;
    }

    const nextUsername = normalizeUsernameInput(username);
    const usernameChanged = nextUsername !== profile.username.toLowerCase();
    if (usernameChanged) {
      const fmt = validateUsernameFormat(nextUsername);
      if (!fmt.ok) {
        setErrorMsg(fmt.error);
        return;
      }
      if (usernameState === 'taken') {
        setErrorMsg('यह Username पहले से किसी सदस्य ने ले लिया है। कृपया दूसरा चुनें।');
        return;
      }
    }

    setSaving(true);
    try {
      await apiFetch('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          displayName: cleanName,
          ...(usernameChanged ? { username: nextUsername } : {}),
          bio: bio.trim().slice(0, FIELD_LIMITS.bioMax),
          city: city.trim().slice(0, FIELD_LIMITS.cityMax),
          isArtist,
          artistSpecialty: artistSpecialty.trim().slice(0, FIELD_LIMITS.artistSpecialtyMax),
        }),
      });
      setEditing(false);
      setStatusMsg('प्रोफ़ाइल सुरक्षित रूप से अपडेट हो गई!');
      onProfileUpdated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'प्रोफ़ाइल अपडेट नहीं हो सकी।');
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');
    if (newPassword.length < 6) {
      setErrorMsg('नया पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।');
      return;
    }
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ newPassword }),
      });
      setNewPassword('');
      setShowPasswordBox(false);
      setStatusMsg('पासवर्ड सफलतापूर्वक बदल दिया गया!');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'पासवर्ड अपडेट नहीं हो सका।');
    }
  };

  const handleDeleteAccount = async () => {
    if (!isOwn) return;
    setErrorMsg('');
    try {
      await apiFetch('/api/auth/account', { method: 'DELETE' });
      onLogout();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'अकाउंट डिलीट नहीं हो सका।');
    }
  };

  return (
    <div className="space-y-6">
      {onBackToOwnProfile && (
        <button
          type="button"
          onClick={onBackToOwnProfile}
          className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#171A21] text-xs font-semibold inline-flex items-center gap-1.5"
        >
          <ArrowLeft className="w-4 h-4" />
          {currentProfile ? 'मेरी प्रोफ़ाइल पर लौटें' : 'होम फीड पर लौटें'}
        </button>
      )}

      <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-3xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="relative w-20 h-20 rounded-full overflow-hidden bg-amber-100 dark:bg-amber-950/60 shrink-0 flex items-center justify-center text-2xl font-bold text-[#D95D24]">
              {profile.avatarUrl ? (
                <ResolvedImg
                  src={profile.avatarUrl}
                  alt={profile.displayName}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                profile.displayName.slice(0, 1)
              )}
              {isOwn && (
                <label
                  title="प्रोफ़ाइल फोटो बदलें"
                  aria-label="प्रोफ़ाइल फोटो बदलें"
                  className="absolute inset-0 bg-black/0 sm:hover:bg-black/40 flex items-end justify-end sm:items-center sm:justify-center p-1 sm:p-0 text-white cursor-pointer transition-colors group"
                >
                  <span className="w-6 h-6 sm:w-auto sm:h-auto rounded-full bg-slate-900/80 sm:bg-transparent flex items-center justify-center sm:opacity-0 sm:group-hover:opacity-100 transition-opacity shadow-sm sm:shadow-none">
                    <Camera className="w-3.5 h-3.5 sm:w-5 sm:h-5" />
                  </span>
                  <input type="file" accept="image/*" onChange={handleAvatarUpload} className="hidden" />
                </label>
              )}
            </div>

            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-xl font-bold truncate">{profile.displayName}</h2>
                {profile.role === 'admitter' && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/50 text-[#D95D24]">
                    <ShieldCheck className="w-3 h-3" />
                    एडमिटर
                  </span>
                )}
              </div>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                @{profile.username}
                {profile.isArtist && (
                  <span className="text-[#146C53] dark:text-emerald-400 font-medium">
                    {' '}
                    · {profile.artistSpecialty || 'स्थानीय कलाकार'}
                  </span>
                )}
              </p>
              <p className="text-xs text-slate-500 flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5" />
                {profile.city || 'छत्तीसगढ़'}
              </p>
            </div>
          </div>

          {isOwn && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setEditing((v) => !v)}
                className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Edit3 className="w-4 h-4" />
                प्रोफ़ाइल संपादित करें
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-red-50 dark:hover:bg-red-950/30 hover:text-red-600"
              >
                <LogOut className="w-4 h-4" />
                लॉगआउट
              </button>
            </div>
          )}
        </div>

        {profile.bio && (
          <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">{profile.bio}</p>
        )}

        <div className="grid grid-cols-3 gap-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-center">
          <div>
            <p className="text-lg font-bold tabular-nums">{userPosts.length}</p>
            <p className="text-xs text-slate-500">पोस्ट</p>
          </div>
          <div>
            <p className="text-lg font-bold tabular-nums">{profile.followersCount}</p>
            <p className="text-xs text-slate-500">फॉलोअर्स</p>
          </div>
          <div>
            <p className="text-lg font-bold tabular-nums">{profile.followingCount}</p>
            <p className="text-xs text-slate-500">फॉलोइंग</p>
          </div>
        </div>

        {isOwn && (
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
            {profile.mobile && (
              <span className="flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5" />
                {profile.mobile}
              </span>
            )}
            <span className="text-[11px] font-medium text-[#146C53] dark:text-emerald-400">
              {isFirebaseCloudMode()
                ? 'क्लाउड डेटाबेस सक्रिय'
                : isStaticHostMode()
                  ? 'ब्राउज़र लोकल स्टोरेज सक्रिय'
                  : 'सर्वर स्टोरेज सक्रिय'}
            </span>
          </div>
        )}

        {statusMsg && (
          <p className="text-xs font-semibold text-[#146C53] dark:text-emerald-400">{statusMsg}</p>
        )}
        {errorMsg && (
          <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {isOwn && editing && (
          <form onSubmit={handleSaveProfile} className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                maxLength={FIELD_LIMITS.displayNameMax}
                placeholder="नाम"
                className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm"
              />
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                maxLength={FIELD_LIMITS.cityMax}
                placeholder="शहर / जिला"
                className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm"
              />
            </div>

            <div className="space-y-1">
              <div className="relative">
                <AtSign className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(normalizeUsernameInput(e.target.value))}
                  maxLength={30}
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="यूनीक Username (उदा. tarun_singpur)"
                  className="w-full min-h-[42px] pl-9 pr-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm"
                />
                <span className="absolute right-3 top-3">
                  {usernameState === 'checking' && (
                    <Loader2 className="w-4 h-4 animate-spin text-slate-400" />
                  )}
                  {usernameState === 'available' && (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  )}
                  {(usernameState === 'taken' || usernameState === 'invalid') && (
                    <XCircle className="w-4 h-4 text-red-500" />
                  )}
                </span>
              </div>
              {usernameHint && (
                <p
                  className={`text-[11px] font-medium px-1 ${
                    usernameState === 'available'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : usernameState === 'taken' || usernameState === 'invalid'
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-slate-500'
                  }`}
                >
                  {usernameHint}
                </p>
              )}
            </div>

            <textarea
              rows={2}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              maxLength={FIELD_LIMITS.bioMax}
              placeholder="अपने बारे में (बायो)..."
              className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm"
            />

            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={isArtist}
                  onChange={(e) => setIsArtist(e.target.checked)}
                  className="w-4 h-4 accent-[#D95D24]"
                />
                <span>मैं एक स्थानीय कलाकार / रचनाकार हूँ</span>
              </label>
              {isArtist && (
                <input
                  type="text"
                  value={artistSpecialty}
                  onChange={(e) => setArtistSpecialty(e.target.value)}
                  maxLength={FIELD_LIMITS.artistSpecialtyMax}
                  placeholder="कला क्षेत्र (उदा. लोक गायक, शिल्पकार)"
                  className="flex-1 min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-xs"
                />
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <div className="flex gap-2">
                {profile.role !== 'admitter' && (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowPasswordBox((v) => !v)}
                      className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium flex items-center gap-1"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      पासवर्ड बदलें
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete((v) => !v)}
                      className="min-h-[40px] px-3 rounded-xl border border-red-200 dark:border-red-900 text-red-600 text-xs font-medium flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      अकाउंट डिलीट
                    </button>
                  </>
                )}
              </div>

              <button
                type="submit"
                disabled={saving}
                className="min-h-[42px] px-5 rounded-xl bg-[#D95D24] text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                {saving ? 'सहेजा जा रहा है...' : 'बदलाव सहेजें'}
              </button>
            </div>
          </form>
        )}

        {isOwn && showPasswordBox && profile.role !== 'admitter' && (
          <form onSubmit={handleChangePassword} className="pt-3 border-t border-slate-200 dark:border-slate-800 flex gap-2">
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              minLength={6}
              required
              placeholder="नया पासवर्ड दर्ज करें"
              className="flex-1 min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm"
            />
            <button
              type="submit"
              className="min-h-[42px] px-4 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold"
            >
              अपडेट करें
            </button>
          </form>
        )}

        {isOwn && confirmDelete && profile.role !== 'admitter' && (
          <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 space-y-2.5">
            <p className="text-xs font-semibold text-red-700 dark:text-red-300">
              क्या आप वाकई अपना हमर सुरता अकाउंट हमेशा के लिए हटाना चाहते हैं?
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleDeleteAccount}
                className="min-h-[38px] px-3.5 rounded-xl bg-red-600 text-white text-xs font-semibold"
              >
                हाँ, अकाउंट डिलीट करें
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="min-h-[38px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-medium"
              >
                नहीं
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Profile Content Tabs */}
      <div className="space-y-4">
        <div
          className="flex items-center gap-1 p-1 bg-white/90 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-800 rounded-xl overflow-x-auto no-scrollbar"
          role="tablist"
          aria-label="प्रोफ़ाइल अनुभाग"
        >
          <button
            type="button"
            role="tab"
            aria-selected={profileTab === 'posts'}
            onClick={() => setProfileTab('posts')}
            className={`hs-btn flex-1 min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 tabular-nums ${
              profileTab === 'posts'
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            पोस्ट ({userPosts.length})
          </button>
          {isOwn && (
            <>
              <button
                type="button"
                role="tab"
                aria-selected={profileTab === 'saved'}
                onClick={() => setProfileTab('saved')}
                className={`hs-btn flex-1 min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 tabular-nums ${
                  profileTab === 'saved'
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Bookmark className="w-3.5 h-3.5" />
                सेव्ड ({savedPosts.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={profileTab === 'trash'}
                data-testid="profile-trash-tab"
                onClick={() => setProfileTab('trash')}
                className={`hs-btn flex-1 min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 tabular-nums ${
                  profileTab === 'trash'
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                हटाए गए ({trashPosts.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={profileTab === 'privacy'}
                onClick={() => setProfileTab('privacy')}
                className={`hs-btn flex-1 min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 ${
                  profileTab === 'privacy'
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                मीडिया सेटिंग
              </button>
            </>
          )}
        </div>

        {profileTab === 'posts' && (
          userPosts.length === 0 ? (
            <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center text-sm text-slate-500">
              अभी तक कोई पोस्ट साझा नहीं की गई है।
            </div>
          ) : (
            userPosts.map((post) => (
              <PostCard
                key={post.id}
                post={post}
                currentProfile={currentProfile}
                isAdmin={isAdmin}
                canDownload={canDownload}
                isSaved={activeSavedIds.has(post.id)}
                mediaPrefs={activePrefs}
                onToggleSave={onToggleSave}
                onUpdateMediaPref={updatePref}
                onOpenUserProfile={onOpenUserProfile}
                onPostDeleted={(id) => onPostDeleted(id, post)}
                onPostUpdated={onPostUpdated}
                onRequireAuth={onRequireAuth}
                onOpenQr={onOpenQr}
              />
            ))
          )
        )}

        {isOwn && profileTab === 'saved' && (
          savedPosts.length === 0 ? (
            <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center text-sm text-slate-500 space-y-2">
              <Bookmark className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-600" />
              <p>अभी कोई पोस्ट सेव नहीं की गई है। किसी भी फ़ोटो या वीडियो पर सेव बटन दबाएं!</p>
            </div>
          ) : (
            savedPosts.map((post) => (
              <PostCard
                key={post.id}
                post={post}
                currentProfile={currentProfile}
                isAdmin={isAdmin}
                canDownload={canDownload}
                isSaved={true}
                mediaPrefs={activePrefs}
                onToggleSave={onToggleSave}
                onUpdateMediaPref={updatePref}
                onOpenUserProfile={onOpenUserProfile}
                onPostDeleted={(id) => onPostDeleted(id, post)}
                onPostUpdated={onPostUpdated}
                onRequireAuth={onRequireAuth}
                onOpenQr={onOpenQr}
              />
            ))
          )
        )}

        {isOwn && profileTab === 'trash' && (
          trashPosts.length === 0 ? (
            <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center text-sm text-slate-500 space-y-2">
              <RotateCcw className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-600" />
              <p>हाल ही में हटाया गया कोई कंटेंट नहीं है। गलती से हटाई पोस्ट यहाँ से वापस लाई जा सकती है।</p>
            </div>
          ) : (
            <div className="space-y-3">
              {trashPosts.map((item) => (
                <div
                  key={item.id}
                  className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {item.caption || `${item.authorName} की पोस्ट`}
                    </p>
                    <p className="text-xs text-slate-500">
                      {item.authorName} · {item.mediaType === 'video' ? 'वीडियो' : item.mediaType === 'photo' ? 'फ़ोटो' : item.mediaType === 'audio' ? 'ऑडियो' : 'टेक्स्ट'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onRestorePost?.(item)}
                      className="hs-btn min-h-[40px] px-3.5 rounded-xl bg-[#146C53] text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      वापस लाएं (Restore)
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => setPermanentDeleteTarget(item)}
                        className="hs-btn min-h-[40px] px-3 rounded-xl border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 text-xs font-semibold flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        स्थायी हटाएं
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )
        )}

        {isOwn && profileTab === 'privacy' && (
          <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4 shadow-sm">
            <div className="flex items-center gap-2">
              <Shield className="w-5 h-5 text-[#146C53]" />
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  मीडिया, वीडियो और प्राइवेसी सेटिंग
                </h3>
                <p className="text-xs text-slate-500">
                  ये सेटिंग्स आपके सभी फ़ोटो व Reels वीडियो व्यूअर पर लागू होती हैं।
                </p>
              </div>
            </div>

            <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-sm">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="font-semibold text-xs sm:text-sm">डिफ़ॉल्ट वीडियो क्वालिटी</p>
                  <p className="text-[11px] text-slate-500">धीमे नेटवर्क के लिए डेटा सेवर (480p) चुनें</p>
                </div>
                <select
                  value={activePrefs.videoQuality}
                  onChange={(e) => updatePref('videoQuality', e.target.value as VideoQualitySetting)}
                  className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-xs font-semibold"
                >
                  {(['auto', '1080p', '720p', '480p'] as VideoQualitySetting[]).map((q) => (
                    <option key={q} value={q}>
                      {getVideoQualityLabel(q)}
                    </option>
                  ))}
                </select>
              </div>

              {[
                {
                  key: 'captionsEnabled' as const,
                  title: 'वीडियो कैप्शन दिखाएं',
                  desc: 'Reels और वीडियो में कैप्शन चालू या बंद करें',
                },
                {
                  key: 'autoPlayReels' as const,
                  title: 'Reels अपने आप प्ले हों',
                  desc: 'स्वाइप करते ही अगला वीडियो अपने आप शुरू हो',
                },
                {
                  key: 'allowScreenshotNormal' as const,
                  title: 'स्क्रीनशॉट सामान्य रखें',
                  desc: 'सार्वजनिक मीडिया देखते समय सामान्य स्क्रीनशॉट की सुविधा उपलब्ध रहे',
                },
                {
                  key: 'showPrivacyWatermark' as const,
                  title: 'प्राइवेसी वॉटरमार्क दिखाएं',
                  desc: 'मीडिया व्यूअर पर हल्का "हमर सुरता · @username" चिह्न दिखाएं',
                },
              ].map((opt) => (
                <label
                  key={opt.key}
                  className="flex items-center justify-between gap-3 py-2 border-t border-slate-100 dark:border-slate-800/70 cursor-pointer"
                >
                  <div>
                    <p className="font-semibold text-xs sm:text-sm">{opt.title}</p>
                    <p className="text-[11px] text-slate-500">{opt.desc}</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(activePrefs[opt.key])}
                    onChange={(e) => updatePref(opt.key, e.target.checked)}
                    className="w-5 h-5 accent-[#D95D24] shrink-0"
                  />
                </label>
              ))}
            </div>

            <p className="text-[11px] text-slate-500 bg-slate-50 dark:bg-[#11141B] rounded-xl p-3 leading-relaxed">
              गोपनीयता नोट: निजी वॉल्ट (Private Gallery) की सामग्री केवल आपके द्वारा अनुमत सदस्यों को ही दिखाई देती है और बिना अनुमति सार्वजनिक नहीं होती। सामान्य वेब ब्राउज़र सिस्टम-स्तर के स्क्रीनशॉट को पूरी तरह ब्लॉक नहीं कर सकते।
            </p>
          </div>
        )}
      </div>

      {permanentDeleteTarget && (
        <ConfirmDeleteModal
          title="स्थायी रूप से हटाएं?"
          itemLabel={permanentDeleteTarget.caption.slice(0, 60) || permanentDeleteTarget.authorName}
          isPermanent={true}
          requireDoubleConfirm={false}
          onCancel={() => setPermanentDeleteTarget(null)}
          onConfirm={async () => {
            await onPermanentDeletePost?.(permanentDeleteTarget);
            setPermanentDeleteTarget(null);
          }}
        />
      )}
    </div>
  );
};
