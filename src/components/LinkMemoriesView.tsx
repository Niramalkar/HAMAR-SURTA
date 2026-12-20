import React, { useMemo, useState } from 'react';
import { apiFetch, formatRelativeTime } from '../services/api';
import { FIELD_LIMITS, type LinkMemoryItem, type UserPublic } from '../types';
import { Link2, Plus, ExternalLink, Trash2, Search, AlertCircle, Clock } from 'lucide-react';

interface LinkMemoriesViewProps {
  links: LinkMemoryItem[];
  currentProfile: UserPublic;
  isAdmin: boolean;
  onLinksUpdated: () => void;
}

const LINK_CATEGORIES = ['यादगार लिंक', 'फोटो एल्बम', 'यूट्यूब वीडियो', 'लोकगीत', 'दस्तावेज़ / लेख'];

export const LinkMemoriesView: React.FC<LinkMemoriesViewProps> = ({
  links,
  currentProfile,
  isAdmin,
  onLinksUpdated,
}) => {
  const canSubmit = Boolean(
    isAdmin || (currentProfile.isApproved && currentProfile.permissions?.canPostFeed)
  );
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [category, setCategory] = useState('यादगार लिंक');
  const [description, setDescription] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const filteredLinks = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return links.filter((item) => {
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.ownerName.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      );
    });
  }, [links, searchTerm]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!canSubmit) {
      setError('लिंक जोड़ने के लिए एडमिटर की अनुमति आवश्यक है।');
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch('/api/links', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim().slice(0, FIELD_LIMITS.linkTitleMax),
          url: url.trim(),
          category,
          description: description.trim().slice(0, FIELD_LIMITS.linkDescMax),
        }),
      });
      setTitle('');
      setUrl('');
      setDescription('');
      setShowForm(false);
      onLinksUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'लिंक सहेजा नहीं जा सका।');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (linkId: string) => {
    if (!isAdmin) return;
    setError('');
    try {
      await apiFetch(`/api/links/${linkId}`, { method: 'DELETE' });
      onLinksUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'लिंक हटाया नहीं जा सका।');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2">
            <Link2 className="w-5 h-5 text-[#D95D24]" />
            यादें लिंक संग्रह
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            अपनी यादगार फ़ोटो, वीडियो, लोकगीत या सांस्कृतिक लेखों के बाहरी लिंक सुरक्षित रूप से साझा करें।
          </p>
        </div>

        {canSubmit && (
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-gradient-to-r from-[#D95D24] to-[#E87A2B] text-white text-xs font-semibold flex items-center gap-2 hover:opacity-95 shrink-0"
          >
            <Plus className="w-4 h-4" />
            नया लिंक जोड़ें
          </button>
        )}
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {showForm && canSubmit && (
        <form
          onSubmit={handleSubmit}
          className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3"
        >
          <h3 className="text-sm font-bold">मेमोरी लिंक जोड़ें</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              maxLength={FIELD_LIMITS.linkTitleMax}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="लिंक का शीर्षक"
              className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm"
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm"
            >
              {LINK_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <input
            type="url"
            required
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://..."
            className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm"
          />
          <textarea
            rows={2}
            maxLength={FIELD_LIMITS.linkDescMax}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="संक्षिप्त विवरण (वैकल्पिक)"
            className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#11141B] text-sm"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium"
            >
              रद्द करें
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[40px] px-4 rounded-xl bg-[#146C53] text-white text-xs font-semibold disabled:opacity-60"
            >
              {submitting ? 'सहेजा जा रहा है...' : 'लिंक सहेजें'}
            </button>
          </div>
        </form>
      )}

      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
        <input
          type="search"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="लिंक शीर्षक, श्रेणी या सदस्य का नाम खोजें..."
          className="w-full min-h-[44px] pl-10 pr-4 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#171A21] text-sm"
        />
      </div>

      {filteredLinks.length === 0 ? (
        <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center text-sm text-slate-500">
          अभी इस संग्रह में कोई लिंक नहीं जुड़ा है।
        </div>
      ) : (
        <div className="space-y-3">
          {filteredLinks.map((item) => (
            <div
              key={item.id}
              className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[11px] font-semibold text-[#D95D24]">{item.category}</span>
                  {item.status === 'pending_approval' && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-amber-600 font-medium">
                      <Clock className="w-3 h-3" />
                      स्वीकृति लंबित
                    </span>
                  )}
                </div>
                <h3 className="text-sm font-bold truncate">{item.title}</h3>
                {item.description && (
                  <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                    {item.description}
                  </p>
                )}
                <p className="text-[11px] text-slate-500">
                  {item.ownerName} · {formatRelativeTime(item.createdAtMs)}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {/^https?:\/\//i.test(item.url) ? (
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    लिंक खोलें
                  </a>
                ) : (
                  <span className="text-xs text-red-500 font-medium">अमान्य लिंक</span>
                )}
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => handleDelete(item.id)}
                    aria-label="लिंक हटाएं"
                    className="min-h-[38px] min-w-[38px] rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
