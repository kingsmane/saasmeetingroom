import React, { useState } from 'react';
import { X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { BookingSummaryDTO, RoomDTO } from '../shared/types';

interface BookingModalProps {
  rooms: RoomDTO[];
  editingBooking?: BookingSummaryDTO | null;
  initialRoomId?: number;
  initialDate?: string;
  initialStartTime?: string;
  initialEndTime?: string;
  onClose: () => void;
  onCreated: () => void;
}

function toLocalDateStr(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const BookingModal: React.FC<BookingModalProps> = ({
  rooms,
  editingBooking,
  initialRoomId,
  initialDate,
  initialStartTime,
  initialEndTime,
  onClose,
  onCreated,
}) => {
  const activeRooms = rooms.filter((r) => r.status === 'ACTIVE');
  const defaultRoomId = editingBooking?.roomId || initialRoomId || activeRooms[0]?.id || 0;

  const now = new Date();
  const nextHalfHour = new Date(Math.ceil(now.getTime() / (30 * 60_000)) * (30 * 60_000));
  const plusOneHour = new Date(nextHalfHour.getTime() + 60 * 60_000);
  const pad2 = (n: number) => String(n).padStart(2, '0');

  const editStart = editingBooking ? new Date(editingBooking.startTime) : null;
  const editEnd = editingBooking ? new Date(editingBooking.endTime) : null;

  const [roomId, setRoomId] = useState<number>(defaultRoomId);
  const [date, setDate] = useState(
    editStart ? toLocalDateStr(editStart) : initialDate || toLocalDateStr(nextHalfHour)
  );
  const [startClock, setStartClock] = useState(
    editStart
      ? `${pad2(editStart.getHours())}:${pad2(editStart.getMinutes())}`
      : initialStartTime || `${pad2(nextHalfHour.getHours())}:${pad2(nextHalfHour.getMinutes())}`
  );
  const [endClock, setEndClock] = useState(
    editEnd
      ? `${pad2(editEnd.getHours())}:${pad2(editEnd.getMinutes())}`
      : initialEndTime || `${pad2(plusOneHour.getHours())}:${pad2(plusOneHour.getMinutes())}`
  );
  const [title, setTitle] = useState(editingBooking?.title || '');
  const [description, setDescription] = useState(editingBooking?.description || '');
  const [attendeeCount, setAttendeeCount] = useState(editingBooking?.attendeeCount || 4);
  const [attendeesText, setAttendeesText] = useState('');
  const [department, setDepartment] = useState(editingBooking?.department || 'Product & Engineering');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedRoom = rooms.find((r) => r.id === roomId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const startDt = new Date(`${date}T${startClock}:00`);
    const endDt = new Date(`${date}T${endClock}:00`);
    if (isNaN(startDt.getTime()) || isNaN(endDt.getTime()) || startDt >= endDt) {
      setError('Waktu mulai rapat harus lebih awal daripada waktu selesai.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = editingBooking ? `/api/bookings/${editingBooking.id}` : '/api/bookings';
      const method = editingBooking ? 'PUT' : 'POST';
      await apiFetch(endpoint, {
        method,
        body: JSON.stringify({
          roomId,
          title,
          description,
          startTime: startDt.toISOString(),
          endTime: endDt.toISOString(),
          attendeeCount: Number(attendeeCount),
          attendees: attendeesText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          department,
        }),
      });
      onCreated();
      onClose();
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : editingBooking
          ? 'Gagal mengubah jadwal booking.'
          : 'Gagal membuat booking ruangan.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-xl rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="text-lg font-bold text-slate-950">
              {editingBooking ? `Ubah Jadwal (${editingBooking.bookingCode})` : 'Buat Booking Ruang Rapat'}
            </h2>
            <p className="text-xs text-slate-500">
              Pencegahan konflik jadwal diverifikasi secara transaksional di server.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Ruang Rapat</label>
            <select
              value={roomId}
              onChange={(e) => setRoomId(Number(e.target.value))}
              required
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
            >
              {activeRooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.code} — {r.name} ({r.floor}, maks. {r.capacity} orang)
                  {r.requiresApproval ? ' [Perlu Approval]' : ''}
                </option>
              ))}
            </select>
            {selectedRoom?.requiresApproval && (
              <p className="mt-1 text-xs text-amber-700">
                Ruangan ini memerlukan persetujuan Approver sebelum status berubah menjadi Terkonfirmasi.
              </p>
            )}
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Judul / Agenda Rapat</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Contoh: Review Arsitektur Infrastruktur Q4"
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Tanggal</label>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Mulai</label>
              <input
                type="time"
                required
                value={startClock}
                onChange={(e) => setStartClock(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Selesai</label>
              <input
                type="time"
                required
                value={endClock}
                onChange={(e) => setEndClock(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Jumlah Peserta (maks. {selectedRoom?.capacity ?? 50})
              </label>
              <input
                type="number"
                min={1}
                max={selectedRoom?.capacity ?? 500}
                required
                value={attendeeCount}
                onChange={(e) => setAttendeeCount(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2 font-mono text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Departemen</label>
              <input
                type="text"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Daftar Peserta (pisahkan dengan koma, opsional)
            </label>
            <input
              type="text"
              value={attendeesText}
              onChange={(e) => setAttendeesText(e.target.value)}
              placeholder="Budi Santoso, Ratna Wijaya, Dimas Pratama"
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Catatan (opsional)</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Kebutuhan tambahan atau agenda ringkas..."
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting || activeRooms.length === 0}
              className="rounded-lg bg-[#1D4ED8] px-5 py-2 text-sm font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Memeriksa & Menyimpan...' : 'Simpan Booking'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
