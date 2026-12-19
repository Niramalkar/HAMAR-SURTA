import React, { useMemo, useState } from 'react';
import type { PostItem, UserPublic } from '../types';
import { PostCard } from './PostCard';
import { ResolvedImg } from './ResolvedMedia';
import { Sparkles, Music, Calendar, Palette, UserCheck, BookOpen, Gauge } from 'lucide-react';

interface ChhattisgarhHubViewProps {
  posts: PostItem[];
  users: UserPublic[];
  currentProfile: UserPublic | null;
  isAdmin: boolean;
  playingAudioId?: string | null;
  onPlayAudio: (post: PostItem) => void;
  onOpenUserProfile: (uid: string) => void;
  onPostDeleted: (postId: string) => void;
  onOpenComposer: () => void;
  onHashtagClick: (tag: string) => void;
  onRequireAuth: () => void;
  onOpenQr?: (post: PostItem) => void;
}

const CG_TABS = ['सभी', 'श्लोक अउ दोहा', 'संस्कृति', 'त्योहार', 'लोकगीत', 'कलाकार', 'छत्तीसगढ़ी बोली'];

const SHLOK_COLLECTION = [
  {
    verse: 'अन्नदाता माटी हमर, हरियर धान सिंगार।\nजय जोहार सब संगवारी, छत्तीसगढ़ हमर दुलार॥',
    meaning: 'छत्तीसगढ़ की उपजाऊ धरती (धान का कटोरा), किसानों का श्रम और आपसी स्नेह हमारी सबसे बड़ी पहचान है।',
    tag: 'माटी वंदना',
  },
  {
    verse: 'सुआ ददरिया करमा गावैं, मांदर बाजे संग।\nबस्तर ले सरगुजा तलक, एक संस्कृति एक रंग॥',
    meaning: 'सुआ, ददरिया और करमा की धुनों के साथ बस्तर से सरगुजा तक छत्तीसगढ़ की लोक-संस्कृति एक सूत्र में बंधी है।',
    tag: 'लोक एकता',
  },
  {
    verse: 'परोपकाराय फलन्ति वृक्षाः, परोपकाराय वहन्ति नद्यः।\nहमर छत्तीसगढ़ म सेवा अउ अतिथि सत्कार ही धर्म हे॥',
    meaning: 'जैसे वृक्ष व नदियाँ दूसरों के हित के लिए होती हैं, वैसे ही छत्तीसगढ़ की संस्कृति में निस्वार्थ सेवा व अतिथि सत्कार सर्वोपरि है।',
    tag: 'संस्कृति श्लोक',
  },
];

const FESTIVALS = [
  {
    name: 'हरेली तिहार',
    season: 'सावन अमावस्या',
    detail: 'खेती-किसानी, नागर पूजा, अउ गेड़ी दौड़ के हरियाली पर्व।',
  },
  {
    name: 'तीजा अउ पोरा',
    season: 'भादो मास',
    detail: 'बैल सजावट, ठेठरी-खुरमी अउ मायके के मिलन के पावन त्योहार।',
  },
  {
    name: 'बस्तर दशहरा व राउत नाचा',
    season: 'अश्विन - कार्तिक',
    detail: 'विश्व प्रसिद्ध 75 दिवसीय बस्तर दशहरा, मड़ई मेला अउ राउत नाचा।',
  },
  {
    name: 'छेरछेरा पुन्नी',
    season: 'पौष पूर्णिमा',
    detail: 'धान दान, लोकमंच अउ भाईचारे के अमर परंपरा।',
  },
];

