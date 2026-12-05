import React, { useState } from 'react';
import { Copy, ExternalLink, Monitor, Plus, ShieldOff, Wrench, X } from 'lucide-react';
import { apiFetch, formatDateTimeID } from '../lib/api';
import type {
  DisplayDeviceDTO,
  DisplayPrivacy,
  FacilityDTO,
  MaintenanceDTO,
  RoomCategoryDTO,
  RoomDTO,
  RoomStatus,
} from '../shared/types';

interface RoomsAndFacilitiesViewProps {
  section: 'rooms' | 'maintenance' | 'displays';
  rooms: RoomDTO[];
  categories: RoomCategoryDTO[];
  facilities: FacilityDTO[];
  maintenances: MaintenanceDTO[];
  devices: DisplayDeviceDTO[];
  timezone: string;
  canManage: boolean;
  onRefresh: () => void;
  onLaunchDisplay: (token: string) => void;
  onLaunchRoomDisplay?: (roomId: number) => void;
}

const PHOTO_PRESETS = [
  { label: 'Executive Boardroom', url: '/src/assets/images/room_executive_boardroom_1796021792946.jpg' },
  { label: 'Collaboration Studio', url: '/src/assets/images/room_collab_studio_1796021793461.jpg' },
  { label: 'Huddle Pod', url: '/src/assets/images/room_huddle_pod_1796021794533.jpg' },
  { label: 'Townhall Auditorium', url: '/src/assets/images/room_townhall_auditorium_1796021794644.jpg' },
];

