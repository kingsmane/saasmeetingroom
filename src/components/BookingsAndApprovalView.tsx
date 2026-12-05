import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, QrCode, Search, X } from 'lucide-react';
import { apiFetch, formatDateTimeID, formatTimeID } from '../lib/api';
import type { BookingStatus, BookingSummaryDTO, RoomDTO, TenantRole } from '../shared/types';

interface BookingsViewProps {
  mode: 'bookings' | 'approvals';
  bookings: BookingSummaryDTO[];
  rooms: RoomDTO[];
  timezone: string;
  userRole: TenantRole | 'PLATFORM_SUPER_ADMIN';
  onRefresh: () => void;
  onOpenNewBooking: (roomId?: number) => void;
  onEditBooking?: (booking: BookingSummaryDTO) => void;
}

const STATUS_META: Record<BookingStatus, { label: string; color: string }> = {
  CONFIRMED: { label: 'Terkonfirmasi', color: 'text-emerald-700' },
  PENDING_APPROVAL: { label: 'Menunggu Approval', color: 'text-amber-700' },
  COMPLETED: { label: 'Selesai', color: 'text-slate-700' },
  CANCELLED: { label: 'Dibatalkan', color: 'text-slate-500' },
  REJECTED: { label: 'Ditolak', color: 'text-red-700' },
  NO_SHOW: { label: 'No-Show', color: 'text-red-700' },
};

