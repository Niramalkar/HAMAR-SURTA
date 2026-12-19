import React, { useState } from 'react';
import { apiFetch, formatRelativeTime } from '../services/api';
import type { NotificationItem } from '../types';
import { Bell, CheckCheck, Heart, MessageCircle, UserPlus, Handshake, Sparkles } from 'lucide-react';

interface NotificationsViewProps {
  notifications: NotificationItem[];
  onOpenUserProfile: (uid: string) => void;
  onNotificationsUpdated: () => void;
}

export const NotificationsView: React.FC<NotificationsViewProps> = ({
  notifications,
  onOpenUserProfile,
  onNotificationsUpdated,
}) => {
  const [marking, setMarking] = useState(false);
  const unreadCount = notifications.filter((n) => !n.read).length;

  const markAllRead = async () => {
    if (unreadCount === 0) return;
    setMarking(true);
    try {
      await apiFetch('/api/notifications/read-all', { method: 'POST' });
      onNotificationsUpdated();
    } catch {
      // Ignore transient error
    } finally {
      setMarking(false);
    }
  };

  const handleNotificationClick = async (notif: NotificationItem) => {
    if (!notif.read && unreadCount > 0) {
      await markAllRead();
    }
    if (notif.actorId) {
      onOpenUserProfile(notif.actorId);
    }
  };

  const getIcon = (type: NotificationItem['type']) => {
    switch (type) {
      case 'like':
        return <Heart className="w-4 h-4 text-red-500" />;
      case 'comment':
        return <MessageCircle className="w-4 h-4 text-sky-500" />;
      case 'follow':
        return <UserPlus className="w-4 h-4 text-[#D95D24]" />;
      case 'friend_request':
      case 'friend_accept':
        return <Handshake className="w-4 h-4 text-[#146C53]" />;
      default:
        return <Sparkles className="w-4 h-4 text-amber-500" />;
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Bell className="w-5 h-5 text-[#D95D24]" />
          <div>
            <h2 className="text-xl font-bold">नोटिफिकेशन</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {unreadCount} अपठित सूचनाएं
            </p>
          </div>
        </div>

        {unreadCount > 0 && (
          <button
            type="button"
            disabled={marking}
            onClick={markAllRead}
            className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60"
          >
            <CheckCheck className="w-4 h-4 text-[#146C53]" />
            सभी पढ़ा हुआ मानें
          </button>
        )}
      </div>

      {notifications.length === 0 ? (
        <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center text-sm text-slate-500">
          अभी कोई नया नोटिफिकेशन नहीं है।
        </div>
      ) : (
        <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
          {notifications.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => handleNotificationClick(n)}
              className={`w-full p-4 flex items-center gap-3.5 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50 ${
                !n.read ? 'bg-amber-50/50 dark:bg-amber-950/20' : ''
              }`}
            >
              <div className="w-10 h-10 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                {getIcon(n.type)}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm text-slate-900 dark:text-slate-100">{n.message}</p>
                <p className="text-xs text-slate-500 mt-0.5">{formatRelativeTime(n.createdAtMs)}</p>
              </div>
              {!n.read && (
                <span className="text-[11px] font-semibold text-[#D95D24] shrink-0">नया</span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
