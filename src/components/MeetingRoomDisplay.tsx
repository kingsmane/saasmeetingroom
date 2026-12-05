import React, { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  CalendarPlus,
  CheckCircle2,
  Clock,
  List,
  Maximize2,
  Minimize2,
  QrCode,
  RefreshCw,
  ShieldAlert,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { apiFetch, displayFetch, formatTimeID } from '../lib/api';
import { useRealtime } from '../lib/useRealtime';
import type { DisplayStatePayload } from '../shared/types';

interface MeetingRoomDisplayProps {
  deviceToken?: string;
  roomId?: number;
  tenantId?: number | null;
  onExitPreview?: () => void;
}

type PanelMode = 'HOME' | 'CHECKIN' | 'BOOK' | 'SCHEDULE' | 'QR';

export const MeetingRoomDisplay: React.FC<MeetingRoomDisplayProps> = ({
  deviceToken,
  roomId,
  tenantId,
  onExitPreview,
}) => {
  const [data, setData] = useState<DisplayStatePayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [revoked, setRevoked] = useState(false);
  const [now, setNow] = useState<Date>(() => new Date());
  const [panel, setPanel] = useState<PanelMode>('HOME');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; message: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Check-in form state
  const [checkinPin, setCheckinPin] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  // Quick booking form state
  const [bookTitle, setBookTitle] = useState('');
  const [bookName, setBookName] = useState('');
  const [bookEmail, setBookEmail] = useState('');
  const [bookDuration, setBookDuration] = useState<number>(30);
  const [bookAttendees, setBookAttendees] = useState<number>(4);

  const inactivityRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadState = useCallback(async () => {
    try {
      const payload = deviceToken
        ? await displayFetch<DisplayStatePayload>('/api/display/state', deviceToken)
        : await apiFetch<DisplayStatePayload>(`/api/rooms/${roomId}/display/state`);
      setData(payload);
      setError(null);
      setRevoked(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal terhubung ke server.';
      if (deviceToken && (msg.toLowerCase().includes('dicabut') || msg.toLowerCase().includes('tidak valid'))) {
        setRevoked(true);
      }
      setError(msg);
    }
  }, [deviceToken, roomId]);

  useEffect(() => {
    loadState();
  }, [loadState]);

  // Live local clock
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  // Auto-return to main screen after 45s of inactivity on sub-panels (PRD 7.16 security rule)
  const resetInactivity = useCallback(() => {
    if (inactivityRef.current) clearTimeout(inactivityRef.current);
    if (panel !== 'HOME') {
      inactivityRef.current = setTimeout(() => {
        setPanel('HOME');
        setFeedback(null);
        setCheckinPin('');
      }, 45_000);
    }
  }, [panel]);

  useEffect(() => {
    resetInactivity();
    return () => {
      if (inactivityRef.current) clearTimeout(inactivityRef.current);
    };
  }, [panel, resetInactivity]);

  const { status: wsStatus, lastSyncedAt } = useRealtime({
    mode: deviceToken ? 'display' : 'tenant',
    deviceToken,
    tenantId,
    enabled: Boolean(deviceToken || (roomId && tenantId)) && !revoked,
    fallbackIntervalMs: 15_000,
    onEvent: (evt) => {
      if (evt.type === 'display:revoked') {
        setRevoked(true);
        setError('Token perangkat display ini telah dicabut oleh administrator.');
        return;
      }
      loadState();
    },
  });

  // Generate QR code for current or upcoming check-in booking
  const activeCheckinTarget =
    data?.currentBooking?.canCheckIn
      ? data.currentBooking
      : data?.nextBooking?.canCheckIn
        ? data.nextBooking
        : null;

  useEffect(() => {
    if (panel === 'QR' && activeCheckinTarget && data) {
      const qrPayload = JSON.stringify({
        action: 'RUANGSYNC_CHECKIN',
        room: data.room.code,
        bookingCode: activeCheckinTarget.bookingCode,
      });
      QRCode.toDataURL(qrPayload, { width: 220, margin: 2 }).then(setQrDataUrl).catch(() => {});
    }
  }, [panel, activeCheckinTarget, data]);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen?.().then(() => setIsFullscreen(false)).catch(() => {});
    }
  };

  const handleTouchCheckin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCheckinTarget || wsStatus === 'offline') return;
    setBusy(true);
    setFeedback(null);
    try {
      const checkinBody = JSON.stringify({
        bookingId: activeCheckinTarget.id,
        pin: checkinPin.trim(),
      });
      if (deviceToken) {
        await displayFetch('/api/display/checkin', deviceToken, { method: 'POST', body: checkinBody });
      } else {
        await apiFetch(`/api/rooms/${roomId}/display/checkin`, { method: 'POST', body: checkinBody });
      }
      setFeedback({ kind: 'ok', message: `Check-in berhasil untuk ${activeCheckinTarget.bookingCode}.` });
      setCheckinPin('');
      await loadState();
      setTimeout(() => {
        setPanel('HOME');
        setFeedback(null);
      }, 2600);
    } catch (err: unknown) {
      setFeedback({
        kind: 'err',
        message: err instanceof Error ? err.message : 'Check-in ditolak oleh server.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleTouchBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (wsStatus === 'offline') return;
    setBusy(true);
    setFeedback(null);
    try {
      const bookBody = JSON.stringify({
        title: bookTitle,
        organizerName: bookName,
        organizerEmail: bookEmail,
        durationMinutes: bookDuration,
        attendeeCount: bookAttendees,
      });
      const res = deviceToken
        ? await displayFetch<{ booking: { bookingCode: string; status: string; checkinPin: string } }>(
            '/api/display/book',
            deviceToken,
            { method: 'POST', body: bookBody }
          )
        : await apiFetch<{ booking: { bookingCode: string; status: string; checkinPin: string } }>(
            `/api/rooms/${roomId}/display/book`,
            { method: 'POST', body: bookBody }
          );
      const pendingNote =
        res.booking.status === 'PENDING_APPROVAL'
          ? 'Permintaan dikirim dan menunggu persetujuan Approver (belum terkonfirmasi).'
          : `Ruangan dipesan (${res.booking.bookingCode}). PIN Check-in Anda: ${res.booking.checkinPin}`;
      setFeedback({ kind: 'ok', message: pendingNote });
      setBookTitle('');
      setBookName('');
      setBookEmail('');
      await loadState();
      setTimeout(() => {
        setPanel('HOME');
        setFeedback(null);
      }, 4500);
    } catch (err: unknown) {
      setFeedback({
        kind: 'err',
        message: err instanceof Error ? err.message : 'Booking gagal diproses.',
      });
    } finally {
      setBusy(false);
    }
  };

  if (revoked) {
    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-slate-950 p-8 text-white">
        <div className="max-w-lg rounded-xl border border-red-900/60 bg-slate-900 p-8 text-center">
          <ShieldAlert className="mx-auto h-12 w-12 text-red-400" />
          <h1 className="mt-4 text-2xl font-bold">Akses Perangkat Display Dicabut</h1>
          <p className="mt-2 text-sm text-slate-300">
            Token perangkat ini tidak lagi aktif atau telah dicabut oleh administrator. Silakan lakukan
            pairing ulang melalui portal admin.
          </p>
          {onExitPreview && (
            <button
              type="button"
              onClick={onExitPreview}
              className="mt-6 rounded-lg bg-white px-5 py-2.5 text-sm font-semibold text-slate-950 cursor-pointer"
            >
              Kembali ke Portal
            </button>
          )}
        </div>
      </div>
    );
  }

  if (!data || !data.room) {
    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-slate-950 p-8 text-white">
        <div className="text-center">
          <p className="text-lg font-semibold">Menghubungkan Meeting Room Display...</p>
          {error && <p className="mt-2 text-sm text-red-400">{error}</p>}
          {onExitPreview && (
            <button
              type="button"
              onClick={onExitPreview}
              className="mt-5 rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-200 cursor-pointer"
            >
              Tutup Layar
            </button>
          )}
        </div>
      </div>
    );
  }

  const tz = data.timezone || 'Asia/Jakarta';
  const clockStr = new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZone: tz,
  }).format(now);
  const dateStr = new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    timeZone: tz,
  }).format(now);

  const stateTheme = {
    AVAILABLE: {
      bg: 'bg-[#065F46]',
      label: 'TERSEDIA',
      sub: 'Ruangan siap digunakan',
    },
    UPCOMING: {
      bg: 'bg-[#B45309]',
      label: 'SEGERA DIMULAI',
      sub: 'Rapat berikutnya akan segera berlangsung',
    },
    OCCUPIED: {
      bg: 'bg-[#991B1B]',
      label: 'SEDANG DIGUNAKAN',
      sub: 'Rapat sedang berlangsung',
    },
    MAINTENANCE: {
      bg: 'bg-slate-800',
      label: 'MAINTENANCE',
      sub: 'Booking dinonaktifkan sementara selama pemeliharaan',
    },
    INACTIVE: {
      bg: 'bg-slate-800',
      label: 'NONAKTIF',
      sub: 'Ruangan tidak beroperasi',
    },
  }[data.liveState];

  const isOffline = wsStatus === 'offline' || Boolean(error);
  const transactionsDisabled = isOffline || data.liveState === 'MAINTENANCE' || data.liveState === 'INACTIVE';

  return (
    <div
      onClick={resetInactivity}
      className="flex min-h-screen w-full items-center justify-center bg-[#020617] p-2 sm:p-4 text-white"
    >
      {/* Dedicated Landscape 16:9 Canvas */}
      <div className="relative flex aspect-video w-full max-w-[1600px] flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 shadow-2xl">
        {/* Top Kiosk Strip */}
        <div className="flex items-center justify-between border-b border-slate-800/90 bg-slate-950 px-7 py-3.5">
          <div className="flex items-center gap-4 min-w-0">
            <span className="font-mono text-sm font-bold text-blue-400 shrink-0">{data.room.code}</span>
            <span className="text-slate-600">/</span>
            <span className="truncate text-sm font-semibold text-slate-200">
              {data.tenantName} · {data.room.building}, {data.room.floor} · Kapasitas {data.room.capacity} Orang
            </span>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            {/* Real WebSocket / Fallback Sync Indicator (PRD MRD-10) */}
            <div className="flex items-center gap-2 text-xs text-slate-300">
              {wsStatus === 'connected' ? (
                <>
                  <Wifi className="h-4 w-4 text-emerald-400" />
                  <span className="whitespace-nowrap">Sinkron Real-time</span>
                </>
              ) : (
                <>
                  <WifiOff className="h-4 w-4 text-amber-400" />
                  <span className="whitespace-nowrap text-amber-300">
                    {wsStatus === 'offline' ? 'Koneksi Terputus' : 'Menyambungkan Ulang...'}
                  </span>
                </>
              )}
              <span className="font-mono text-slate-500 tabular-nums hidden md:inline">
                ({formatTimeID(lastSyncedAt.toISOString(), tz)})
              </span>
            </div>

            <button
              type="button"
              onClick={loadState}
              title="Segarkan status"
              className="rounded-lg border border-slate-800 p-2 text-slate-300 hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={toggleFullscreen}
              title="Mode Layar Penuh Kiosk"
              className="rounded-lg border border-slate-800 p-2 text-slate-300 hover:bg-slate-800 cursor-pointer"
            >
              {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
            {onExitPreview && (
              <button
                type="button"
                onClick={onExitPreview}
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 whitespace-nowrap cursor-pointer"
              >
                Tutup Kiosk
              </button>
            )}
          </div>
        </div>

        {/* Main 16:9 Split Canvas */}
        <div className="grid flex-1 grid-cols-12 overflow-hidden">
          {/* Left Dominant Status & Active Agenda Zone */}
          <div className={`col-span-7 flex flex-col justify-between p-8 lg:p-10 ${stateTheme.bg}`}>
            <div>
              <p className="text-sm font-semibold tracking-wider text-white/80">
                {stateTheme.label} · {data.room.operatingStart}–{data.room.operatingEnd}
              </p>
              <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-white lg:text-5xl">
                {data.room.name}
              </h1>
              <p className="mt-2 text-base text-white/85">{stateTheme.sub}</p>
            </div>

            {/* Active Meeting or Maintenance Detail */}
            <div className="my-4 rounded-xl bg-black/25 p-6 backdrop-blur-sm">
              {data.activeMaintenance ? (
                <div>
                  <p className="text-xs font-semibold text-amber-200">JADWAL PEMELIHARAAN AKTIF</p>
                  <p className="mt-1.5 text-2xl font-bold text-white">{data.activeMaintenance.reason}</p>
                  <p className="mt-2 text-sm text-white/80">
                    PIC: {data.activeMaintenance.picName} ·{' '}
                    <span className="font-mono tabular-nums">
                      {formatTimeID(data.activeMaintenance.startTime, tz)} –{' '}
                      {formatTimeID(data.activeMaintenance.endTime, tz)}
                    </span>
                  </p>
                </div>
              ) : data.currentBooking ? (
                <div>
                  <div className="flex items-center justify-between gap-4">
                    <p className="text-xs font-semibold text-white/80">RAPAT SEDANG BERLANGSUNG</p>
                    <span className="font-mono text-sm font-bold text-white tabular-nums">
                      {formatTimeID(data.currentBooking.startTime, tz)} –{' '}
                      {formatTimeID(data.currentBooking.endTime, tz)}
                    </span>
                  </div>
                  <p className="mt-2 text-2xl font-bold text-white lg:text-3xl">
                    {data.currentBooking.title}
                  </p>
                  <p className="mt-2 text-sm text-white/85">
                    Pemesan: {data.currentBooking.organizerLabel} · Kode:{' '}
                    <span className="font-mono">{data.currentBooking.bookingCode}</span>
                    {data.currentBooking.checkedIn ? ' · Sudah Check-in' : ' · Belum Check-in'}
                  </p>
                </div>
              ) : data.nextBooking ? (
                <div>
                  <div className="flex items-center justify-between gap-4">
                    <p className="text-xs font-semibold text-white/80">AGENDA BERIKUTNYA</p>
                    <span className="font-mono text-sm font-bold text-white tabular-nums">
                      Mulai {formatTimeID(data.nextBooking.startTime, tz)} –{' '}
                      {formatTimeID(data.nextBooking.endTime, tz)}
                    </span>
                  </div>
                  <p className="mt-2 text-2xl font-bold text-white">{data.nextBooking.title}</p>
                  <p className="mt-1.5 text-sm text-white/85">
                    Pemesan: {data.nextBooking.organizerLabel} · Kode:{' '}
                    <span className="font-mono">{data.nextBooking.bookingCode}</span>
                  </p>
                </div>
              ) : (
                <div>
                  <p className="text-xs font-semibold text-white/80">AGENDA HARI INI</p>
                  <p className="mt-2 text-2xl font-bold text-white">Tidak ada rapat terjadwal lagi hari ini</p>
                  <p className="mt-1 text-sm text-white/80">
                    Sentuh tombol Book Room untuk memesan ruangan langsung dari layar ini.
                  </p>
                </div>
              )}
            </div>

            {/* Large Touchscreen Action Bar */}
            <div className="flex flex-wrap items-center gap-4">
              {activeCheckinTarget && (
                <button
                  type="button"
                  disabled={transactionsDisabled}
                  onClick={() => {
                    setFeedback(null);
                    setPanel('CHECKIN');
                  }}
                  className="inline-flex min-h-[56px] items-center gap-2.5 rounded-xl bg-white px-7 text-base font-bold text-slate-950 transition-transform active:scale-95 disabled:opacity-45 cursor-pointer"
                >
                  <CheckCircle2 className="h-5 w-5 text-emerald-700" />
                  Check-in Sekarang
                </button>
              )}

              {activeCheckinTarget && data.qrCheckinEnabled && (
                <button
                  type="button"
                  disabled={transactionsDisabled}
                  onClick={() => setPanel('QR')}
                  className="inline-flex min-h-[56px] items-center gap-2.5 rounded-xl bg-black/30 px-5 text-base font-semibold text-white hover:bg-black/40 disabled:opacity-45 cursor-pointer"
                >
                  <QrCode className="h-5 w-5" />
                  QR Check-in
                </button>
              )}

              <button
                type="button"
                disabled={transactionsDisabled}
                onClick={() => {
                  setFeedback(null);
                  setPanel('BOOK');
                }}
                className="inline-flex min-h-[56px] items-center gap-2.5 rounded-xl bg-white px-7 text-base font-bold text-slate-950 transition-transform active:scale-95 disabled:opacity-45 cursor-pointer"
              >
                <CalendarPlus className="h-5 w-5 text-[#1D4ED8]" />
                Book Room
              </button>

              <button
                type="button"
                onClick={() => setPanel('SCHEDULE')}
                className="inline-flex min-h-[56px] items-center gap-2.5 rounded-xl border border-white/35 bg-black/20 px-6 text-base font-semibold text-white hover:bg-black/35 cursor-pointer"
              >
                <List className="h-5 w-5" />
                Jadwal Hari Ini
              </button>
            </div>
          </div>

          {/* Right Live Clock, Privacy Notice & Interactive Touchscreen Drawer */}
          <div className="col-span-5 flex flex-col justify-between border-l border-slate-800 bg-slate-950 p-7 overflow-y-auto">
            {panel === 'HOME' && (
              <>
                <div className="border-b border-slate-800 pb-5">
                  <p className="font-mono text-5xl font-bold tracking-tight text-white tabular-nums">
                    {clockStr}
                  </p>
                  <p className="mt-1.5 text-sm text-slate-400">
                    {dateStr} · {tz}
                  </p>
                </div>

                <div className="my-5 flex-1 overflow-y-auto">
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="text-sm font-semibold text-slate-200">Agenda Ruangan Hari Ini</h2>
                    <span className="font-mono text-xs text-slate-400 tabular-nums">
                      {data.todaySchedule.length} sesi
                    </span>
                  </div>
                  {data.todaySchedule.length === 0 ? (
                    <p className="text-sm text-slate-500">Belum ada jadwal rapat hari ini.</p>
                  ) : (
                    <div className="space-y-3">
                      {data.todaySchedule.slice(0, 5).map((item) => (
                        <div
                          key={item.id}
                          className="rounded-lg border border-slate-800 bg-slate-900/80 px-4 py-3"
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-mono font-semibold text-blue-300 tabular-nums">
                              {formatTimeID(item.startTime, tz)} – {formatTimeID(item.endTime, tz)}
                            </span>
                            <span className="text-slate-400">
                              {item.status === 'PENDING_APPROVAL'
                                ? 'Menunggu Approval'
                                : item.checkedIn
                                  ? 'Checked-in'
                                  : 'Terkonfirmasi'}
                            </span>
                          </div>
                          <p className="mt-1 text-sm font-semibold text-white">{item.title}</p>
                          <p className="text-xs text-slate-400">{item.organizerLabel}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="border-t border-slate-800 pt-3 flex items-center justify-between text-xs text-slate-500">
                  <span>
                    Privasi Layar:{' '}
                    {data.privacyMode === 'FULL'
                      ? 'Penuh'
                      : data.privacyMode === 'MASK_TITLE'
                        ? 'Judul Disamarkan'
                        : 'Privat Penuh'}
                  </span>
                  <span>{data.room.requiresApproval ? 'Booking Perlu Approval' : 'Booking Instan'}</span>
                </div>
              </>
            )}

            {panel === 'CHECKIN' && activeCheckinTarget && (
              <div className="flex h-full flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between border-b border-slate-800 pb-4">
                    <h2 className="text-lg font-bold text-white">Check-in Kehadiran</h2>
                    <button
                      type="button"
                      onClick={() => setPanel('HOME')}
                      className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 cursor-pointer"
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </div>

                  <div className="mt-4 rounded-lg border border-slate-800 bg-slate-900 p-4">
                    <p className="font-mono text-xs text-blue-300">{activeCheckinTarget.bookingCode}</p>
                    <p className="mt-1 text-base font-bold text-white">{activeCheckinTarget.title}</p>
                    <p className="mt-0.5 text-xs text-slate-400">
                      {formatTimeID(activeCheckinTarget.startTime, tz)} –{' '}
                      {formatTimeID(activeCheckinTarget.endTime, tz)} · {activeCheckinTarget.organizerLabel}
                    </p>
                  </div>

                  <form onSubmit={handleTouchCheckin} className="mt-5 space-y-4">
                    <div>
                      <label className="block text-sm font-medium text-slate-300 mb-2">
                        Masukkan PIN Check-in 4 Digit
                      </label>
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={6}
                        value={checkinPin}
                        onChange={(e) => setCheckinPin(e.target.value)}
                        placeholder="••••"
                        required
                        className="w-full rounded-xl border border-slate-700 bg-slate-900 px-4 py-4 text-center font-mono text-2xl tracking-[0.4em] text-white focus:border-blue-500 focus:outline-none"
                      />
                    </div>

                    {feedback && (
                      <div
                        className={`rounded-lg px-4 py-3 text-sm ${
                          feedback.kind === 'ok'
                            ? 'bg-emerald-950 text-emerald-200 border border-emerald-800'
                            : 'bg-red-950 text-red-200 border border-red-800'
                        }`}
                      >
                        {feedback.message}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={busy || transactionsDisabled}
                      className="w-full min-h-[54px] rounded-xl bg-[#1D4ED8] text-base font-bold text-white hover:bg-[#1E40AF] disabled:opacity-50 cursor-pointer"
                    >
                      {busy ? 'Memverifikasi...' : 'Konfirmasi Check-in'}
                    </button>
                  </form>
                </div>
                <p className="text-xs text-slate-500">
                  Validasi jendela check-in dan ruangan diverifikasi langsung oleh backend.
                </p>
              </div>
            )}

            {panel === 'QR' && activeCheckinTarget && (
              <div className="flex h-full flex-col justify-between">
                <div className="flex items-center justify-between border-b border-slate-800 pb-4">
                  <h2 className="text-lg font-bold text-white">QR Check-in Ruangan</h2>
                  <button
                    type="button"
                    onClick={() => setPanel('HOME')}
                    className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 cursor-pointer"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
                <div className="flex flex-col items-center justify-center py-4 text-center">
                  {qrDataUrl && (
                    <img
                      src={qrDataUrl}
                      alt="QR Check-in"
                      className="rounded-xl border-4 border-white bg-white p-2"
                    />
                  )}
                  <p className="mt-4 font-mono text-sm font-bold text-blue-300">
                    {activeCheckinTarget.bookingCode}
                  </p>
                  <p className="mt-1 text-sm text-slate-300">{activeCheckinTarget.title}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setPanel('CHECKIN')}
                  className="w-full min-h-[48px] rounded-xl border border-slate-700 bg-slate-900 text-sm font-semibold text-white cursor-pointer"
                >
                  Atau Masukkan PIN di Layar
                </button>
              </div>
            )}

            {panel === 'BOOK' && (
              <div className="flex h-full flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                    <h2 className="text-lg font-bold text-white">Booking Langsung · {data.room.code}</h2>
                    <button
                      type="button"
                      onClick={() => setPanel('HOME')}
                      className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 cursor-pointer"
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </div>

                  <form onSubmit={handleTouchBook} className="mt-4 space-y-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-400 mb-1.5">
                        Durasi Mulai Sekarang
                      </label>
                      <div className="grid grid-cols-4 gap-2">
                        {[30, 45, 60, 90].map((min) => (
                          <button
                            key={min}
                            type="button"
                            onClick={() => setBookDuration(min)}
                            className={`min-h-[44px] rounded-lg font-mono text-sm font-bold cursor-pointer ${
                              bookDuration === min
                                ? 'bg-[#1D4ED8] text-white'
                                : 'border border-slate-700 bg-slate-900 text-slate-300'
                            }`}
                          >
                            {min}m
                          </button>
                        ))}
                      </div>
                    </div>

                    <input
                      type="text"
                      required
                      value={bookTitle}
                      onChange={(e) => setBookTitle(e.target.value)}
                      placeholder="Judul / Agenda Rapat"
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                    />
                    <div className="grid grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        required
                        value={bookName}
                        onChange={(e) => setBookName(e.target.value)}
                        placeholder="Nama Pemesan"
                        className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                      />
                      <input
                        type="number"
                        min={1}
                        max={data.room.capacity}
                        value={bookAttendees}
                        onChange={(e) => setBookAttendees(Number(e.target.value))}
                        placeholder="Peserta"
                        className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2.5 font-mono text-sm text-white focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <input
                      type="email"
                      required
                      value={bookEmail}
                      onChange={(e) => setBookEmail(e.target.value)}
                      placeholder="Email Perusahaan (untuk konfirmasi)"
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                    />

                    {feedback && (
                      <div
                        className={`rounded-lg px-3.5 py-2.5 text-xs ${
                          feedback.kind === 'ok'
                            ? 'bg-emerald-950 text-emerald-200 border border-emerald-800'
                            : 'bg-red-950 text-red-200 border border-red-800'
                        }`}
                      >
                        {feedback.message}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={busy || transactionsDisabled}
                      className="w-full min-h-[50px] rounded-xl bg-[#1D4ED8] text-sm font-bold text-white hover:bg-[#1E40AF] disabled:opacity-50 cursor-pointer"
                    >
                      {busy
                        ? 'Memproses...'
                        : data.room.requiresApproval
                          ? 'Ajukan Booking (Perlu Approval)'
                          : 'Konfirmasi Booking Sekarang'}
                    </button>
                  </form>
                </div>
                <p className="text-[11px] text-slate-500">
                  Booking mengikuti aturan pencegahan konflik dan approval tenant.
                </p>
              </div>
            )}

            {panel === 'SCHEDULE' && (
              <div className="flex h-full flex-col">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <div className="flex items-center gap-2">
                    <Clock className="h-4 w-4 text-blue-400" />
                    <h2 className="text-lg font-bold text-white">Jadwal Lengkap Hari Ini</h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPanel('HOME')}
                    className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 cursor-pointer"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
                <div className="mt-4 flex-1 space-y-2.5 overflow-y-auto">
                  {data.todaySchedule.length === 0 ? (
                    <p className="text-sm text-slate-400">Ruangan kosong sepanjang hari ini.</p>
                  ) : (
                    data.todaySchedule.map((item) => (
                      <div
                        key={item.id}
                        className="rounded-lg border border-slate-800 bg-slate-900 p-3.5"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-mono font-bold text-blue-300 tabular-nums">
                            {formatTimeID(item.startTime, tz)} – {formatTimeID(item.endTime, tz)}
                          </span>
                          <span className="font-mono text-slate-400">{item.bookingCode}</span>
                        </div>
                        <p className="mt-1 text-sm font-semibold text-white">{item.title}</p>
                        <p className="text-xs text-slate-400">
                          {item.organizerLabel} ·{' '}
                          {item.status === 'PENDING_APPROVAL' ? 'Menunggu Persetujuan' : 'Terkonfirmasi'}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
