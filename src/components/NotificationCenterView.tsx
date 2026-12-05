import React, { useState } from 'react';
import { Bell, CheckCheck, Mail, MessageSquare } from 'lucide-react';
import { apiFetch, formatDateTimeID } from '../lib/api';
import type { NotificationDTO } from '../shared/types';

interface NotificationCenterViewProps {
  notifications: NotificationDTO[];
  timezone: string;
  onRefresh: () => void;
}

export const NotificationCenterView: React.FC<NotificationCenterViewProps> = ({
  notifications,
  timezone,
  onRefresh,
}) => {
  const [filter, setFilter] = useState<'ALL' | 'UNREAD'>('ALL');
  const [busy, setBusy] = useState(false);

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const displayed = filter === 'UNREAD' ? notifications.filter((n) => !n.isRead) : notifications;

  const markAllRead = async () => {
    setBusy(true);
    try {
      await apiFetch('/api/notifications/read-all', { method: 'POST' });
      onRefresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-950">Pusat Notifikasi</h1>
          <p className="mt-1 text-sm text-slate-600">
            Pantau undangan, status approval booking, pengingat rapat, no-show, maintenance terdampak, dan tagihan.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setFilter('ALL')}
              className={`rounded-md px-3 py-1.5 cursor-pointer ${
                filter === 'ALL' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Semua ({notifications.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter('UNREAD')}
              className={`rounded-md px-3 py-1.5 cursor-pointer ${
                filter === 'UNREAD' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Belum Dibaca ({unreadCount})
            </button>
          </div>
          {unreadCount > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={markAllRead}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-60 cursor-pointer"
            >
              <CheckCheck className="h-4 w-4" />
              Tandai Semua Dibaca
            </button>
          )}
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {displayed.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <Bell className="h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-medium text-slate-700">
              {filter === 'UNREAD' ? 'Semua notifikasi sudah dibaca.' : 'Belum ada notifikasi.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {displayed.map((n) => (
              <div
                key={n.id}
                className={`flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-start sm:justify-between ${
                  n.isRead ? 'bg-white' : 'bg-blue-50/40'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                      n.isRead ? 'bg-slate-100 text-slate-500' : 'bg-blue-100 text-[#1D4ED8]'
                    }`}
                  >
                    {n.deliveryChannel === 'EMAIL' ? (
                      <Mail className="h-4 w-4" />
                    ) : (
                      <MessageSquare className="h-4 w-4" />
                    )}
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">{n.title}</span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                        {n.type}
                      </span>
                      {!n.isRead && (
                        <span className="h-2 w-2 rounded-full bg-[#1D4ED8]" title="Belum dibaca" />
                      )}
                    </div>
                    <p className="mt-1 text-xs text-slate-600">{n.message}</p>
                  </div>
                </div>
                <div className="flex items-center gap-3 text-right sm:flex-col sm:items-end sm:gap-1">
                  <span className="font-mono text-[11px] text-slate-500 whitespace-nowrap">
                    {formatDateTimeID(n.createdAt, timezone)}
                  </span>
                  <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                    {n.deliveryChannel} · {n.deliveryStatus}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