export const BookingsAndApprovalView: React.FC<BookingsViewProps> = ({
  mode,
  bookings,
  rooms,
  timezone,
  userRole,
  onRefresh,
  onOpenNewBooking,
  onEditBooking,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>(
    mode === 'approvals' ? 'PENDING_APPROVAL' : 'ALL'
  );
  const [roomFilter, setRoomFilter] = useState<string>('ALL');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Rejection modal
  const [rejectTarget, setRejectTarget] = useState<BookingSummaryDTO | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // QR Check-in modal
  const [qrTarget, setQrTarget] = useState<BookingSummaryDTO | null>(null);
  const [qrUrl, setQrUrl] = useState('');

  // Detail Booking modal (PRD 7.9)
  const [detailData, setDetailData] = useState<{
    bookingCode: string;
    title: string;
    description: string;
    roomName: string;
    roomCode: string;
    roomFloor: string;
    organizerName: string;
    organizerEmail: string;
    department: string;
    startTime: string;
    endTime: string;
    status: BookingStatus;
    attendeeCount: number;
    attendees: string[];
    checkinPin: string;
    cancellationReason: string;
    approvals: Array<{ id: number; approverName: string; decision: string; reason: string; decidedAt: string }>;
    checkin: { checkedInByName: string; method: string; checkInAt: string; checkOutAt: string | null } | null;
  } | null>(null);

  const openDetailModal = async (bookingId: number) => {
    try {
      const res = await apiFetch<{ booking: NonNullable<typeof detailData> }>(`/api/bookings/${bookingId}`);
      setDetailData(res.booking);
    } catch (err: unknown) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Gagal memuat detail booking.' });
    }
  };

  useEffect(() => {
    setStatusFilter(mode === 'approvals' ? 'PENDING_APPROVAL' : 'ALL');
  }, [mode]);

  useEffect(() => {
    if (qrTarget) {
      const payload = JSON.stringify({
        action: 'RUANGSYNC_CHECKIN',
        bookingCode: qrTarget.bookingCode,
        roomCode: qrTarget.roomCode,
      });
      QRCode.toDataURL(payload, { width: 220, margin: 2 }).then(setQrUrl).catch(() => {});
    }
  }, [qrTarget]);

  const canApprove =
    userRole === 'PLATFORM_SUPER_ADMIN' || userRole === 'TENANT_ADMIN' || userRole === 'APPROVER';
  const isAdmin =
    userRole === 'PLATFORM_SUPER_ADMIN' ||
    userRole === 'TENANT_ADMIN' ||
    userRole === 'FACILITY_ADMIN';

  const filtered = bookings.filter((b) => {
    if (statusFilter !== 'ALL' && b.status !== statusFilter) return false;
    if (roomFilter !== 'ALL' && String(b.roomId) !== roomFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        b.title.toLowerCase().includes(q) ||
        b.bookingCode.toLowerCase().includes(q) ||
        b.organizerName.toLowerCase().includes(q) ||
        b.roomName.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const runAction = async (bookingId: number, path: string, body: Record<string, unknown>, okMsg: string) => {
    setBusyId(bookingId);
    setNotice(null);
    try {
      await apiFetch(path, { method: 'POST', body: JSON.stringify(body) });
      setNotice({ kind: 'ok', text: okMsg });
      onRefresh();
    } catch (err: unknown) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Tindakan gagal diproses.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    await runAction(
      rejectTarget.id,
      `/api/bookings/${rejectTarget.id}/approve`,
      { decision: 'REJECTED', reason: rejectReason },
      `Booking ${rejectTarget.bookingCode} ditolak.`
    );
    setRejectTarget(null);
    setRejectReason('');
  };

  return (
    <div className="space-y-6">
      {/* Header & Filters */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-950">
            {mode === 'approvals' ? 'Antrean Persetujuan Booking' : 'Jadwal & Manajemen Booking'}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {mode === 'approvals'
              ? 'Tinjau permintaan ruang rapat yang memerlukan persetujuan Approver. Penolakan wajib disertai alasan.'
              : 'Pantau seluruh pemesanan ruang rapat, lakukan check-in/check-out, dan lacak histori status.'}
          </p>
        </div>
        {mode === 'bookings' && (
          <button
            type="button"
            onClick={() => onOpenNewBooking()}
            className="rounded-lg bg-[#1D4ED8] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1E40AF] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Booking Baru
          </button>
        )}
      </div>

      {notice && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm ${
            notice.kind === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-red-200 bg-red-50 text-red-900'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari judul rapat, kode booking, atau pemesan..."
            className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
          />
        </div>

        <select
          value={roomFilter}
          onChange={(e) => setRoomFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-[#1D4ED8] focus:outline-none"
        >
          <option value="ALL">Semua Ruangan</option>
          {rooms.map((r) => (
            <option key={r.id} value={String(r.id)}>
              {r.code} — {r.name}
            </option>
          ))}
        </select>

        {mode === 'bookings' && (
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 overflow-x-auto">
            {[
              { id: 'ALL', label: 'Semua' },
              { id: 'CONFIRMED', label: 'Terkonfirmasi' },
              { id: 'PENDING_APPROVAL', label: 'Pending' },
              { id: 'COMPLETED', label: 'Selesai' },
              { id: 'CANCELLED', label: 'Batal' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  statusFilter === tab.id
                    ? 'bg-white text-slate-950 shadow-xs'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {filtered.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-semibold text-slate-900">
              {mode === 'approvals'
                ? 'Tidak ada booking yang menunggu persetujuan saat ini.'
                : 'Belum ada data booking yang sesuai filter.'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {mode === 'approvals'
                ? 'Permintaan ruang yang memerlukan persetujuan akan tampil otomatis di sini.'
                : 'Buat pemesanan baru untuk mulai menjadwalkan ruang rapat.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="px-4 py-3">Kode & Agenda</th>
                  <th className="px-4 py-3">Ruangan</th>
                  <th className="px-4 py-3">Jadwal ({timezone})</th>
                  <th className="px-4 py-3">Pemesan</th>
                  <th className="px-4 py-3">Status & Kehadiran</th>
                  <th className="px-4 py-3 text-right">Tindakan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filtered.map((b) => {
                  const meta = STATUS_META[b.status];
                  const isBusy = busyId === b.id;
                  return (
                    <tr key={b.id} className="hover:bg-slate-50/70 align-top">
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2 text-xs text-slate-500">
                          <span className="font-mono font-semibold text-slate-800">{b.bookingCode}</span>
                          <span aria-hidden="true">·</span>
                          <span>{b.source === 'DISPLAY' ? 'Touchscreen' : 'Web'}</span>
                          {b.checkinPin && b.status === 'CONFIRMED' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono text-slate-600">PIN {b.checkinPin}</span>
                            </>
                          )}
                        </div>
                        <p className="mt-0.5 font-semibold text-slate-950">{b.title}</p>
                        <p className="text-xs text-slate-500">
                          {b.attendeeCount} peserta · {b.department}
                        </p>
                        {b.approvalHistory && b.approvalHistory.length > 0 && (
                          <p className="mt-1 text-xs text-slate-500">
                            Approval: {b.approvalHistory[0].decision} oleh {b.approvalHistory[0].approverName}
                            {b.approvalHistory[0].reason ? ` — "${b.approvalHistory[0].reason}"` : ''}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <p className="font-medium text-slate-900">{b.roomName}</p>
                        <p className="font-mono text-xs text-slate-500">{b.roomCode}</p>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap font-mono text-xs tabular-nums text-slate-700">
                        <p>{formatDateTimeID(b.startTime, timezone)}</p>
                        <p className="text-slate-500">s/d {formatTimeID(b.endTime, timezone)}</p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-slate-900">{b.organizerName}</p>
                        <p className="text-xs text-slate-500">{b.organizerEmail}</p>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <p className={`text-xs font-bold ${meta.color}`}>{meta.label}</p>
                        {b.checkedInAt && (
                          <p className="mt-0.5 text-xs text-emerald-700 font-mono tabular-nums">
                            Check-in {formatTimeID(b.checkedInAt, timezone)} ({b.checkinMethod})
                          </p>
                        )}
                        {b.checkedOutAt && (
                          <p className="text-xs text-slate-500 font-mono tabular-nums">
                            Check-out {formatTimeID(b.checkedOutAt, timezone)}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => openDetailModal(b.id)}
                            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                          >
                            Detail
                          </button>
                          {onEditBooking && (b.status === 'CONFIRMED' || b.status === 'PENDING_APPROVAL') && !b.checkedInAt && (
                            <button
                              type="button"
                              onClick={() => onEditBooking(b)}
                              className="rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 whitespace-nowrap cursor-pointer"
                            >
                              Ubah
                            </button>
                          )}
                          {b.status === 'PENDING_APPROVAL' && canApprove && (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  runAction(
                                    b.id,
                                    `/api/bookings/${b.id}/approve`,
                                    { decision: 'APPROVED', reason: 'Disetujui melalui portal' },
                                    `Booking ${b.bookingCode} disetujui.`
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-md bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap cursor-pointer"
                              >
                                <Check className="h-3.5 w-3.5" />
                                Setujui
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  setRejectTarget(b);
                                  setRejectReason('');
                                }}
                                className="rounded-md border border-red-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 whitespace-nowrap cursor-pointer"
                              >
                                Tolak
                              </button>
                            </>
                          )}

                          {b.status === 'CONFIRMED' && !b.checkedInAt && (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  runAction(
                                    b.id,
                                    `/api/bookings/${b.id}/checkin`,
                                    { method: 'WEB' },
                                    `Check-in berhasil untuk ${b.bookingCode}.`
                                  )
                                }
                                className="rounded-md bg-[#1D4ED8] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1E40AF] whitespace-nowrap cursor-pointer"
                              >
                                Check-in
                              </button>
                              <button
                                type="button"
                                onClick={() => setQrTarget(b)}
                                title="QR Check-in"
                                className="rounded-md border border-slate-300 bg-white p-1.5 text-slate-700 hover:bg-slate-50 cursor-pointer"
                              >
                                <QrCode className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}

                          {b.status === 'CONFIRMED' && b.checkedInAt && !b.checkedOutAt && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                runAction(
                                  b.id,
                                  `/api/bookings/${b.id}/checkout`,
                                  {},
                                  `Check-out selesai. Ruangan kembali tersedia.`
                                )
                              }
                              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                            >
                              Check-out
                            </button>
                          )}

                          {b.status === 'CONFIRMED' && !b.checkedInAt && isAdmin && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                runAction(
                                  b.id,
                                  `/api/bookings/${b.id}/noshow`,
                                  {},
                                  `Booking ${b.bookingCode} ditandai No-Show.`
                                )
                              }
                              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                            >
                              No-Show
                            </button>
                          )}

                          {(b.status === 'CONFIRMED' || b.status === 'PENDING_APPROVAL') && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                runAction(
                                  b.id,
                                  `/api/bookings/${b.id}/cancel`,
                                  { reason: 'Dibatalkan melalui portal web' },
                                  `Booking ${b.bookingCode} dibatalkan.`
                                )
                              }
                              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-red-50 hover:text-red-700 whitespace-nowrap cursor-pointer"
                            >
                              Batalkan
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Reject Reason Modal (PRD 7.10 mandatory rejection reason) */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-bold text-slate-950">Tolak Permintaan Booking</h3>
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="rounded p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-sm text-slate-600">
              {rejectTarget.bookingCode} — {rejectTarget.title} ({rejectTarget.roomName})
            </p>
            <form onSubmit={handleRejectSubmit} className="mt-4 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Alasan Penolakan (Wajib)
                </label>
                <textarea
                  rows={3}
                  required
                  minLength={3}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="Contoh: Ruang direksi diprioritaskan untuk rapat RUPS pada jam tersebut."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRejectTarget(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 cursor-pointer"
                >
                  Tolak Booking
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* QR Check-in Modal (PRD 7.11) */}
      {qrTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 text-center shadow-xl">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-bold text-slate-950">QR Check-in Booking</h3>
              <button
                type="button"
                onClick={() => setQrTarget(null)}
                className="rounded p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {qrUrl && <img src={qrUrl} alt="QR Code Check-in" className="mx-auto my-3 rounded-lg border border-slate-200" />}
            <p className="font-mono text-sm font-bold text-slate-900">{qrTarget.bookingCode}</p>
            <p className="text-sm text-slate-600">{qrTarget.title}</p>
            <p className="mt-1 font-mono text-xs text-slate-500">
              PIN Touchscreen: {qrTarget.checkinPin}
            </p>
            <button
              type="button"
              onClick={async () => {
                await runAction(
                  qrTarget.id,
                  `/api/bookings/${qrTarget.id}/checkin`,
                  { method: 'QR' },
                  `QR Check-in berhasil untuk ${qrTarget.bookingCode}.`
                );
                setQrTarget(null);
              }}
              className="mt-5 w-full rounded-lg bg-[#1D4ED8] py-2.5 text-sm font-semibold text-white hover:bg-[#1E40AF] cursor-pointer"
            >
              Verifikasi QR Check-in Sekarang
            </button>
          </div>
        </div>
      )}

      {/* Detail Booking Modal (PRD 7.9) */}
      {detailData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <p className="font-mono text-xs font-semibold text-[#1D4ED8]">{detailData.bookingCode}</p>
                <h3 className="text-lg font-bold text-slate-950">{detailData.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailData(null)}
                className="rounded p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3 text-xs">
                <div>
                  <span className="text-slate-500">Ruangan</span>
                  <p className="font-semibold text-slate-900">
                    {detailData.roomName} ({detailData.roomCode})
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Status</span>
                  <p className="font-semibold text-slate-900">
                    {STATUS_META[detailData.status]?.label || detailData.status}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Waktu</span>
                  <p className="font-mono font-semibold text-slate-900">
                    {formatDateTimeID(detailData.startTime, timezone)} – {formatTimeID(detailData.endTime, timezone)}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Pemesan</span>
                  <p className="font-semibold text-slate-900">
                    {detailData.organizerName} ({detailData.department})
                  </p>
                </div>
              </div>

              {detailData.description && (
                <div>
                  <p className="text-xs font-semibold text-slate-700">Catatan Agenda</p>
                  <p className="mt-1 text-xs text-slate-600">{detailData.description}</p>
                </div>
              )}

              <div>
                <p className="text-xs font-semibold text-slate-700">
                  Peserta ({detailData.attendeeCount} orang)
                </p>
                {detailData.attendees.length > 0 ? (
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {detailData.attendees.map((att, idx) => (
                      <span
                        key={idx}
                        className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs text-slate-700"
                      >
                        {att}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="mt-1 text-xs text-slate-500">Daftar email peserta tidak dicantumkan.</p>
                )}
              </div>

              {detailData.checkin && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                  <p className="font-semibold">Kehadiran (Check-in / Check-out)</p>
                  <p className="mt-1">
                    Check-in oleh <strong>{detailData.checkin.checkedInByName}</strong> via {detailData.checkin.method} pada{' '}
                    {formatDateTimeID(detailData.checkin.checkInAt, timezone)}
                    {detailData.checkin.checkOutAt
                      ? ` · Check-out ${formatTimeID(detailData.checkin.checkOutAt, timezone)}`
                      : ''}
                  </p>
                </div>
              )}

              <div>
                <p className="text-xs font-semibold text-slate-700">Histori Persetujuan (Approval)</p>
                {detailData.approvals.length === 0 ? (
                  <p className="mt-1 text-xs text-slate-500">Belum ada catatan persetujuan.</p>
                ) : (
                  <div className="mt-1 space-y-1.5">
                    {detailData.approvals.map((ap) => (
                      <div key={ap.id} className="rounded-lg border border-slate-200 px-3 py-2 text-xs">
                        <span className="font-semibold text-slate-900">{ap.decision}</span> oleh {ap.approverName} ·{' '}
                        <span className="font-mono text-slate-500">{formatDateTimeID(ap.decidedAt, timezone)}</span>
                        {ap.reason && <p className="mt-0.5 text-slate-600">Alasan: {ap.reason}</p>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
