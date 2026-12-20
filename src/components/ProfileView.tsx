import React, { useEffect, useState } from 'react';
import { apiFetch, uploadPublicMediaWithProgress } from '../services/api';
import { isFirebaseCloudMode } from '../services/firebaseCloudBridge';
import { isStaticHostMode } from '../services/staticHostBridge';
import { validateMediaFileForType } from '../utils/mediaValidation';
import {
  FIELD_LIMITS,
  type PostItem,
  type UserPublic,
} from '../types';
import { PostCard } from './PostCard';
import { ResolvedImg } from './ResolvedMedia';
import {
  Camera,
  Edit3,
  KeyRound,
  LogOut,
  Trash2,
  MapPin,
  Phone,
  Check,
  AlertCircle,
  ArrowLeft,
  ShieldCheck,
} from 'lucide-react';

interface ProfileViewProps {
  profile: UserPublic;
  currentProfile: UserPublic | null;
  posts: PostItem[];
  isAdmin: boolean;
  onBackToOwnProfile?: () => void;
  onOpenUserProfile: (uid: string) => void;
  onProfileUpdated: () => void;
  onPostDeleted: (postId: string) => void;
  onLogout: () => void;
  onRequireAuth?: () => void;
  onOpenQr?: (post: PostItem) => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  profile,
  currentProfile,
  posts,
  isAdmin,
  onBackToOwnProfile,
  onOpenUserProfile,
  onProfileUpdated,
  onPostDeleted,
  onLogout,
  onRequireAuth,
  onOpenQr,
}) => {
  const isOwn = Boolean(currentProfile && profile.uid === currentProfile.uid);
  const userPosts = posts.filter((p) => p.authorId === profile.uid);

  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState(profile.displayName);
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
    setBio(profile.bio);
    setCity(profile.city);
    setIsArtist(profile.isArtist);
    setArtistSpecialty(profile.artistSpecialty);
  }, [profile]);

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

    setSaving(true);
    try {
      await apiFetch('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          displayName: cleanName,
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

      {/* User's Posts */}
      <div className="space-y-4">
        <h3 className="text-base font-bold">पोस्ट ({userPosts.length})</h3>
        {userPosts.length === 0 ? (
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
              onOpenUserProfile={onOpenUserProfile}
              onPostDeleted={onPostDeleted}
              onRequireAuth={onRequireAuth}
              onOpenQr={onOpenQr}
            />
          ))
        )}
      </div>
    </div>
  );
};
