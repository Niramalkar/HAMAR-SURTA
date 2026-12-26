import React, { useEffect, useMemo, useState } from 'react';
import {
  apiFetch,
  formatBytes,
  formatHindiDateTime,
  uploadAdmitterBackground,
} from '../services/api';
import { validateMediaFileForType } from '../utils/mediaValidation';
import {
  BACKGROUND_PRESETS,
  DEFAULT_USER_PERMISSIONS,
  VIEW_ONLY_USER_PERMISSIONS,
  normalizePermissions,
} from '../utils/accessControl';
import { useResolvedMediaUrl } from '../hooks/useResolvedMediaUrl';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';
import type {
  AdmissionRequestItem,
  AppSettings,
  LinkMemoryItem,
  MediaType,
  PostItem,
  ReportItem,
  SecurityLogItem,
  UserPermissions,
  UserPublic,
} from '../types';
import {
  ShieldCheck,
  Users,
  FileText,
  Flag,
  Ban,
  CheckCircle2,
  Trash2,
  Star,
  UserCheck,
  XCircle,
  Clock,
  Link as LinkIcon,
  AlertCircle,
  Sliders,
  Palette,
  Lock,
  Unlock,
  KeyRound,
  Search,
  Upload,
  Activity,
  Sparkles,
  Download,
  UserPlus,
  Image as ImageIcon,
  HardDrive,
  Video,
  Music,
  Cloud,
} from 'lucide-react';

interface AdminPanelViewProps {
  currentProfile: UserPublic;
  appSettings: AppSettings;
  onSettingsUpdated: (settings: AppSettings) => void;
  onDataMutated: () => void;
  onOpenComposer?: (type: MediaType) => void;
  onGalleryCleared?: (nextSettings: AppSettings, includeTextPosts: boolean) => void;
}

interface DashboardResponse {
  admitter: UserPublic;
  appSettings: AppSettings;
  securityLogs: SecurityLogItem[];
  admissionRequests: AdmissionRequestItem[];
  users: UserPublic[];
  pendingPosts: PostItem[];
  posts: PostItem[];
  pendingLinks: LinkMemoryItem[];
  reports: ReportItem[];
}

const ACCENT_CHOICES = [
  { color: '#D95D24', label: 'टेराकोटा' },
  { color: '#146C53', label: 'बस्तर हरित' },
  { color: '#C2820A', label: 'कोसा स्वर्ण' },
  { color: '#3B4CCA', label: 'नील अम्बर' },
  { color: '#B91C1C', label: 'सिंदूरी लाल' },
];

const PERMISSION_ITEMS: Array<{ key: keyof UserPermissions; label: string }> = [
  { key: 'canViewGallery', label: 'गैलरी देखना' },
  { key: 'canUploadPhotos', label: 'फ़ोटो अपलोड' },
  { key: 'canUploadVideoAudio', label: 'वीडियो/ऑडियो' },
  { key: 'canPostFeed', label: 'पोस्ट व श्लोक' },
  { key: 'canUsePrivateVault', label: 'प्राइवेट वॉल्ट' },
  { key: 'canDownloadMedia', label: 'डाउनलोड' },
];

const BackgroundPresetThumb: React.FC<{ imageUrl?: string; fallbackGradient: string }> = ({
  imageUrl,
  fallbackGradient,
}) => {
  const resolved = useResolvedMediaUrl(imageUrl);
  return (
    <div
      className="h-20 rounded-xl mb-2 bg-cover bg-center border border-black/5"
      style={resolved ? { backgroundImage: `url(${resolved})` } : { background: fallbackGradient }}
    />
  );
};