export const RoomsAndFacilitiesView: React.FC<RoomsAndFacilitiesViewProps> = ({
  section,
  rooms,
  categories,
  facilities,
  maintenances,
  devices,
  timezone,
  canManage,
  onRefresh,
  onLaunchDisplay,
  onLaunchRoomDisplay,
}) => {
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Room create/edit modal state
  const [roomModalOpen, setRoomModalOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState<RoomDTO | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [building, setBuilding] = useState('Menara Sudirman');
  const [floor, setFloor] = useState('Lantai 10');
  const [capacity, setCapacity] = useState(8);
  const [categoryId, setCategoryId] = useState<number | ''>('');
  const [status, setStatus] = useState<RoomStatus>('ACTIVE');
  const [requiresApproval, setRequiresApproval] = useState(false);
  const [displayPrivacy, setDisplayPrivacy] = useState<DisplayPrivacy>('INHERIT');
  const [photoUrl, setPhotoUrl] = useState(PHOTO_PRESETS[1].url);
  const [selectedFacIds, setSelectedFacIds] = useState<number[]>([]);
  const [description, setDescription] = useState('');

  // Facility quick add
  const [newFacName, setNewFacName] = useState('');

  // Room Category CRUD (PRD 4.1 & 7.6)
  const [newCatName, setNewCatName] = useState('');
  const [newCatDesc, setNewCatDesc] = useState('');
  const [newCatApproval, setNewCatApproval] = useState(false);

  // Maintenance form
  const [maintRoomId, setMaintRoomId] = useState<number>(rooms[0]?.id || 0);
  const [maintReason, setMaintReason] = useState('');
  const [maintPic, setMaintPic] = useState('');
  const [maintStart, setMaintStart] = useState('');
  const [maintEnd, setMaintEnd] = useState('');

  // Display pairing form
  const [pairRoomId, setPairRoomId] = useState<number>(rooms[0]?.id || 0);
  const [pairDeviceName, setPairDeviceName] = useState('');
  const [newlyPaired, setNewlyPaired] = useState<{
    roomCode: string;
    roomName: string;
    deviceName: string;
    rawToken: string;
  } | null>(null);

  const openRoomModal = (room?: RoomDTO) => {
    if (room) {
      setEditingRoom(room);
      setCode(room.code);
      setName(room.name);
      setBuilding(room.building);
      setFloor(room.floor);
      setCapacity(room.capacity);
      setCategoryId(room.categoryId || '');
      setStatus(room.status);
      setRequiresApproval(room.requiresApproval);
      setDisplayPrivacy(room.displayPrivacy);
      setPhotoUrl(room.photoUrl || PHOTO_PRESETS[1].url);
      setSelectedFacIds(room.facilities.map((f) => f.id));
      setDescription(room.description);
    } else {
      setEditingRoom(null);
      setCode(`MR-0${rooms.length + 1}`);
      setName('');
      setBuilding('Menara Sudirman');
      setFloor('Lantai 10');
      setCapacity(8);
      setCategoryId(categories[0]?.id || '');
      setStatus('ACTIVE');
      setRequiresApproval(false);
      setDisplayPrivacy('INHERIT');
      setPhotoUrl(PHOTO_PRESETS[1].url);
      setSelectedFacIds(facilities.slice(0, 2).map((f) => f.id));
      setDescription('');
    }
    setRoomModalOpen(true);
  };

  const handleSaveRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      const payload = {
        code,
        name,
        building,
        floor,
        capacity: Number(capacity),
        categoryId: categoryId === '' ? null : Number(categoryId),
        status,
        requiresApproval,
        displayPrivacy,
        photoUrl,
        facilityIds: selectedFacIds,
        description,
      };
      if (editingRoom) {
        await apiFetch(`/api/rooms/${editingRoom.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setNotice({ kind: 'ok', text: `Ruangan ${code} berhasil diperbarui.` });
      } else {
        await apiFetch('/api/rooms', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setNotice({ kind: 'ok', text: `Ruangan ${code} berhasil ditambahkan.` });
      }
      setRoomModalOpen(false);
      onRefresh();
    } catch (err: unknown) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Gagal menyimpan ruangan.' });
    }
  };

  const handleAddFacility = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFacName.trim()) return;
    try {
      await apiFetch('/api/facilities', {
        method: 'POST',
        body: JSON.stringify({ name: newFacName.trim(), iconKey: 'monitor', conditionStatus: 'GOOD' }),
      });
      setNewFacName('');
      setNotice({ kind: 'ok', text: 'Master fasilitas berhasil ditambahkan.' });
      onRefresh();
    } catch (err: unknown) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Gagal menambah fasilitas.' });
    }
  };

  const handleUpdateFacCondition = async (facId: number, conditionStatus: string) => {
    try {
      await apiFetch(`/api/facilities/${facId}`, {
        method: 'PATCH',
        body: JSON.stringify({ conditionStatus }),
      });
      onRefresh();
    } catch {
      // ignore
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    try {
      await apiFetch('/api/room-categories', {
        method: 'POST',
        body: JSON.stringify({
          name: newCatName.trim(),
          description: newCatDesc.trim(),
          requiresApprovalDefault: newCatApproval,
        }),
      });
      setNewCatName('');
      setNewCatDesc('');
      setNewCatApproval(false);
      setNotice({ kind: 'ok', text: 'Kategori ruangan berhasil ditambahkan.' });
      onRefresh();
    } catch (err: unknown) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Gagal menambah kategori ruangan.' });
    }
  };

  const handleToggleCategoryApproval = async (cat: RoomCategoryDTO) => {
    try {
      await apiFetch(`/api/room-categories/${cat.id}`, {
        method: 'PUT',
        body: JSON.stringify({ requiresApprovalDefault: !cat.requiresApprovalDefault }),
      });
      onRefresh();
    } catch {
      // ignore
    }
  };

  const handleDeleteCategory = async (catId: number) => {
    try {
      await apiFetch(`/api/room-categories/${catId}`, { method: 'DELETE' });
      setNotice({ kind: 'ok', text: 'Kategori ruangan dihapus.' });
      onRefresh();
    } catch (err: unknown) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Gagal menghapus kategori.' });
    }
  };

  const handleCreateMaintenance = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      const targetRoomId = maintRoomId || rooms[0]?.id;
      const res = await apiFetch<{ affectedBookingsCount: number }>('/api/maintenance', {
        method: 'POST',
        body: JSON.stringify({
          roomId: targetRoomId,
          reason: maintReason,
          picName: maintPic,
          startTime: new Date(maintStart).toISOString(),
          endTime: new Date(maintEnd).toISOString(),
        }),
      });
      setMaintReason('');
      setMaintPic('');
      setNotice({
        kind: 'ok',
        text:
          res.affectedBookingsCount > 0
            ? `Jadwal maintenance disimpan. ${res.affectedBookingsCount} pemesan terdampak telah diberi notifikasi.`
            : 'Jadwal pemeliharaan disimpan dan otomatis memblokir booking baru pada periode tersebut.',
      });
      onRefresh();
    } catch (err: unknown) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Gagal menyimpan maintenance.' });
    }
  };

  const handlePairDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      const targetRoomId = pairRoomId || rooms[0]?.id;
      const res = await apiFetch<{
        device: { roomCode: string; roomName: string; deviceName: string };
        rawToken: string;
      }>('/api/display-devices', {
        method: 'POST',
        body: JSON.stringify({ roomId: targetRoomId, deviceName: pairDeviceName.trim() }),
      });
      setNewlyPaired({
        roomCode: res.device.roomCode,
        roomName: res.device.roomName,
        deviceName: res.device.deviceName,
        rawToken: res.rawToken,
      });
      setPairDeviceName('');
      onRefresh();
    } catch (err: unknown) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Gagal memasangkan perangkat.' });
    }
  };

  const handleRevokeDevice = async (deviceId: number) => {
    try {
      await apiFetch(`/api/display-devices/${deviceId}/revoke`, { method: 'POST' });
      setNotice({
        kind: 'ok',
        text: 'Token perangkat dicabut. Layar terkait langsung terputus tanpa mengubah data booking.',
      });
      onRefresh();
    } catch (err: unknown) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Gagal mencabut token.' });
    }
  };

  if (section === 'rooms') {
    return (
      <div className="space-y-8">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-950">Ruang Rapat & Master Fasilitas</h1>
            <p className="mt-1 text-sm text-slate-600">
              Kelola kapasitas, kebijakan approval, privasi layar 16:9, serta daftar fasilitas setiap ruangan.
            </p>
          </div>
          {canManage && (
            <button
              type="button"
              onClick={() => openRoomModal()}
              className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1E40AF] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Tambah Ruangan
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

        {/* Rooms Grid */}
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          {rooms.map((r) => (
            <div key={r.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="grid grid-cols-1 sm:grid-cols-12">
                <div className="sm:col-span-5 bg-slate-100">
                  {r.photoUrl ? (
                    <img
                      src={r.photoUrl}
                      alt={r.name}
                      referrerPolicy="no-referrer"
                      className="h-48 w-full object-cover sm:h-full"
                    />
                  ) : (
                    <div className="flex h-48 items-center justify-center text-xs text-slate-400 sm:h-full">
                      {r.code}
                    </div>
                  )}
                </div>
                <div className="flex flex-col justify-between p-5 sm:col-span-7">
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                      <span className="font-mono font-semibold text-slate-800">{r.code}</span>
                      <span
                        className={`font-semibold ${
                          r.status === 'ACTIVE'
                            ? 'text-emerald-700'
                            : r.status === 'MAINTENANCE'
                              ? 'text-amber-700'
                              : 'text-slate-500'
                        }`}
                      >
                        {r.status}
                      </span>
                    </div>
                    <h3 className="mt-1 text-lg font-bold text-slate-950">{r.name}</h3>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {r.building} · {r.floor} · <span className="font-mono">{r.capacity}</span> orang ·{' '}
                      {r.categoryName}
                    </p>
                    <p className="mt-2 text-xs leading-relaxed text-slate-600 line-clamp-2">
                      {r.description || 'Ruang rapat perusahaan standar Enterprise.'}
                    </p>
                    <p className="mt-2.5 text-xs text-slate-500">
                      Fasilitas:{' '}
                      <span className="text-slate-800">
                        {r.facilities.length > 0 ? r.facilities.map((f) => f.name).join(' · ') : 'Standar'}
                      </span>
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Kebijakan: {r.requiresApproval ? 'Perlu Approval' : 'Booking Instan'} · Privasi Layar:{' '}
                      {r.displayPrivacy}
                    </p>
                  </div>

                  {canManage && (
                    <div className="mt-4 flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                      <button
                        type="button"
                        onClick={() => openRoomModal(r)}
                        className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        Edit Ruangan
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Master Facilities Section */}
        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-lg font-bold text-slate-950">Master Fasilitas Ruangan</h2>
              <p className="text-xs text-slate-500">
                Kelola inventaris peralatan rapat dan status kondisinya.
              </p>
            </div>
            {canManage && (
              <form onSubmit={handleAddFacility} className="flex items-center gap-2">
                <input
                  type="text"
                  value={newFacName}
                  onChange={(e) => setNewFacName(e.target.value)}
                  placeholder="Tambah fasilitas baru..."
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                >
                  Simpan
                </button>
              </form>
            )}
          </div>

          <div className="mt-4 divide-y divide-slate-100">
            {facilities.map((f) => (
              <div key={f.id} className="flex items-center justify-between py-2.5 text-sm">
                <span className="font-medium text-slate-900">{f.name}</span>
                {canManage ? (
                  <select
                    value={f.conditionStatus}
                    onChange={(e) => handleUpdateFacCondition(f.id, e.target.value)}
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700"
                  >
                    <option value="GOOD">Baik (GOOD)</option>
                    <option value="NEEDS_CHECK">Perlu Cek</option>
                    <option value="OUT_OF_ORDER">Rusak</option>
                  </select>
                ) : (
                  <span className="text-xs text-slate-600">{f.conditionStatus}</span>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Master Kategori Ruangan (PRD 4.1 & 7.6) */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-950">Master Kategori Ruangan</h2>
              <p className="text-xs text-slate-500">
                Kelompokkan ruangan (mis. Boardroom, Huddle, Auditorium) beserta aturan default approval.
              </p>
            </div>
          </div>

          {canManage && (
            <form onSubmit={handleAddCategory} className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-12">
              <input
                type="text"
                required
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="Nama kategori (mis. Executive)"
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm sm:col-span-4"
              />
              <input
                type="text"
                value={newCatDesc}
                onChange={(e) => setNewCatDesc(e.target.value)}
                placeholder="Deskripsi singkat (opsional)"
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm sm:col-span-4"
              />
              <label className="flex items-center gap-1.5 text-xs text-slate-700 sm:col-span-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newCatApproval}
                  onChange={(e) => setNewCatApproval(e.target.checked)}
                />
                Wajib Approval
              </label>
              <button
                type="submit"
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 sm:col-span-2 cursor-pointer"
              >
                + Kategori
              </button>
            </form>
          )}

          <div className="mt-4 divide-y divide-slate-100">
            {categories.length === 0 ? (
              <p className="py-3 text-xs text-slate-500">Belum ada kategori ruangan.</p>
            ) : (
              categories.map((cat) => (
                <div key={cat.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                  <div>
                    <span className="font-semibold text-slate-900">{cat.name}</span>
                    {cat.description && <span className="ml-2 text-xs text-slate-500">— {cat.description}</span>}
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        cat.requiresApprovalDefault
                          ? 'bg-amber-50 text-amber-700 border border-amber-200'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {cat.requiresApprovalDefault ? 'Wajib Approval' : 'Otomatis Confirmed'}
                    </span>
                    {canManage && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleToggleCategoryApproval(cat)}
                          className="rounded border border-slate-300 px-2 py-0.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          Ubah Approval
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCategory(cat.id)}
                          className="rounded border border-red-200 px-2 py-0.5 text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                        >
                          Hapus
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Room Modal */}
        {roomModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
            <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
              <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
                <h2 className="text-lg font-bold text-slate-950">
                  {editingRoom ? `Edit Ruangan ${editingRoom.code}` : 'Tambah Ruang Rapat Baru'}
                </h2>
                <button
                  type="button"
                  onClick={() => setRoomModalOpen(false)}
                  className="rounded p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <form onSubmit={handleSaveRoom} className="space-y-4 p-6">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Kode Ruang</label>
                    <input
                      type="text"
                      required
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Ruang</label>
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Gedung</label>
                    <input
                      type="text"
                      required
                      value={building}
                      onChange={(e) => setBuilding(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Lantai</label>
                    <input
                      type="text"
                      required
                      value={floor}
                      onChange={(e) => setFloor(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Kapasitas</label>
                    <input
                      type="number"
                      min={1}
                      max={500}
                      required
                      value={capacity}
                      onChange={(e) => setCapacity(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Kategori</label>
                    <select
                      value={categoryId}
                      onChange={(e) => setCategoryId(e.target.value ? Number(e.target.value) : '')}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      <option value="">Umum</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Status Ruang</label>
                    <select
                      value={status}
                      onChange={(e) => setStatus(e.target.value as RoomStatus)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      <option value="ACTIVE">Aktif</option>
                      <option value="MAINTENANCE">Maintenance</option>
                      <option value="INACTIVE">Nonaktif</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Privasi Layar 16:9</label>
                    <select
                      value={displayPrivacy}
                      onChange={(e) => setDisplayPrivacy(e.target.value as DisplayPrivacy)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      <option value="INHERIT">Ikuti Tenant</option>
                      <option value="FULL">Tampil Penuh</option>
                      <option value="MASK_TITLE">Samarkan Judul</option>
                      <option value="MASK_ALL">Privat Penuh</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Foto Ruangan</label>
                  <select
                    value={photoUrl}
                    onChange={(e) => setPhotoUrl(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {PHOTO_PRESETS.map((p) => (
                      <option key={p.url} value={p.url}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Fasilitas Terhubung</label>
                  <div className="flex flex-wrap gap-2">
                    {facilities.map((f) => {
                      const active = selectedFacIds.includes(f.id);
                      return (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() =>
                            setSelectedFacIds((prev) =>
                              active ? prev.filter((id) => id !== f.id) : [...prev, f.id]
                            )
                          }
                          className={`rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                            active
                              ? 'border-[#1D4ED8] bg-blue-50 text-[#1D4ED8]'
                              : 'border-slate-300 bg-white text-slate-600'
                          }`}
                        >
                          {f.name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <label className="flex items-center gap-2 text-sm text-slate-800">
                  <input
                    type="checkbox"
                    checked={requiresApproval}
                    onChange={(e) => setRequiresApproval(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#1D4ED8]"
                  />
                  Wajibkan persetujuan Approver sebelum booking dikonfirmasi
                </label>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Deskripsi</label>
                  <textarea
                    rows={2}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>

                <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
                  <button
                    type="button"
                    onClick={() => setRoomModalOpen(false)}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="rounded-lg bg-[#1D4ED8] px-5 py-2 text-sm font-semibold text-white hover:bg-[#1E40AF] cursor-pointer"
                  >
                    Simpan Ruangan
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (section === 'maintenance') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-950">Pemeliharaan Ruang (Maintenance)</h1>
          <p className="mt-1 text-sm text-slate-600">
            Jadwal pemeliharaan otomatis memblokir pemesanan baru pada slot waktu terkait dan memberi notifikasi pada pemesan terdampak.
          </p>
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

        {canManage && (
          <form
            onSubmit={handleCreateMaintenance}
            className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-6 md:grid-cols-12"
          >
            <div className="md:col-span-4">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Ruangan</label>
              <select
                value={maintRoomId || rooms[0]?.id || 0}
                onChange={(e) => setMaintRoomId(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.code} — {r.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-4">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Alasan Pemeliharaan</label>
              <input
                type="text"
                required
                value={maintReason}
                onChange={(e) => setMaintReason(e.target.value)}
                placeholder="Contoh: Servis AC & kalibrasi audio"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="md:col-span-4">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Penanggung Jawab (PIC)</label>
              <input
                type="text"
                required
                value={maintPic}
                onChange={(e) => setMaintPic(e.target.value)}
                placeholder="Nama teknisi / vendor"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="md:col-span-5">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Waktu Mulai</label>
              <input
                type="datetime-local"
                required
                value={maintStart}
                onChange={(e) => setMaintStart(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
              />
            </div>
            <div className="md:col-span-5">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Waktu Selesai</label>
              <input
                type="datetime-local"
                required
                value={maintEnd}
                onChange={(e) => setMaintEnd(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
              />
            </div>
            <div className="flex items-end md:col-span-2">
              <button
                type="submit"
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1E40AF] cursor-pointer"
              >
                <Wrench className="h-4 w-4" />
                Jadwalkan
              </button>
            </div>
          </form>
        )}

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="px-4 py-3">Ruangan</th>
                  <th className="px-4 py-3">Alasan & PIC</th>
                  <th className="px-4 py-3">Periode</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {maintenances.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-500">
                      Belum ada riwayat pemeliharaan ruangan.
                    </td>
                  </tr>
                ) : (
                  maintenances.map((m) => (
                    <tr key={m.id}>
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {m.roomName} <span className="font-mono text-xs text-slate-500">({m.roomCode})</span>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">{m.reason}</p>
                        <p className="text-xs text-slate-500">PIC: {m.picName}</p>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-700">
                        {formatDateTimeID(m.startTime, timezone)} – {formatDateTimeID(m.endTime, timezone)}
                      </td>
                      <td className="px-4 py-3 text-xs font-semibold text-slate-800">{m.status}</td>
                      <td className="px-4 py-3 text-right">
                        {canManage && (m.status === 'SCHEDULED' || m.status === 'IN_PROGRESS') && (
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/api/maintenance/${m.id}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ status: 'COMPLETED' }),
                              });
                              onRefresh();
                            }}
                            className="rounded-md border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            Tandai Selesai
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // Meeting Room Display Device Pairing & Kiosk Launcher (PRD 7.16)
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-950">
          Meeting Room Display (Touchscreen 16:9)
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Pantau status jadwal ruangan secara live dan pasangkan satu perangkat display dengan satu ruangan menggunakan device token terbatas.
        </p>
      </div>

      {/* Live Status & Jadwal Ruangan untuk Display 16:9 */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {rooms.map((r) => {
          const activeSchedule = r.currentBooking || r.nextBooking;
          const badgeColor =
            r.liveState === 'OCCUPIED'
              ? 'border-red-200 bg-red-50 text-red-700'
              : r.liveState === 'UPCOMING'
              ? 'border-amber-200 bg-amber-50 text-amber-700'
              : r.liveState === 'MAINTENANCE'
              ? 'border-slate-300 bg-slate-100 text-slate-700'
              : 'border-emerald-200 bg-emerald-50 text-emerald-700';

          return (
            <div key={r.id} className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-mono text-xs font-semibold text-[#1D4ED8]">{r.code}</p>
                    <h3 className="text-base font-bold text-slate-950">{r.name}</h3>
                    <p className="text-xs text-slate-500">
                      {r.building}, {r.floor} · {r.capacity} orang
                    </p>
                  </div>
                  <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${badgeColor}`}>
                    {r.liveState}
                  </span>
                </div>

                <div className="mt-3 rounded-lg bg-slate-50 p-3 text-xs">
                  {activeSchedule ? (
                    <>
                      <p className="font-semibold text-slate-500">
                        {r.currentBooking ? 'SEDANG BERLANGSUNG' : 'TERJADWAL BERIKUTNYA'}
                      </p>
                      <p className="mt-0.5 font-semibold text-slate-900">{activeSchedule.title}</p>
                      <p className="mt-0.5 font-mono text-slate-600">
                        {formatDateTimeID(activeSchedule.startTime, timezone)} · {activeSchedule.organizerName}
                      </p>
                    </>
                  ) : (
                    <p className="text-slate-500">Belum ada jadwal rapat aktif atau mendatang untuk ruangan ini.</p>
                  )}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap justify-end gap-2">
                {onLaunchRoomDisplay && (
                  <button
                    type="button"
                    onClick={() => onLaunchRoomDisplay(r.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
                  >
                    <Monitor className="h-3.5 w-3.5" />
                    Buka Layar (Tanpa Pairing)
                  </button>
                )}
                {canManage && (
                  <button
                    type="button"
                    onClick={async () => {
                      setNotice(null);
                      try {
                        const res = await apiFetch<{
                          device: { roomCode: string; roomName: string; deviceName: string };
                          rawToken: string;
                        }>('/api/display-devices', {
                          method: 'POST',
                          body: JSON.stringify({
                            roomId: r.id,
                            deviceName: `Panel 16:9 — ${r.code}`,
                          }),
                        });
                        setNewlyPaired({
                          roomCode: res.device.roomCode,
                          roomName: res.device.roomName,
                          deviceName: res.device.deviceName,
                          rawToken: res.rawToken,
                        });
                        onRefresh();
                        onLaunchDisplay(res.rawToken);
                      } catch (err: unknown) {
                        setNotice({
                          kind: 'err',
                          text: err instanceof Error ? err.message : 'Gagal membuka layar 16:9.',
                        });
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-950 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Pairing & Buka
                  </button>
                )}
              </div>
            </div>
          );
        })}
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

      {canManage && (
        <form
          onSubmit={handlePairDevice}
          className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-6 md:grid-cols-12"
        >
          <div className="md:col-span-5">
            <label className="block text-xs font-semibold text-slate-700 mb-1">Pilih Ruangan (1:1 Pairing)</label>
            <select
              value={pairRoomId || rooms[0]?.id || 0}
              onChange={(e) => setPairRoomId(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.code} — {r.name} ({r.floor})
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-5">
            <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Perangkat Layar</label>
            <input
              type="text"
              required
              value={pairDeviceName}
              onChange={(e) => setPairDeviceName(e.target.value)}
              placeholder="Contoh: Panel Koridor Lantai 18 — Garuda"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex items-end md:col-span-2">
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1E40AF] cursor-pointer"
            >
              <Monitor className="h-4 w-4" />
              Pairing
            </button>
          </div>
        </form>
      )}

      {newlyPaired && (
        <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-6">
          <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
            <div>
              <p className="text-xs font-semibold text-[#1D4ED8]">
                PAIRING BERHASIL · TOKEN PERANGKAT TERBATAS (HANYA DITAMPILKAN SEKALI)
              </p>
              <h3 className="mt-1 text-lg font-bold text-slate-950">
                {newlyPaired.deviceName} → {newlyPaired.roomCode} ({newlyPaired.roomName})
              </h3>
              <p className="mt-2 font-mono text-xs text-slate-700 break-all">
                Token: {newlyPaired.rawToken}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const kioskUrl = `${window.location.origin}/display/room/${newlyPaired.roomCode}#token=${newlyPaired.rawToken}`;
                  navigator.clipboard?.writeText(kioskUrl);
                  setNotice({ kind: 'ok', text: 'URL Kiosk 16:9 telah disalin ke clipboard.' });
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5" />
                Salin URL Kiosk
              </button>
              <button
                type="button"
                onClick={() => onLaunchDisplay(newlyPaired.rawToken)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-950 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Buka Layar 16:9 Sekarang
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">Perangkat</th>
                <th className="px-4 py-3">Ruang Terpasang</th>
                <th className="px-4 py-3">Prefix Token</th>
                <th className="px-4 py-3">Status & Sinkronisasi</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {devices.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-500">
                    Belum ada perangkat display yang dipasangkan. Gunakan formulir di atas untuk membuat device token dan menguji layar 16:9.
                  </td>
                </tr>
              ) : (
                devices.map((d) => (
                  <tr key={d.id}>
                    <td className="px-4 py-3 font-semibold text-slate-900">{d.deviceName}</td>
                    <td className="px-4 py-3">
                      {d.roomName} <span className="font-mono text-xs text-slate-500">({d.roomCode})</span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">{d.tokenPrefix}••••••••</td>
                    <td className="px-4 py-3">
                      <span
                        className={`text-xs font-bold ${
                          d.status === 'ACTIVE' ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {d.status === 'ACTIVE' ? 'AKTIF' : 'DICABUT'}
                      </span>
                      <p className="font-mono text-xs text-slate-500">
                        {d.lastSeenAt
                          ? `Terakhir aktif: ${formatDateTimeID(d.lastSeenAt, timezone)}`
                          : 'Belum tersambung'}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {canManage && d.status === 'ACTIVE' && (
                        <button
                          type="button"
                          onClick={() => handleRevokeDevice(d.id)}
                          className="inline-flex items-center gap-1 rounded-md border border-red-300 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 cursor-pointer"
                        >
                          <ShieldOff className="h-3.5 w-3.5" />
                          Cabut Token
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
