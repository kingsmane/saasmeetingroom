import React, { useMemo, useState } from 'react';
import { CalendarDays, Clock, Filter, MapPin, Plus, Users, Wrench } from 'lucide-react';
import { formatTimeID } from '../lib/api';
import type { BookingSummaryDTO, FacilityDTO, MaintenanceDTO, RoomDTO } from '../shared/types';

interface AvailabilityCalendarViewProps {
  rooms: RoomDTO[];
  facilities: FacilityDTO[];
  bookings: BookingSummaryDTO[];
  maintenances: MaintenanceDTO[];
  timezone: string;
  operatingStart: string;
  operatingEnd: string;
  onQuickBook: (roomId: number, date: string, startTime: string, endTime: string) => void;
}

function parseHour(hhmm: string, fallback: number): number {
  const h = Number(hhmm.split(':')[0]);
  return Number.isFinite(h) ? h : fallback;
}

export const AvailabilityCalendarView: React.FC<AvailabilityCalendarViewProps> = ({
  rooms,
  facilities,
  bookings,
  maintenances,
  timezone,
  operatingStart,
  operatingEnd,
  onQuickBook,
}) => {
  const [selectedDate, setSelectedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [buildingFilter, setBuildingFilter] = useState('ALL');
  const [minCapacity, setMinCapacity] = useState(1);
  const [facilityFilter, setFacilityFilter] = useState<number | 'ALL'>('ALL');

  const buildings = useMemo(
    () => Array.from(new Set(rooms.map((r) => r.building))).sort(),
    [rooms]
  );

  const startHour = Math.max(6, Math.min(20, parseHour(operatingStart, 8)));
  const endHour = Math.max(startHour + 1, Math.min(23, parseHour(operatingEnd, 18)));
  const hours = useMemo(
    () => Array.from({ length: endHour - startHour }, (_, idx) => startHour + idx),
    [startHour, endHour]
  );

  const filteredRooms = useMemo(() => {
    return rooms.filter((r) => {
      if (buildingFilter !== 'ALL' && r.building !== buildingFilter) return false;
      if (r.capacity < minCapacity) return false;
      if (facilityFilter !== 'ALL' && !r.facilities.some((f) => f.id === facilityFilter)) return false;
      return true;
    });
  }, [rooms, buildingFilter, minCapacity, facilityFilter]);

  const getSlotState = (room: RoomDTO, hour: number) => {
    const slotStart = new Date(`${selectedDate}T${String(hour).padStart(2, '0')}:00:00`);
    const slotEnd = new Date(`${selectedDate}T${String(hour + 1).padStart(2, '0')}:00:00`);

    if (room.status === 'INACTIVE') {
      return { kind: 'INACTIVE' as const, label: 'Nonaktif' };
    }
    if (room.status === 'MAINTENANCE') {
      return { kind: 'MAINTENANCE' as const, label: 'Maintenance' };
    }

    const maint = maintenances.find(
      (m) =>
        m.roomId === room.id &&
        (m.status === 'SCHEDULED' || m.status === 'IN_PROGRESS') &&
        new Date(m.startTime) < slotEnd &&
        new Date(m.endTime) > slotStart
    );
    if (maint) {
      return { kind: 'MAINTENANCE' as const, label: `Maintenance: ${maint.reason}` };
    }

    const booking = bookings.find(
      (b) =>
        b.roomId === room.id &&
        (b.status === 'CONFIRMED' || b.status === 'PENDING_APPROVAL') &&
        new Date(b.startTime) < slotEnd &&
        new Date(b.endTime) > slotStart
    );
    if (booking) {
      return {
        kind: booking.status === 'PENDING_APPROVAL' ? ('PENDING' as const) : ('BOOKED' as const),
        label: booking.title,
        sub: `${formatTimeID(booking.startTime, timezone)}–${formatTimeID(booking.endTime, timezone)} · ${booking.organizerName}`,
        booking,
      };
    }

    return { kind: 'FREE' as const, label: 'Tersedia' };
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-950">Kalender Ketersediaan Ruangan</h1>
          <p className="mt-1 text-sm text-slate-600">
            Pantau slot waktu seluruh ruang rapat secara visual ({timezone}) dan klik slot kosong untuk booking langsung.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs font-medium">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-emerald-700">
            <span className="h-2 w-2 rounded-full bg-emerald-500" /> Tersedia
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-blue-700">
            <span className="h-2 w-2 rounded-full bg-blue-600" /> Terkonfirmasi
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-amber-700">
            <span className="h-2 w-2 rounded-full bg-amber-500" /> Pending
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-rose-700">
            <span className="h-2 w-2 rounded-full bg-rose-500" /> Maintenance
          </span>
        </div>
      </div>

      {/* Filter Bar (PRD 7.8) */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-700">
            <CalendarDays className="h-3.5 w-3.5 text-slate-400" /> Tanggal
          </label>
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-700">
            <MapPin className="h-3.5 w-3.5 text-slate-400" /> Lokasi / Gedung
          </label>
          <select
            value={buildingFilter}
            onChange={(e) => setBuildingFilter(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="ALL">Semua Gedung</option>
            {buildings.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-700">
            <Users className="h-3.5 w-3.5 text-slate-400" /> Min. Kapasitas
          </label>
          <input
            type="number"
            min={1}
            max={200}
            value={minCapacity}
            onChange={(e) => setMinCapacity(Math.max(1, Number(e.target.value) || 1))}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-700">
            <Filter className="h-3.5 w-3.5 text-slate-400" /> Fasilitas
          </label>
          <select
            value={facilityFilter}
            onChange={(e) => setFacilityFilter(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="ALL">Semua Fasilitas</option>
            {facilities.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Hourly Timeline Grid */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
        <table className="min-w-[900px] w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50">
              <th className="sticky left-0 z-10 w-56 border-r border-slate-200 bg-slate-50 px-4 py-3 font-semibold text-slate-700">
                Ruangan ({filteredRooms.length})
              </th>
              {hours.map((h) => (
                <th
                  key={h}
                  className="border-r border-slate-200 px-2 py-3 text-center font-mono font-semibold text-slate-600 last:border-r-0"
                >
                  {String(h).padStart(2, '0')}:00
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {filteredRooms.length === 0 ? (
              <tr>
                <td colSpan={hours.length + 1} className="px-4 py-10 text-center text-sm text-slate-500">
                  Tidak ada ruangan yang cocok dengan filter pencarian.
                </td>
              </tr>
            ) : (
              filteredRooms.map((room) => (
                <tr key={room.id} className="hover:bg-slate-50/50">
                  <td className="sticky left-0 z-10 border-r border-slate-200 bg-white px-4 py-3 align-top">
                    <div className="font-semibold text-slate-900">{room.name}</div>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      <span className="font-mono">{room.code}</span> · {room.building}, {room.floor} · {room.capacity} org
                    </div>
                  </td>
                  {hours.map((h) => {
                    const state = getSlotState(room, h);
                    const startStr = `${String(h).padStart(2, '0')}:00`;
                    const endStr = `${String(h + 1).padStart(2, '0')}:00`;

                    if (state.kind === 'FREE') {
                      return (
                        <td key={h} className="border-r border-slate-100 p-1 last:border-r-0">
                          <button
                            type="button"
                            onClick={() => onQuickBook(room.id, selectedDate, startStr, endStr)}
                            title={`Booking ${room.name} (${startStr}–${endStr})`}
                            className="group flex h-12 w-full items-center justify-center rounded-md border border-dashed border-emerald-200 bg-emerald-50/40 text-emerald-700 transition hover:border-emerald-400 hover:bg-emerald-100 cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5 opacity-0 transition group-hover:opacity-100" />
                          </button>
                        </td>
                      );
                    }

                    if (state.kind === 'BOOKED') {
                      return (
                        <td key={h} className="border-r border-slate-100 p-1 last:border-r-0">
                          <div
                            title={`${state.label} (${state.sub})`}
                            className="flex h-12 flex-col justify-center rounded-md border border-blue-200 bg-blue-600/10 px-1.5 text-[10px] text-blue-900"
                          >
                            <span className="truncate font-semibold">{state.label}</span>
                            <span className="truncate text-[9px] text-blue-700">{state.booking.organizerName}</span>
                          </div>
                        </td>
                      );
                    }

                    if (state.kind === 'PENDING') {
                      return (
                        <td key={h} className="border-r border-slate-100 p-1 last:border-r-0">
                          <div
                            title={`Menunggu Approval: ${state.label}`}
                            className="flex h-12 flex-col justify-center rounded-md border border-amber-300 bg-amber-50 px-1.5 text-[10px] text-amber-900"
                          >
                            <span className="truncate font-semibold">{state.label}</span>
                            <span className="truncate text-[9px] text-amber-700">Pending</span>
                          </div>
                        </td>
                      );
                    }

                    return (
                      <td key={h} className="border-r border-slate-100 p-1 last:border-r-0">
                        <div
                          title={state.label}
                          className="flex h-12 items-center justify-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-1 text-[10px] font-medium text-rose-700"
                        >
                          {state.kind === 'MAINTENANCE' ? <Wrench className="h-3 w-3 shrink-0" /> : <Clock className="h-3 w-3 shrink-0" />}
                          <span className="truncate">{state.kind === 'MAINTENANCE' ? 'Maint.' : 'Off'}</span>
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