export const AdminPanelView: React.FC<AdminPanelViewProps> = ({
  currentProfile,
  appSettings,
  onSettingsUpdated,
  onDataMutated,
  onOpenComposer,
  onGalleryCleared,
}) => {
  const [tab, setTab] = useState<
    'overview' | 'admissions' | 'members' | 'moderation' | 'studio' | 'logs'
  >('overview');

  const [admissions, setAdmissions] = useState<AdmissionRequestItem[]>([]);
  const [admissionCategory, setAdmissionCategory] = useState<'pending' | 'approved' | 'rejected'>('pending');
  const [users, setUsers] = useState<UserPublic[]>([]);
  const [pendingPosts, setPendingPosts] = useState<PostItem[]>([]);
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [pendingLinks, setPendingLinks] = useState<LinkMemoryItem[]>([]);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [securityLogs, setSecurityLogs] = useState<SecurityLogItem[]>([]);
  const [permDrafts, setPermDrafts] = useState<Record<string, UserPermissions>>({});

  const [settingsDraft, setSettingsDraft] = useState<AppSettings>(appSettings);
  const [savingSettings, setSavingSettings] = useState(false);
  const [uploadingBg, setUploadingBg] = useState(false);

  // Member & admission search/filter & per-user inline controls
  const [memberSearch, setMemberSearch] = useState('');
  const [memberFilter, setMemberFilter] = useState<'all' | 'approved' | 'pending' | 'blocked'>('all');
  const [blockingUid, setBlockingUid] = useState<string | null>(null);
  const [blockReasonInput, setBlockReasonInput] = useState('');
  const [resettingUid, setResettingUid] = useState<string | null>(null);
  const [newUserPassword, setNewUserPassword] = useState('');
  const [confirmDeleteUid, setConfirmDeleteUid] = useState<string | null>(null);

  // Admitter Credentials update
  const [admDisplayName, setAdmDisplayName] = useState(currentProfile.displayName || '');
  const [admMobile, setAdmMobile] = useState(currentProfile.mobile || '');
  const [admNewPassword, setAdmNewPassword] = useState('');
  const [savingCreds, setSavingCreds] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    setSettingsDraft(appSettings);
  }, [appSettings]);

  const showNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(''), 3500);
  };

  const handleExportBackup = () => {
    try {
      const safeUsers = users.map((u) => ({
        uid: u.uid,
        displayName: u.displayName,
        username: u.username,
        mobile: u.mobile,
        role: u.role,
        city: u.city,
        isApproved: u.isApproved,
        isBlocked: u.isBlocked,
        permissions: u.permissions,
        createdAtMs: u.createdAtMs,
      }));
      const snapshot = {
        app: 'HAMAR-SURTA',
        exportedAt: new Date().toISOString(),
        counts: {
          users: safeUsers.length,
          admissions: admissions.length,
          posts: posts.length,
          pendingPosts: pendingPosts.length,
          pendingLinks: pendingLinks.length,
          reports: reports.length,
        },
        appSettings: settingsDraft,
        users: safeUsers,
        admissionRequests: admissions,
        posts,
        pendingPosts,
        pendingLinks,
        reports,
      };
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const stamp = new Date().toISOString().slice(0, 10);
      const a = document.createElement('a');
      a.href = url;
      a.download = `hamar-surta-backup-${stamp}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showNotice('सुरक्षित JSON डेटा बैकअप डाउनलोड हो गया!');
    } catch {
      setError('बैकअप फ़ाइल तैयार करने में समस्या आई।');
    }
  };

  const loadAdminData = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch<DashboardResponse>('/api/admitter/dashboard');
      setAdmissions(
        [...(data.admissionRequests || [])].sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0))
      );
      setUsers(data.users || []);
      setPendingPosts(data.pendingPosts || []);
      setPosts(data.posts || []);
      setPendingLinks(data.pendingLinks || []);
      setReports(data.reports || []);
      setSecurityLogs(data.securityLogs || []);
      if (data.appSettings) {
        setSettingsDraft(data.appSettings);
        onSettingsUpdated(data.appSettings);
      }
      if (data.admitter) {
        setAdmDisplayName(data.admitter.displayName || '');
        setAdmMobile(data.admitter.mobile || '');
      }

      const nextDrafts: Record<string, UserPermissions> = {};
      (data.users || []).forEach((u) => {
        nextDrafts[u.uid] = u.isApproved
          ? normalizePermissions(u.permissions, DEFAULT_USER_PERMISSIONS)
          : { ...DEFAULT_USER_PERMISSIONS };
      });
      (data.admissionRequests || []).forEach((r) => {
        if (!nextDrafts[r.uid]) {
          nextDrafts[r.uid] =
            r.status === 'approved'
              ? normalizePermissions(r.permissions, DEFAULT_USER_PERMISSIONS)
              : { ...DEFAULT_USER_PERMISSIONS };
        }
      });
      setPermDrafts(nextDrafts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'एडमिटर नियंत्रण केंद्र लोड नहीं हो सका।');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAdminData();
  }, []);

  // Real-time live admission request updates from any device without page refresh
  useEffect(() => {
    const onAdmissionSync = (ev: Event) => {
      const detail = (ev as CustomEvent<{
        items?: AdmissionRequestItem[];
        newPendingNames?: string[];
      }>).detail;
      if (!detail?.items) return;
      const incomingItems = detail.items;
      setAdmissions((prev) => {
        const prevMap = new Map(prev.map((p) => [p.uid, p]));
        const seen = new Set<string>();
        const merged: AdmissionRequestItem[] = [];
        for (const item of incomingItems) {
          if (seen.has(item.uid)) continue;
          seen.add(item.uid);
          const existing = prevMap.get(item.uid);
          merged.push({
            ...item,
            mobile: item.mobile || existing?.mobile || '',
            permissions: existing?.permissions || item.permissions,
          });
        }
        return merged.sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));
      });
      if (detail.newPendingNames && detail.newPendingNames.length > 0) {
        showNotice(`नया एडमिशन अनुरोध आया: ${detail.newPendingNames.join(', ')}`);
      }
    };
    window.addEventListener('hs:admission-sync', onAdmissionSync);
    return () => window.removeEventListener('hs:admission-sync', onAdmissionSync);
  }, []);

  const updatePermDraft = (uid: string, key: keyof UserPermissions, value: boolean) => {
    setPermDrafts((prev) => ({
      ...prev,
      [uid]: {
        ...(prev[uid] || DEFAULT_USER_PERMISSIONS),
        [key]: value,
      },
    }));
  };

  const applyPermPreset = (uid: string, preset: 'view_only' | 'full_creator') => {
    const next =
      preset === 'view_only' ? { ...VIEW_ONLY_USER_PERMISSIONS } : { ...DEFAULT_USER_PERMISSIONS };
    setPermDrafts((prev) => ({ ...prev, [uid]: next }));
  };

  const patchSettings = async (patch: Partial<AppSettings>, successMsg?: string) => {
    setError('');
    setSavingSettings(true);
    try {
      const res = await apiFetch<{ appSettings: AppSettings }>('/api/admitter/settings', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setSettingsDraft(res.appSettings);
      onSettingsUpdated(res.appSettings);
      showNotice(successMsg || 'सेटिंग्स लाइव सहेजी गईं!');
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'सेटिंग्स अपडेट नहीं हो सकीं।');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleUploadCustomBackground = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const check = validateMediaFileForType('photo', file);
    if (!check.ok) {
      e.target.value = '';
      setError(check.error);
      return;
    }
    setError('');
    setUploadingBg(true);
    try {
      const res = await uploadAdmitterBackground(file);
      setSettingsDraft(res.appSettings);
      onSettingsUpdated(res.appSettings);
      showNotice('कस्टम बैकग्राउंड लाइव लागू हो गया!');
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'बैकग्राउंड अपलोड नहीं हो सका।');
    } finally {
      setUploadingBg(false);
      e.target.value = '';
    }
  };

  const handleUserApproval = async (
    uid: string,
    approve: boolean,
    customPerms?: UserPermissions
  ) => {
    setError('');
    const chosen = customPerms || permDrafts[uid] || DEFAULT_USER_PERMISSIONS;
    const finalPerms =
      approve && !chosen.canViewGallery
        ? { ...DEFAULT_USER_PERMISSIONS, ...chosen, canViewGallery: true }
        : chosen;
    try {
      await apiFetch('/api/admitter/approve-user', {
        method: 'POST',
        body: JSON.stringify({
          uid,
          approve,
          permissions: finalPerms,
        }),
      });
      showNotice(approve ? 'सदस्य एडमिट व अनुमतियां लाइव अपडेट की गईं।' : 'एडमिशन अनुमति रोकी गई।');
      await loadAdminData();
      onDataMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'एडमिशन अपडेट नहीं हो सका।');
    }
  };

  const handleBlockAction = async (u: UserPublic, block: boolean, reason = '') => {
    setError('');
    try {
      await apiFetch('/api/admitter/block-user', {
        method: 'POST',
        body: JSON.stringify({ uid: u.uid, isBlocked: block, reason }),
      });
      setBlockingUid(null);
      setBlockReasonInput('');
      showNotice(
        block
          ? `${u.displayName} को तुरंत ब्लॉक किया गया — अब वे ऐप नहीं चला सकेंगे।`
          : `${u.displayName} को अनब्लॉक किया गया — वे तुरंत पुनः लॉगिन कर सकते हैं।`
      );
      await loadAdminData();
      onDataMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ब्लॉक स्थिति नहीं बदली जा सकी।');
    }
  };

  const handleResetMemberPassword = async (uid: string) => {
    setError('');
    if (newUserPassword.length < 6) {
      setError('नया पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।');
      return;
    }
    try {
      await apiFetch('/api/admitter/reset-user-password', {
        method: 'POST',
        body: JSON.stringify({ uid, newPassword: newUserPassword }),
      });
      setResettingUid(null);
      setNewUserPassword('');
      showNotice('सदस्य का पासवर्ड सफलतापूर्वक रीसेट किया गया।');
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'पासवर्ड रीसेट नहीं हो सका।');
    }
  };

  const handleDeleteMember = async (uid: string) => {
    setError('');
    try {
      await apiFetch(`/api/admitter/users/${uid}`, { method: 'DELETE' });
      setConfirmDeleteUid(null);
      showNotice('सदस्य खाता स्थायी रूप से हटाया गया।');
      await loadAdminData();
      onDataMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'सदस्य हटाया नहीं जा सका।');
    }
  };

  const handleApprovePost = async (
    postId: string,
    status: 'active' | 'removed',
    isFeatured?: boolean
  ) => {
    setError('');
    try {
      await apiFetch('/api/admitter/approve-post', {
        method: 'POST',
        body: JSON.stringify({ postId, status, isFeatured }),
      });
      showNotice('पोस्ट स्थिति लाइव अपडेट की गई।');
      await loadAdminData();
      onDataMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'पोस्ट अपडेट नहीं हो सकी।');
    }
  };

  const deletePostPermanently = async (postId: string) => {
    setError('');
    try {
      await apiFetch(`/api/posts/${postId}`, { method: 'DELETE' });
      showNotice('पोस्ट स्थायी रूप से हटाई गई।');
      await loadAdminData();
      onDataMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'पोस्ट डिलीट नहीं हो सकी।');
    }
  };

  const handleApproveLink = async (linkId: string, approve: boolean) => {
    setError('');
    try {
      await apiFetch('/api/admitter/approve-link', {
        method: 'POST',
        body: JSON.stringify({ linkId, approve }),
      });
      showNotice('लिंक स्थिति अपडेट की गई।');
      await loadAdminData();
      onDataMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'लिंक अपडेट नहीं हो सका।');
    }
  };

  const handleResolveReport = async (
    rep: ReportItem,
    status: 'resolved' | 'dismissed',
    removeTarget: boolean
  ) => {
    setError('');
    try {
      await apiFetch('/api/admitter/resolve-report', {
        method: 'POST',
        body: JSON.stringify({ reportId: rep.id, status, removeTarget }),
      });
      showNotice('रिपोर्ट हल की गई।');
      await loadAdminData();
      onDataMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'रिपोर्ट हल नहीं हो सकी।');
    }
  };

  const handleSaveAdmitterCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSavingCreds(true);
    try {
      await apiFetch('/api/admitter/credentials', {
        method: 'POST',
        body: JSON.stringify({
          displayName: admDisplayName.trim(),
          mobile: admMobile.trim(),
          password: admNewPassword || undefined,
        }),
      });
      setAdmNewPassword('');
      showNotice('एडमिटर विवरण व सुरक्षा सेटिंग सहेजी गई।');
      await loadAdminData();
      onDataMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'विवरण अपडेट नहीं हो सका।');
    } finally {
      setSavingCreds(false);
    }
  };

  const dedupedAdmissions = useMemo(() => {
    const seen = new Set<string>();
    return admissions.filter((a) => {
      if (!a.uid || seen.has(a.uid)) return false;
      seen.add(a.uid);
      return true;
    });
  }, [admissions]);
  const pendingAdmissions = useMemo(() => dedupedAdmissions.filter((a) => a.status === 'pending'), [dedupedAdmissions]);
  const approvedAdmissions = useMemo(() => dedupedAdmissions.filter((a) => a.status === 'approved'), [dedupedAdmissions]);
  const rejectedAdmissions = useMemo(() => dedupedAdmissions.filter((a) => a.status === 'rejected'), [dedupedAdmissions]);
  const visibleAdmissions =
    admissionCategory === 'pending'
      ? pendingAdmissions
      : admissionCategory === 'approved'
        ? approvedAdmissions
        : rejectedAdmissions;

  const pendingAdmissionsCount = pendingAdmissions.length;
  const pendingItemsCount = pendingPosts.length + pendingLinks.length;
  const openReportsCount = reports.filter((r) => r.status === 'open').length;
  const memberUsers = useMemo(() => users.filter((u) => u.role !== 'admitter'), [users]);
  const admittedUsersCount = memberUsers.filter((u) => u.isApproved && !u.isBlocked).length;
  const blockedUsersCount = memberUsers.filter((u) => u.isBlocked).length;

  const storageStats = useMemo(() => {
    let photos = 0;
    let videos = 0;
    let audios = 0;
    let texts = 0;
    let cloudItems = 0;
    let photoBytes = 0;
    let videoBytes = 0;
    let audioBytes = 0;
    for (const p of posts) {
      if (p.status === 'removed') continue;
      const sz = Number(p.fileSizeBytes) || 0;
      if (p.isCloudGallery) cloudItems += 1;
      if (p.mediaType === 'photo') {
        photos += 1;
        photoBytes += sz;
      } else if (p.mediaType === 'video') {
        videos += 1;
        videoBytes += sz;
      } else if (p.mediaType === 'audio') {
        audios += 1;
        audioBytes += sz;
      } else {
        texts += 1;
      }
    }
    return {
      totalPosts: photos + videos + audios + texts,
      photos,
      videos,
      audios,
      texts,
      cloudItems,
      totalBytes: photoBytes + videoBytes + audioBytes,
      photoBytes,
      videoBytes,
      audioBytes,
    };
  }, [posts]);

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    return memberUsers.filter((u) => {
      if (memberFilter === 'approved' && (!u.isApproved || u.isBlocked)) return false;
      if (memberFilter === 'pending' && (u.isApproved || u.isBlocked)) return false;
      if (memberFilter === 'blocked' && !u.isBlocked) return false;
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        (u.mobile || '').includes(q) ||
        u.city.toLowerCase().includes(q)
      );
    });
  }, [memberUsers, memberSearch, memberFilter]);

  return (
    <div className="space-y-5">
      {/* Control Studio Header & Navigation */}
      <div className="bg-white/92 dark:bg-[#171A21]/92 backdrop-blur-md border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#D95D24] to-[#146C53] text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-bold">एडमिटर सुरक्षा व नियंत्रण स्टूडियो</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                प्रत्येक नियंत्रण अलग-अलग खंड में — तुरंत ब्लॉक/अनब्लॉक, एडमिशन, बैकग्राउंड व लाइव सुरक्षा।
              </p>
            </div>
          </div>

          {onOpenComposer && (
            <button
              type="button"
              onClick={() => onOpenComposer('text')}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#D95D24] to-[#E87A2B] text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 hover:opacity-95"
            >
              <Sparkles className="w-3.5 h-3.5" />
              नया श्लोक / पोस्ट
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={() => setTab('admissions')}
            className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#11141B] border border-slate-200/70 dark:border-slate-800 text-left hover:border-[#D95D24]/60 transition-colors"
          >
            <p className="text-xs text-slate-500">लंबित एडमिशन</p>
            <p className="text-2xl font-bold tabular-nums text-[#D95D24] mt-1">
              {pendingAdmissionsCount}
            </p>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('members');
              setMemberFilter('approved');
            }}
            className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#11141B] border border-slate-200/70 dark:border-slate-800 text-left hover:border-[#146C53]/60 transition-colors"
          >
            <p className="text-xs text-slate-500">सक्रिय सदस्य</p>
            <p className="text-2xl font-bold tabular-nums text-[#146C53] mt-1">
              {admittedUsersCount}
            </p>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('members');
              setMemberFilter('blocked');
            }}
            className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#11141B] border border-slate-200/70 dark:border-slate-800 text-left hover:border-red-500/60 transition-colors"
          >
            <p className="text-xs text-slate-500">ब्लॉक किए गए</p>
            <p className="text-2xl font-bold tabular-nums text-red-600 mt-1">
              {blockedUsersCount}
            </p>
          </button>
          <button
            type="button"
            onClick={() => setTab('moderation')}
            className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#11141B] border border-slate-200/70 dark:border-slate-800 text-left hover:border-amber-500/60 transition-colors"
          >
            <p className="text-xs text-slate-500">लंबित पोस्ट / रिपोर्ट</p>
            <p className="text-2xl font-bold tabular-nums text-amber-600 mt-1">
              {pendingItemsCount + openReportsCount}
            </p>
          </button>
        </div>

        {/* Distinct Segmented Control Tabs (2x3 Grid so all 6 controls are visible without clipping) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 p-1.5 bg-slate-100 dark:bg-slate-800/80 rounded-xl">
          {[
            { id: 'overview' as const, label: 'नियंत्रण केंद्र', icon: Sliders },
            { id: 'admissions' as const, label: `एडमिशन (${pendingAdmissionsCount})`, icon: UserCheck },
            { id: 'members' as const, label: `सदस्य व ब्लॉक (${memberUsers.length})`, icon: Users },
            { id: 'moderation' as const, label: `पोस्ट व रिपोर्ट (${pendingItemsCount + openReportsCount})`, icon: FileText },
            { id: 'studio' as const, label: 'बैकग्राउंड व सेटिंग्स', icon: Palette },
            { id: 'logs' as const, label: 'सुरक्षा लॉग', icon: Activity },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`min-h-[40px] px-2.5 py-1.5 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                  tab === t.id
                    ? 'bg-white dark:bg-[#171A21] text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {notice && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200 text-xs font-medium flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="bg-white/90 dark:bg-[#171A21]/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center text-sm text-slate-500">
          एडमिटर नियंत्रण केंद्र लोड हो रहा है...
        </div>
      ) : tab === 'overview' ? (
        /* SECTION 1: OVERVIEW & QUICK SECURITY SWITCHES */
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="bg-white/92 dark:bg-[#171A21]/92 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex items-center justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-bold flex items-center gap-1.5">
                  <Lock className="w-4 h-4 text-red-600" />
                  ऐप मेंटेनेंस लॉक
                </p>
                <p className="text-xs text-slate-500">
                  चालू करने पर सभी सदस्यों के लिए ऐप लाइव बंद हो जाएगा (केवल एडमिटर प्रवेश)।
                </p>
              </div>
              <button
                type="button"
                disabled={savingSettings}
                onClick={() =>
                  patchSettings(
                    { maintenanceMode: !settingsDraft.maintenanceMode },
                    !settingsDraft.maintenanceMode
                      ? 'ऐप मेंटेनेंस लॉक लाइव चालू किया गया।'
                      : 'ऐप सभी सदस्यों के लिए पुनः खोल दिया गया।'
                  )
                }
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 ${
                  settingsDraft.maintenanceMode
                    ? 'bg-red-600 text-white'
                    : 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                {settingsDraft.maintenanceMode ? 'लॉक चालू (बंद करें)' : 'चालू करें'}
              </button>
            </div>

            <div className="bg-white/92 dark:bg-[#171A21]/92 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex items-center justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-bold flex items-center gap-1.5">
                  <UserPlus className="w-4 h-4 text-[#146C53]" />
                  नया साइन-अप व एडमिशन अनुरोध
                </p>
                <p className="text-xs text-slate-500">
                  नए उपयोगकर्ता अपनी आईडी बनाकर एडमिशन रिक्वेस्ट भेज सकते हैं।
                </p>
              </div>
              <button
                type="button"
                disabled={savingSettings}
                onClick={() =>
                  patchSettings({ allowRegistrations: !settingsDraft.allowRegistrations })
                }
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 ${
                  settingsDraft.allowRegistrations
                    ? 'bg-[#146C53] text-white'
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {settingsDraft.allowRegistrations ? 'खुला है' : 'बंद है'}
              </button>
            </div>

            <div className="bg-white/92 dark:bg-[#171A21]/92 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex items-center justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-bold flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-amber-600" />
                  पोस्ट पूर्व-अनुमोदन (Approval)
                </p>
                <p className="text-xs text-slate-500">
                  सदस्यों की नई पोस्ट लाइव दिखने से पहले एडमिटर की स्वीकृति जरूरी रहे।
                </p>
              </div>
              <button
                type="button"
                disabled={savingSettings}
                onClick={() =>
                  patchSettings({ requirePostApproval: !settingsDraft.requirePostApproval })
                }
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 ${
                  settingsDraft.requirePostApproval
                    ? 'bg-[#D95D24] text-white'
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {settingsDraft.requirePostApproval ? 'अनुमोदन आवश्यक' : 'सीधे लाइव'}
              </button>
            </div>

            <div className="bg-white/92 dark:bg-[#171A21]/92 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex items-center justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-bold flex items-center gap-1.5">
                  <Download className="w-4 h-4 text-[#146C53]" />
                  सदस्य मीडिया डाउनलोड
                </p>
                <p className="text-xs text-slate-500">
                  बंद करने पर कोई भी सदस्य फ़ोटो या वीडियो डाउनलोड नहीं कर सकेगा।
                </p>
              </div>
              <button
                type="button"
                disabled={savingSettings}
                onClick={() =>
                  patchSettings({ allowMemberDownloads: !settingsDraft.allowMemberDownloads })
                }
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 ${
                  settingsDraft.allowMemberDownloads
                    ? 'bg-[#146C53] text-white'
                    : 'bg-red-50 dark:bg-red-950/50 text-red-600 border border-red-200 dark:border-red-900'
                }`}
              >
                {settingsDraft.allowMemberDownloads ? 'डाउनलोड चालू' : 'डाउनलोड बंद'}
              </button>
            </div>
          </div>

          {/* Storage Usage & Media Breakdown Card */}
          <div className="bg-white/92 dark:bg-[#171A21]/92 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold flex items-center gap-2 text-slate-900 dark:text-white">
                  <HardDrive className="w-4 h-4 text-[#146C53]" />
                  स्टोरेज उपयोग व मीडिया सारांश
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  सक्रिय फ़ोटो, वीडियो/रील्स, ऑडियो और क्लाउड गैलरी की कुल स्थिति।
                </p>
              </div>
              <span className="px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 text-xs font-bold tabular-nums">
                कुल ट्रैक आकार: {formatBytes(storageStats.totalBytes)}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#11141B] border border-slate-200/70 dark:border-slate-800 space-y-1">
                <p className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
                  <ImageIcon className="w-3.5 h-3.5 text-[#D95D24]" />
                  फ़ोटो
                </p>
                <p className="text-lg font-bold tabular-nums">{storageStats.photos}</p>
                <p className="text-[11px] text-slate-400 tabular-nums">{formatBytes(storageStats.photoBytes)}</p>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#11141B] border border-slate-200/70 dark:border-slate-800 space-y-1">
                <p className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
                  <Video className="w-3.5 h-3.5 text-rose-500" />
                  वीडियो / Reels
                </p>
                <p className="text-lg font-bold tabular-nums">{storageStats.videos}</p>
                <p className="text-[11px] text-slate-400 tabular-nums">{formatBytes(storageStats.videoBytes)}</p>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#11141B] border border-slate-200/70 dark:border-slate-800 space-y-1">
                <p className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
                  <Music className="w-3.5 h-3.5 text-amber-600" />
                  ऑडियो / गीत
                </p>
                <p className="text-lg font-bold tabular-nums">{storageStats.audios}</p>
                <p className="text-[11px] text-slate-400 tabular-nums">{formatBytes(storageStats.audioBytes)}</p>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#11141B] border border-slate-200/70 dark:border-slate-800 space-y-1">
                <p className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
                  <Cloud className="w-3.5 h-3.5 text-[#146C53]" />
                  क्लाउड आइटम
                </p>
                <p className="text-lg font-bold tabular-nums">{storageStats.cloudItems}</p>
                <p className="text-[11px] text-slate-400 tabular-nums">टेक्स्ट/श्लोक: {storageStats.texts}</p>
              </div>
            </div>
          </div>

          <div className="bg-white/92 dark:bg-[#171A21]/92 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col gap-3.5">
            <div className="space-y-1.5 min-w-0">
              <h3 className="text-sm font-bold flex flex-wrap items-center gap-x-2 gap-y-1">
                <Palette className="w-4 h-4 text-[#D95D24] shrink-0" />
                <span>सक्रिय बैकग्राउंड व थीम:</span>
                <span className="text-[#D95D24]">
                  {BACKGROUND_PRESETS.find((b) => b.id === settingsDraft.backgroundPreset)?.label ||
                    settingsDraft.backgroundPreset}
                </span>
              </h3>
              <p className="text-xs text-slate-500">
                किसी भी बैकग्राउंड, रंग, स्वागत शीर्षक या घोषणा को बदलते ही सभी लॉगिन यूजर के स्क्रीन पर लाइव अपडेट दिखेगा।
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setTab('studio')}
                className="min-h-[40px] px-4 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold whitespace-nowrap"
              >
                बैकग्राउंड व सेटिंग्स खोलें
              </button>
              <button
                type="button"
                onClick={() => setTab('members')}
                className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold whitespace-nowrap"
              >
                सदस्य ब्लॉक / अनुमति प्रबंधित करें
              </button>
              <button
                type="button"
                onClick={handleExportBackup}
                data-testid="admin-backup-export-btn"
                className="min-h-[40px] px-4 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/75 dark:bg-emerald-950/35 text-emerald-800 dark:text-emerald-200 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                डेटा बैकअप डाउनलोड (JSON)
              </button>
              <button
                type="button"
                disabled={savingSettings}
                onClick={() => setShowClearConfirm(true)}
                className="min-h-[40px] px-4 rounded-xl border border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                एक क्लिक में गैलरी खाली करें
              </button>
              {settingsDraft.hideBundledSeeds && (
                <button
                  type="button"
                  disabled={savingSettings}
                  onClick={() => patchSettings({ hideBundledSeeds: false })}
                  className="min-h-[40px] px-4 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200 text-xs font-semibold whitespace-nowrap"
                >
                  डिफ़ॉल्ट 50 NSS फ़ोटो वापस दिखाएं
                </button>
              )}
            </div>
            {showClearConfirm && (
              <ConfirmDeleteModal
                title="पूरी गैलरी खाली करें?"
                itemLabel="सभी फ़ोटो, वीडियो, गाना/ऑडियो, स्टोरी और डिफ़ॉल्ट 50 NSS फ़ोटो हट जाएंगे।"
                isPermanent={true}
                requireDoubleConfirm={false}
                busy={savingSettings}
                onCancel={() => setShowClearConfirm(false)}
                onConfirm={async () => {
                  const res = await apiFetch<{
                    ok: boolean;
                    deletedPostsCount: number;
                    deletedStoriesCount: number;
                    appSettings: AppSettings;
                  }>('/api/admitter/clear-gallery', {
                    method: 'POST',
                    body: JSON.stringify({ includeTextPosts: false, includeStories: true }),
                  });
                  setShowClearConfirm(false);
                  setSettingsDraft(res.appSettings);
                  onSettingsUpdated(res.appSettings);
                  onGalleryCleared?.(res.appSettings, false);
                  onDataMutated();
                }}
              />
            )}
          </div>
        </div>
      ) : tab === 'admissions' ? (
        /* SECTION 2: ADMISSION QUEUE — 3 CATEGORIES (Pending / Approved / Rejected) */
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-1.5 p-1.5 bg-white/92 dark:bg-[#171A21]/92 border border-slate-200 dark:border-slate-800 rounded-2xl">
            {(
              [
                { id: 'pending' as const, label: `प्रतीक्षारत (${pendingAdmissions.length})`, activeClass: 'bg-[#D95D24] text-white' },
                { id: 'approved' as const, label: `स्वीकृत (${approvedAdmissions.length})`, activeClass: 'bg-[#146C53] text-white' },
                { id: 'rejected' as const, label: `अस्वीकृत (${rejectedAdmissions.length})`, activeClass: 'bg-red-600 text-white' },
              ]
            ).map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setAdmissionCategory(cat.id)}
                className={`min-h-[42px] px-2 py-1.5 rounded-xl text-xs font-semibold transition-all whitespace-nowrap ${
                  admissionCategory === cat.id
                    ? `${cat.activeClass} shadow-sm`
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="bg-white/92 dark:bg-[#171A21]/92 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
            {visibleAdmissions.length === 0 ? (
              <p className="p-8 text-center text-sm text-slate-500">
                {admissionCategory === 'pending'
                  ? 'अभी कोई प्रतीक्षारत अनुरोध नहीं है। दूसरे मोबाइल से नया अनुरोध आते ही यहाँ लाइव दिखेगा।'
                  : admissionCategory === 'approved'
                    ? 'अभी इस श्रेणी में कोई स्वीकृत अनुरोध नहीं है।'
                    : 'अभी इस श्रेणी में कोई अस्वीकृत या रोका गया अनुरोध नहीं है।'}
              </p>
            ) : (
              visibleAdmissions.map((req) => {
                const perms = permDrafts[req.uid] || normalizePermissions(req.permissions, DEFAULT_USER_PERMISSIONS);
                const statusLabel =
                  req.status === 'approved'
                    ? 'स्वीकृत (Approved)'
                    : req.status === 'rejected'
                      ? 'अस्वीकृत / रोका गया (Rejected)'
                      : 'प्रतीक्षारत (Pending)';
                const statusColor =
                  req.status === 'approved'
                    ? 'text-[#146C53] dark:text-emerald-400'
                    : req.status === 'rejected'
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-[#D95D24] dark:text-amber-400';

                return (
                  <div key={req.uid} className="p-4 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white">
                          {req.displayName}{' '}
                          <span className="text-xs text-slate-500 font-normal">
                            @{req.username} {req.mobile ? `· ${req.mobile}` : ''} · {req.city || 'छत्तीसगढ़'}
                          </span>
                        </p>
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{req.reason}</p>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                          <span className={`font-semibold ${statusColor}`}>स्थिति: {statusLabel}</span>
                          <span>ID: {req.uid.slice(0, 10)}</span>
                          <span>{formatHindiDateTime(req.updatedAtMs || req.createdAtMs)}</span>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => applyPermPreset(req.uid, 'view_only')}
                          className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          केवल दर्शक
                        </button>
                        <button
                          type="button"
                          onClick={() => applyPermPreset(req.uid, 'full_creator')}
                          className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          पूर्ण रचनाकार
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUserApproval(req.uid, true, perms)}
                          className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#146C53] text-white text-xs font-semibold flex items-center gap-1 hover:bg-[#0f5a44]"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          स्वीकार करें
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUserApproval(req.uid, false)}
                          className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1 hover:bg-red-50 dark:hover:bg-red-950/30"
                        >
                          <XCircle className="w-3.5 h-3.5 text-red-500" />
                          अस्वीकार करें
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                      {PERMISSION_ITEMS.map((pItem) => (
                        <label key={pItem.key} className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(perms[pItem.key])}
                            onChange={(e) => updatePermDraft(req.uid, pItem.key, e.target.checked)}
                            className="w-3.5 h-3.5 accent-[#146C53]"
                          />
                          <span>{pItem.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : tab === 'members' ? (
        /* SECTION 3: MEMBERS SECURITY, BLOCK/UNBLOCK, PERMISSIONS, PASSWORD RESET */
        <div className="space-y-4">
          <div className="bg-white/92 dark:bg-[#171A21]/92 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
              <input
                type="search"
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
                placeholder="नाम, @यूजरनेम, मोबाइल या शहर से सदस्य खोजें..."
                className="w-full min-h-[42px] pl-10 pr-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm"
              />
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl overflow-x-auto no-scrollbar">
              {[
                { id: 'all' as const, label: 'सभी' },
                { id: 'approved' as const, label: 'सक्रिय' },
                { id: 'pending' as const, label: 'लंबित' },
                { id: 'blocked' as const, label: 'ब्लॉक' },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setMemberFilter(f.id)}
                  className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap ${
                    memberFilter === f.id
                      ? 'bg-white dark:bg-[#171A21] text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white/92 dark:bg-[#171A21]/92 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
            {filteredMembers.length === 0 ? (
              <p className="p-8 text-center text-sm text-slate-500">
                इस श्रेणी में कोई सदस्य नहीं मिला।
              </p>
            ) : (
              filteredMembers.map((u) => {
                const perms = permDrafts[u.uid] || normalizePermissions(u.permissions, DEFAULT_USER_PERMISSIONS);
                const isBlockingThis = blockingUid === u.uid;
                const isResettingThis = resettingUid === u.uid;
                const isConfirmDelete = confirmDeleteUid === u.uid;

                return (
                  <div key={u.uid} className="p-4 space-y-3.5">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-sm font-bold truncate">{u.displayName}</p>
                          <span
                            className={`text-[11px] font-semibold ${
                              u.isBlocked
                                ? 'text-red-600'
                                : u.isApproved
                                  ? 'text-[#146C53] dark:text-emerald-400'
                                  : 'text-amber-600'
                            }`}
                          >
                            {u.isBlocked
                              ? '· ब्लॉक (ऐप बंद)'
                              : u.isApproved
                                ? '· एडमिटेड व सक्रिय'
                                : '· एडमिशन लंबित'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500">
                          @{u.username} · {u.mobile || 'मोबाइल नहीं'} · {u.city}
                        </p>
                        {u.isBlocked && u.blockedReason && (
                          <p className="text-xs text-red-600 dark:text-red-400">
                            ब्लॉक कारण: {u.blockedReason}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleUserApproval(u.uid, true, perms)}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#146C53] text-white text-xs font-semibold flex items-center gap-1"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {u.isApproved ? 'अनुमति सहेजें' : 'एडमिट करें'}
                        </button>

                        {u.isApproved && !u.isBlocked && (
                          <button
                            type="button"
                            onClick={() => handleUserApproval(u.uid, false)}
                            className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                          >
                            एडमिशन रोकें
                          </button>
                        )}

                        {u.isBlocked ? (
                          <button
                            type="button"
                            onClick={() => handleBlockAction(u, false)}
                            className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold flex items-center gap-1"
                          >
                            <Unlock className="w-3.5 h-3.5" />
                            अनब्लॉक करें (लॉगिन खोलें)
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setBlockingUid(isBlockingThis ? null : u.uid);
                              setBlockReasonInput('');
                              setResettingUid(null);
                              setConfirmDeleteUid(null);
                            }}
                            className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-600 border border-red-200 dark:border-red-900 text-xs font-semibold flex items-center gap-1"
                          >
                            <Ban className="w-3.5 h-3.5" />
                            ब्लॉक करें
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setResettingUid(isResettingThis ? null : u.uid);
                            setNewUserPassword('');
                            setBlockingUid(null);
                            setConfirmDeleteUid(null);
                          }}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          पासवर्ड रीसेट
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteUid(isConfirmDelete ? null : u.uid);
                            setBlockingUid(null);
                            setResettingUid(null);
                          }}
                          aria-label="खाता हटाएं"
                          className="min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-red-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Inline Block Confirmation with Reason */}
                    {isBlockingThis && (
                      <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 space-y-2.5">
                        <p className="text-xs font-semibold text-red-700 dark:text-red-300">
                          सुरक्षा ब्लॉक: ब्लॉक करते ही {u.displayName} का चालू सत्र तुरंत बंद हो जाएगा और वे अनब्लॉक किए बिना लॉगिन नहीं कर सकेंगे।
                        </p>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            value={blockReasonInput}
                            onChange={(e) => setBlockReasonInput(e.target.value)}
                            placeholder="ब्लॉक करने का कारण लिखें (वैकल्पिक)"
                            maxLength={240}
                            className="flex-1 min-h-[38px] px-3 rounded-xl border border-red-200 dark:border-red-800 bg-white dark:bg-[#11141B] text-xs"
                          />
                          <div className="flex gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleBlockAction(u, true, blockReasonInput)}
                              className="min-h-[38px] px-4 rounded-xl bg-red-600 text-white text-xs font-semibold"
                            >
                              तुरंत ब्लॉक सक्रिय करें
                            </button>
                            <button
                              type="button"
                              onClick={() => setBlockingUid(null)}
                              className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                            >
                              रद्द
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Inline Password Reset */}
                    {isResettingThis && (
                      <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                        <input
                          type="password"
                          value={newUserPassword}
                          onChange={(e) => setNewUserPassword(e.target.value)}
                          placeholder="नया पासवर्ड (कम से कम 6 अक्षर)"
                          minLength={6}
                          className="flex-1 min-h-[38px] px-3 rounded-xl border border-amber-200 dark:border-amber-800 bg-white dark:bg-[#11141B] text-xs"
                        />
                        <div className="flex gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleResetMemberPassword(u.uid)}
                            className="min-h-[38px] px-4 rounded-xl bg-[#D95D24] text-white text-xs font-semibold"
                          >
                            नया पासवर्ड सहेजें
                          </button>
                          <button
                            type="button"
                            onClick={() => setResettingUid(null)}
                            className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                          >
                            रद्द
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Inline Delete Confirmation */}
                    {isConfirmDelete && (
                      <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-red-700 dark:text-red-300">
                          क्या आप {u.displayName} (@{u.username}) का खाता स्थायी रूप से हटाना चाहते हैं?
                        </p>
                        <div className="flex gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleDeleteMember(u.uid)}
                            className="min-h-[36px] px-3.5 rounded-xl bg-red-600 text-white text-xs font-semibold"
                          >
                            हाँ, स्थायी हटाएं
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteUid(null)}
                            className="min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                          >
                            रद्द करें
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Granular 6 Permissions Grid */}
                    <div className="flex flex-wrap gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
                      {PERMISSION_ITEMS.map((pItem) => (
                        <label key={pItem.key} className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(perms[pItem.key])}
                            onChange={(e) => updatePermDraft(u.uid, pItem.key, e.target.checked)}
                            className="w-3.5 h-3.5 accent-[#146C53]"
                          />
                          <span>{pItem.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : tab === 'moderation' ? (
        /* SECTION 4: POSTS, LINKS & REPORTS MODERATION */
        <div className="space-y-4">
          <div className="bg-white/92 dark:bg-[#171A21]/92 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
            <div className="p-4 flex items-center justify-between">
              <h3 className="text-sm font-bold">स्वीकृति हेतु लंबित पोस्ट ({pendingPosts.length})</h3>
            </div>
            {pendingPosts.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">कोई लंबित पोस्ट नहीं है।</p>
            ) : (
              pendingPosts.map((p) => (
                <div key={p.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-semibold">
                      {p.authorName} · {p.mediaType.toUpperCase()} · {formatHindiDateTime(p.createdAtMs)}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                      {p.caption || '(बिना कैप्शन)'}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleApprovePost(p.id, 'active')}
                      className="min-h-[38px] px-3.5 rounded-xl bg-[#146C53] text-white text-xs font-semibold"
                    >
                      स्वीकृत करें
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApprovePost(p.id, 'removed')}
                      className="min-h-[38px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-red-600"
                    >
                      अस्वीकार करें
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="bg-white/92 dark:bg-[#171A21]/92 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
            <div className="p-4 flex items-center gap-2">
              <LinkIcon className="w-4 h-4 text-[#D95D24]" />
              <h3 className="text-sm font-bold">स्वीकृति हेतु लंबित लिंक ({pendingLinks.length})</h3>
            </div>
            {pendingLinks.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">कोई लंबित लिंक नहीं है।</p>
            ) : (
              pendingLinks.map((lnk) => (
                <div key={lnk.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm font-semibold truncate">{lnk.title}</p>
                    <p className="text-xs text-slate-500 truncate">
                      {lnk.ownerName} · {lnk.url}
                    </p>
                  </div>
                  <div className="flex gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleApproveLink(lnk.id, true)}
                      className="min-h-[38px] px-3.5 rounded-xl bg-[#146C53] text-white text-xs font-semibold"
                    >
                      स्वीकृत करें
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApproveLink(lnk.id, false)}
                      className="min-h-[38px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-red-600"
                    >
                      हटाएं
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="bg-white/92 dark:bg-[#171A21]/92 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
            <div className="p-4">
              <h3 className="text-sm font-bold">सभी पोस्ट व सांस्कृतिक संग्रह ({posts.length})</h3>
            </div>
            {posts.map((p) => (
              <div key={p.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold truncate">
                    {p.authorName} · {p.mediaType.toUpperCase()} ·{' '}
                    <span
                      className={
                        p.status === 'removed'
                          ? 'text-red-500'
                          : p.status === 'pending_approval'
                            ? 'text-amber-600'
                            : 'text-[#146C53]'
                      }
                    >
                      {p.status === 'removed'
                        ? 'हटाई गई'
                        : p.status === 'pending_approval'
                          ? 'स्वीकृति लंबित'
                          : 'सक्रिय'}
                    </span>
                  </p>
                  <p className="text-xs text-slate-500 truncate">{p.caption || '(बिना कैप्शन)'}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleApprovePost(p.id, 'active', !p.isFeatured)}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1"
                  >
                    <Star className={`w-3.5 h-3.5 ${p.isFeatured ? 'text-amber-500 fill-current' : ''}`} />
                    {p.isFeatured ? 'फीचर्ड' : 'फीचर करें'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApprovePost(p.id, p.status === 'active' ? 'removed' : 'active')}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                  >
                    {p.status === 'active' ? 'छिपाएं' : 'सक्रिय करें'}
                  </button>
                  <button
                    type="button"
                    onClick={() => deletePostPermanently(p.id)}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-red-600 text-white text-xs font-semibold flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    स्थायी हटाएं
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="bg-white/92 dark:bg-[#171A21]/92 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
            <div className="p-4 flex items-center gap-2">
              <Flag className="w-4 h-4 text-red-600" />
              <h3 className="text-sm font-bold">सदस्य रिपोर्ट ({reports.length})</h3>
            </div>
            {reports.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">कोई रिपोर्ट दर्ज नहीं है।</p>
            ) : (
              reports.map((rep) => (
                <div key={rep.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm font-semibold">
                      {rep.reporterName} · {rep.targetType} ({rep.targetId}) ·{' '}
                      <span className="text-xs text-amber-600">{rep.status}</span>
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400">कारण: {rep.reason}</p>
                  </div>
                  {rep.status === 'open' && (
                    <div className="flex flex-wrap gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleResolveReport(rep, 'resolved', true)}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-red-600 text-white text-xs font-semibold"
                      >
                        पोस्ट हटाएं व हल करें
                      </button>
                      <button
                        type="button"
                        onClick={() => handleResolveReport(rep, 'dismissed', false)}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                      >
                        खारिज करें
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      ) : tab === 'studio' ? (
        /* SECTION 5: LIVE BACKGROUND STUDIO, APP SETTINGS & ADMITTER CREDENTIALS */
        <div className="space-y-5">
          {/* Background Studio */}
          <div className="bg-white/92 dark:bg-[#171A21]/92 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold flex items-center gap-2">
                  <ImageIcon className="w-4 h-4 text-[#D95D24]" />
                  लाइव बैकग्राउंड स्टूडियो (सभी यूजर के लिए तुरंत बदलें)
                </h3>
                <p className="text-xs text-slate-500">
                  कोई भी सांस्कृतिक थीम या अपनी कस्टम तस्वीर चुनें — सहेजते ही पूरा ऐप व सभी खुले स्क्रीन लाइव बदल जाएंगे।
                </p>
              </div>
              <label className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 hover:opacity-90">
                <Upload className="w-3.5 h-3.5" />
                {uploadingBg ? 'अपलोड हो रहा है...' : 'कस्टम बैकग्राउंड अपलोड करें'}
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleUploadCustomBackground}
                  disabled={uploadingBg}
                  className="hidden"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {BACKGROUND_PRESETS.map((preset) => {
                const selected = settingsDraft.backgroundPreset === preset.id;
                const previewBg =
                  preset.id === 'custom_image' && settingsDraft.customBackgroundUrl
                    ? settingsDraft.customBackgroundUrl
                    : preset.imageUrl;

                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      setSettingsDraft((prev) => ({ ...prev, backgroundPreset: preset.id }))
                    }
                    className={`rounded-2xl border p-2 text-left transition-all ${
                      selected
                        ? 'border-[#D95D24] ring-2 ring-[#D95D24]/30 bg-amber-50/40 dark:bg-amber-950/20'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <BackgroundPresetThumb
                      imageUrl={previewBg}
                      fallbackGradient={preset.previewGradient}
                    />
                    <p className="text-xs font-bold truncate">{preset.label}</p>
                    <p className="text-[11px] text-slate-500 line-clamp-1">{preset.subtitle}</p>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
              <label className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between font-semibold">
                  <span>बैकग्राउंड धुंधलापन (Blur)</span>
                  <span className="tabular-nums text-[#D95D24]">{settingsDraft.backgroundBlur} px</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={24}
                  value={settingsDraft.backgroundBlur}
                  onChange={(e) =>
                    setSettingsDraft((prev) => ({
                      ...prev,
                      backgroundBlur: Number(e.target.value),
                    }))
                  }
                  className="w-full accent-[#D95D24]"
                />
              </label>

              <label className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between font-semibold">
                  <span>ओवरले पारदर्शिता (Overlay Clarity)</span>
                  <span className="tabular-nums text-[#146C53]">
                    {settingsDraft.backgroundOverlayOpacity}%
                  </span>
                </div>
                <input
                  type="range"
                  min={20}
                  max={95}
                  value={settingsDraft.backgroundOverlayOpacity}
                  onChange={(e) =>
                    setSettingsDraft((prev) => ({
                      ...prev,
                      backgroundOverlayOpacity: Number(e.target.value),
                    }))
                  }
                  className="w-full accent-[#146C53]"
                />
              </label>
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <p className="text-xs font-semibold">मुख्य ब्रांड एक्सेंट रंग (Accent Color)</p>
              <div className="flex flex-wrap gap-2">
                {ACCENT_CHOICES.map((c) => (
                  <button
                    key={c.color}
                    type="button"
                    onClick={() =>
                      setSettingsDraft((prev) => ({ ...prev, accentColor: c.color }))
                    }
                    className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                      settingsDraft.accentColor === c.color
                        ? 'border-slate-900 dark:border-white bg-slate-50 dark:bg-slate-800'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <span
                      className="w-3.5 h-3.5 rounded-full shrink-0"
                      style={{ backgroundColor: c.color }}
                    />
                    <span>{c.label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Cultural Content, Announcement & Access Governance Settings */}
          <div className="bg-white/92 dark:bg-[#171A21]/92 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
            <h3 className="text-base font-bold">ऐप पहचान, घोषणा व सुरक्षा नियम</h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <label className="space-y-1 text-xs font-medium">
                <span>स्वागत शीर्षक (Welcome Title)</span>
                <input
                  type="text"
                  value={settingsDraft.welcomeTitle}
                  onChange={(e) =>
                    setSettingsDraft((prev) => ({ ...prev, welcomeTitle: e.target.value }))
                  }
                  maxLength={120}
                  className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm"
                />
              </label>

              <label className="space-y-1 text-xs font-medium">
                <span>ऐप टैगलाइन (Tagline)</span>
                <input
                  type="text"
                  value={settingsDraft.appTagline}
                  onChange={(e) =>
                    setSettingsDraft((prev) => ({ ...prev, appTagline: e.target.value }))
                  }
                  maxLength={140}
                  className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm"
                />
              </label>
            </div>

            <div className="space-y-2">
              <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsDraft.announcementEnabled}
                  onChange={(e) =>
                    setSettingsDraft((prev) => ({
                      ...prev,
                      announcementEnabled: e.target.checked,
                    }))
                  }
                  className="w-4 h-4 accent-[#D95D24]"
                />
                <span>होम व लॉगिन पर एडमिटर लाइव संदेश (Announcement) दिखाएं</span>
              </label>
              <textarea
                rows={2}
                value={settingsDraft.announcementText}
                onChange={(e) =>
                  setSettingsDraft((prev) => ({ ...prev, announcementText: e.target.value }))
                }
                maxLength={300}
                className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm"
              />
            </div>

            <div className="space-y-2">
              <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer text-red-600 dark:text-red-400">
                <input
                  type="checkbox"
                  checked={settingsDraft.maintenanceMode}
                  onChange={(e) =>
                    setSettingsDraft((prev) => ({
                      ...prev,
                      maintenanceMode: e.target.checked,
                    }))
                  }
                  className="w-4 h-4 accent-red-600"
                />
                <span>ऐप मेंटेनेंस मोड (सभी सदस्यों का प्रवेश अस्थायी रूप से बंद रखें)</span>
              </label>
              <input
                type="text"
                value={settingsDraft.maintenanceMessage}
                onChange={(e) =>
                  setSettingsDraft((prev) => ({ ...prev, maintenanceMessage: e.target.value }))
                }
                maxLength={300}
                placeholder="मेंटेनेंस लॉक संदेश..."
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsDraft.showCulturalMeter}
                  onChange={(e) =>
                    setSettingsDraft((prev) => ({
                      ...prev,
                      showCulturalMeter: e.target.checked,
                    }))
                  }
                  className="w-4 h-4 accent-[#146C53]"
                />
                <span>साइडबार में संस्कृति व समुदाय मीटर दिखाएं</span>
              </label>

              <label className="flex items-center gap-2">
                <span>संस्कृति मीटर लक्ष्य (Goal):</span>
                <input
                  type="number"
                  min={20}
                  max={500}
                  value={settingsDraft.culturalMeterGoal}
                  onChange={(e) =>
                    setSettingsDraft((prev) => ({
                      ...prev,
                      culturalMeterGoal: Number(e.target.value) || 100,
                    }))
                  }
                  className="w-24 min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-xs tabular-nums"
                />
              </label>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                disabled={savingSettings}
                onClick={() =>
                  patchSettings(settingsDraft, 'बैकग्राउंड व सभी ऐप सेटिंग्स लाइव सहेजी गईं!')
                }
                className="min-h-[44px] px-6 rounded-xl bg-gradient-to-r from-[#D95D24] to-[#146C53] text-white text-sm font-semibold hover:opacity-95 disabled:opacity-60"
              >
                {savingSettings ? 'सहेजा जा रहा है...' : 'बैकग्राउंड व सेटिंग्स लाइव लागू करें'}
              </button>
            </div>
          </div>

          {/* Admitter Credentials Card */}
          <form
            onSubmit={handleSaveAdmitterCredentials}
            className="bg-white/92 dark:bg-[#171A21]/92 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4"
          >
            <h3 className="text-base font-bold flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#D95D24]" />
              एडमिटर सुरक्षा प्रोफ़ाइल व पासवर्ड बदलें
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                value={admDisplayName}
                onChange={(e) => setAdmDisplayName(e.target.value)}
                placeholder="एडमिटर का नाम"
                maxLength={80}
                className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm"
              />
              <input
                type="tel"
                value={admMobile}
                onChange={(e) => setAdmMobile(e.target.value)}
                placeholder="एडमिटर मोबाइल नंबर"
                className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm"
              />
              <input
                type="password"
                value={admNewPassword}
                onChange={(e) => setAdmNewPassword(e.target.value)}
                placeholder="नया पासवर्ड (बदलने हेतु)"
                className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={savingCreds}
              className="min-h-[42px] px-5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold"
            >
              {savingCreds ? 'अपडेट हो रहा है...' : 'एडमिटर सुरक्षा विवरण सहेजें'}
            </button>
          </form>
        </div>
      ) : (
        /* SECTION 6: SECURITY AUDIT LOG */
        <div className="bg-white/92 dark:bg-[#171A21]/92 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
          {securityLogs.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500">
              अभी कोई सुरक्षा गतिविधि लॉग दर्ज नहीं है।
            </p>
          ) : (
            securityLogs.map((log) => (
              <div key={log.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="min-w-0 space-y-0.5">
                  <p className="text-sm font-semibold">
                    {log.targetLabel}{' '}
                    <span className="text-xs font-normal text-slate-500">· {log.action}</span>
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400">{log.details}</p>
                </div>
                <div className="text-[11px] text-slate-500 shrink-0">
                  {log.actorName} · {formatHindiDateTime(log.createdAtMs)}
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