export const ChhattisgarhHubView: React.FC<ChhattisgarhHubViewProps> = ({
  posts,
  users,
  currentProfile,
  isAdmin,
  playingAudioId,
  onPlayAudio,
  onOpenUserProfile,
  onPostDeleted,
  onOpenComposer,
  onHashtagClick,
  onRequireAuth,
  onOpenQr,
}) => {
  const [activeCat, setActiveCat] = useState('सभी');

  const cgPosts = useMemo(() => {
    return posts.filter((p) => {
      if (activeCat === 'सभी') {
        return p.chhattisgarhCategory !== 'सामान्य' || p.isFeatured;
      }
      return p.chhattisgarhCategory === activeCat;
    });
  }, [posts, activeCat]);

  const localArtists = useMemo(() => {
    return users.filter((u) => u.isArtist && !u.isBlocked);
  }, [users]);

  const meterStats = useMemo(() => {
    const totalPhotos = posts.filter((p) => p.mediaType === 'photo').length;
    const shlokCount = posts.filter((p) => p.chhattisgarhCategory === 'श्लोक अउ दोहा').length + SHLOK_COLLECTION.length;
    const culturalPosts = posts.filter((p) => p.chhattisgarhCategory !== 'सामान्य').length;
    const admittedCreators = users.filter((u) => u.isApproved && !u.isBlocked).length;
    const totalEngagement = posts.reduce((acc, p) => acc + p.likesCount + p.commentsCount + p.sharesCount, 0);
    const cultureReachPct = Math.min(100, Math.max(18, culturalPosts * 12 + totalEngagement * 2));
    return {
      totalPhotos,
      shlokCount,
      culturalPosts,
      admittedCreators,
      totalEngagement,
      cultureReachPct,
    };
  }, [posts, users]);

  return (
    <div className="space-y-6">
      {/* Hero Banner */}
      <div className="relative rounded-3xl overflow-hidden bg-slate-900 text-white">
        <ResolvedImg
          src="./src/assets/images/cg_chitrakote_falls_1797066204959.jpg"
          alt="छत्तीसगढ़ की संस्कृति और प्रकृति"
          referrerPolicy="no-referrer"
          className="w-full h-56 sm:h-64 object-cover opacity-75"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-transparent p-6 flex flex-col justify-end space-y-2">
          <p className="text-xs font-semibold text-amber-300">
            छत्तीसगढ़ विशेष · श्लोक अउ दोहा · संस्कृति · लोकगीत · कलाकार
          </p>
          <h2 className="text-2xl sm:text-3xl font-bold [text-wrap:balance]">
            हमर छत्तीसगढ़: माटी, मान अउ लोक सुरता
          </h2>
          <div className="flex flex-wrap gap-2.5 pt-2">
            <button
              type="button"
              onClick={onOpenComposer}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-gradient-to-r from-[#D95D24] to-[#E87A2B] text-white text-xs font-semibold flex items-center gap-1.5 hover:opacity-95"
            >
              <Sparkles className="w-4 h-4" />
              छत्तीसगढ़ी श्लोक / पोस्ट लिखें
            </button>
          </div>
        </div>
      </div>

      {/* Cultural & Community Meter */}
      <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Gauge className="w-5 h-5 text-[#D95D24]" />
            <h3 className="text-base font-bold">सांस्कृतिक जुड़ाव एवं समुदाय मीटर</h3>
          </div>
          <span className="text-xs font-semibold text-[#146C53] dark:text-emerald-400 tabular-nums">
            सक्रियता स्तर {meterStats.cultureReachPct}%
          </span>
        </div>

        <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#D95D24] via-[#E87A2B] to-[#146C53] transition-all duration-500"
            style={{ width: `${meterStats.cultureReachPct}%` }}
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#11141B] border border-slate-200/70 dark:border-slate-800">
            <p className="text-xs text-slate-500">साझा फ़ोटो</p>
            <p className="text-xl font-bold tabular-nums mt-0.5">{meterStats.totalPhotos}</p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#11141B] border border-slate-200/70 dark:border-slate-800">
            <p className="text-xs text-slate-500">श्लोक व दोहा</p>
            <p className="text-xl font-bold tabular-nums mt-0.5">{meterStats.shlokCount}</p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#11141B] border border-slate-200/70 dark:border-slate-800">
            <p className="text-xs text-slate-500">स्वीकृत रचनाकार</p>
            <p className="text-xl font-bold tabular-nums mt-0.5">{meterStats.admittedCreators}</p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#11141B] border border-slate-200/70 dark:border-slate-800">
            <p className="text-xs text-slate-500">संस्कृति जुड़ाव</p>
            <p className="text-xl font-bold tabular-nums mt-0.5">{meterStats.totalEngagement}</p>
          </div>
        </div>
      </div>

      {/* Chhattisgarhi Shlok & Doha Collection */}
      <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-[#146C53]" />
            <h3 className="text-base font-bold">छत्तीसगढ़ी श्लोक अउ संस्कार दोहा</h3>
          </div>
          <span className="text-xs text-slate-500">संस्कृति से जुड़ाव</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {SHLOK_COLLECTION.map((item) => (
            <div
              key={item.tag}
              className="p-4 rounded-2xl bg-amber-50/60 dark:bg-[#11141B] border border-amber-200/70 dark:border-slate-800 space-y-2.5 flex flex-col justify-between"
            >
              <div className="space-y-2">
                <span className="text-[11px] font-semibold text-[#D95D24] dark:text-[#F59E0B]">
                  {item.tag}
                </span>
                <p className="text-sm font-semibold text-slate-900 dark:text-white whitespace-pre-line leading-relaxed">
                  {item.verse}
                </p>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 pt-2 border-t border-amber-200/50 dark:border-slate-800">
                {item.meaning}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Category Filter */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-xl overflow-x-auto no-scrollbar">
        {CG_TABS.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setActiveCat(cat)}
            className={`min-h-[40px] px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              activeCat === cat
                ? 'bg-white dark:bg-[#171A21] text-[#D95D24] dark:text-[#F59E0B] shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Festivals & Local Artists Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#D95D24]" />
            <h3 className="text-base font-bold">छत्तीसगढ़ के प्रमुख तिहार</h3>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {FESTIVALS.map((f) => (
              <div key={f.name} className="py-2.5 first:pt-0 last:pb-0 space-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">{f.name}</span>
                  <span className="text-xs text-[#146C53] dark:text-emerald-400 font-medium">{f.season}</span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400">{f.detail}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 text-[#146C53]" />
            <h3 className="text-base font-bold">स्थानीय कलाकार व प्रतिभाएं</h3>
          </div>

          <div className="flex items-center gap-3 p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/70 dark:border-amber-900/40">
            <ResolvedImg
              src="./src/assets/images/cg_artist_portrait_1797066206454.jpg"
              alt="छत्तीसगढ़ी लोक कलाकार"
              referrerPolicy="no-referrer"
              className="w-12 h-12 rounded-full object-cover shrink-0"
            />
            <div className="min-w-0">
              <p className="text-sm font-semibold truncate">छत्तीसगढ़ी लोक कला मंच</p>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                अपनी प्रोफ़ाइल में "कलाकार" विकल्प चुनें और मंच से जुड़ें।
              </p>
            </div>
          </div>

          {localArtists.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              अभी कोई कलाकार सूचीबद्ध नहीं है। प्रोफ़ाइल संपादित करके कलाकार के रूप में जुड़ें!
            </p>
          ) : (
            <div className="space-y-2 max-h-44 overflow-y-auto">
              {localArtists.map((artist) => (
                <button
                  key={artist.uid}
                  type="button"
                  onClick={() => onOpenUserProfile(artist.uid)}
                  className="w-full flex items-center justify-between gap-2 p-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/70 text-left transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-full overflow-hidden bg-slate-200 dark:bg-slate-700 shrink-0 flex items-center justify-center font-bold text-xs">
                      {artist.avatarUrl ? (
                        <ResolvedImg
                          src={artist.avatarUrl}
                          alt={artist.displayName}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        artist.displayName.slice(0, 1)
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">{artist.displayName}</p>
                      <p className="text-xs text-slate-500 truncate">
                        {artist.artistSpecialty || 'लोक कलाकार'} · {artist.city}
                      </p>
                    </div>
                  </div>
                  <UserCheck className="w-4 h-4 text-[#146C53] shrink-0" />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Curated Chhattisgarh Posts */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold flex items-center gap-2">
            <Music className="w-4 h-4 text-[#D95D24]" />
            छत्तीसगढ़ विशेष पोस्ट ({cgPosts.length})
          </h3>
        </div>

        {cgPosts.length === 0 ? (
          <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-3">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              इस श्रेणी में अभी कोई पोस्ट नहीं है।
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            {cgPosts.map((post) => (
              <PostCard
                key={post.id}
                post={post}
                currentProfile={currentProfile}
                isAdmin={isAdmin}
                playingAudioId={playingAudioId}
                onPlayAudio={onPlayAudio}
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
    </div>
  );
};
