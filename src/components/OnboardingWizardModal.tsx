import React, { useState } from 'react';
import { Building2, CheckCircle2, Clock, DoorOpen, Users, X } from 'lucide-react';
import { apiFetch, setActiveTenantId } from '../lib/api';

interface OnboardingWizardModalProps {
  onClose: () => void;
  onCompleted: (newTenantId: number) => Promise<void>;
}

export const OnboardingWizardModal: React.FC<OnboardingWizardModalProps> = ({
  onClose,
  onCompleted,
}) => {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdTenantId, setCreatedTenantId] = useState<number | null>(null);

  // Step 1: Company Profile
  const [companyName, setCompanyName] = useState('');
  const [slug, setSlug] = useState('');
  const [address, setAddress] = useState('');

  // Step 2: Operational Settings
  const [timezone, setTimezone] = useState('Asia/Jakarta');
  const [operatingStart, setOperatingStart] = useState('08:00');
  const [operatingEnd, setOperatingEnd] = useState('18:00');
  const [requireApprovalDefault, setRequireApprovalDefault] = useState(false);

  // Step 3: First Room
  const [roomCode, setRoomCode] = useState('MR-101');
  const [roomName, setRoomName] = useState('Ruang Rapat Utama');
  const [roomBuilding, setRoomBuilding] = useState('Gedung Utama');
  const [roomFloor, setRoomFloor] = useState('Lantai 1');
  const [roomCapacity, setRoomCapacity] = useState(10);

  // Step 4: Invite First Member
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('EMPLOYEE');
  const [inviteDepartment, setInviteDepartment] = useState('Operations');

  const handleStep1 = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ tenant: { id: number } }>('/api/tenants', {
        method: 'POST',
        tenantId: null,
        body: JSON.stringify({
          name: companyName.trim(),
          slug: slug.trim().toLowerCase(),
        }),
      });
      setCreatedTenantId(res.tenant.id);
      setActiveTenantId(res.tenant.id);
      setStep(2);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal membuat workspace perusahaan.');
    } finally {
      setBusy(false);
    }
  };

  const handleStep2 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createdTenantId) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch('/api/settings', {
        method: 'PUT',
        tenantId: createdTenantId,
        body: JSON.stringify({
          companyName: companyName.trim(),
          address: address.trim(),
          timezone,
          operatingStart,
          operatingEnd,
          requireApprovalDefault,
        }),
      });
      setStep(3);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi awal.');
    } finally {
      setBusy(false);
    }
  };

  const handleStep3 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createdTenantId) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch('/api/rooms', {
        method: 'POST',
        tenantId: createdTenantId,
        body: JSON.stringify({
          code: roomCode.trim(),
          name: roomName.trim(),
          building: roomBuilding.trim(),
          floor: roomFloor.trim(),
          capacity: Number(roomCapacity),
          operatingStart,
          operatingEnd,
          requiresApproval: requireApprovalDefault,
        }),
      });
      setStep(4);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal menambahkan ruangan pertama.');
    } finally {
      setBusy(false);
    }
  };

  const handleStep4 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createdTenantId) return;
    setBusy(true);
    setError(null);
    try {
      if (inviteEmail.trim()) {
        await apiFetch('/api/users/invite', {
          method: 'POST',
          tenantId: createdTenantId,
          body: JSON.stringify({
            email: inviteEmail.trim(),
            role: inviteRole,
            department: inviteDepartment.trim() || 'General',
          }),
        });
      }
      await onCompleted(createdTenantId);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal mengundang anggota tim.');
    } finally {
      setBusy(false);
    }
  };

  const finishNow = async () => {
    if (createdTenantId) {
      await onCompleted(createdTenantId);
    }
    onClose();
  };

  const stepsMeta = [
    { id: 1, label: 'Perusahaan', icon: Building2 },
    { id: 2, label: 'Operasional', icon: Clock },
    { id: 3, label: 'Ruangan', icon: DoorOpen },
    { id: 4, label: 'Undang Tim', icon: Users },
  ] as const;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-950">Wizard Onboarding Workspace Enterprise</h2>
            <p className="text-xs text-slate-500">
              Siapkan lingkungan multi-tenant terisolasi perusahaan Anda dalam 4 langkah singkat (PRD 7.2).
            </p>
          </div>
          <button
            type="button"
            onClick={finishNow}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Stepper */}
        <div className="mt-4 grid grid-cols-4 gap-2">
          {stepsMeta.map((item) => {
            const Icon = item.icon;
            const done = step > item.id;
            const current = step === item.id;
            return (
              <div
                key={item.id}
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-semibold ${
                  done
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : current
                    ? 'border-[#1D4ED8] bg-blue-50 text-[#1D4ED8]'
                    : 'border-slate-200 bg-slate-50 text-slate-400'
                }`}
              >
                {done ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0" /> : <Icon className="h-3.5 w-3.5 shrink-0" />}
                <span className="truncate">{item.label}</span>
              </div>
            );
          })}
        </div>

        {error && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
            {error}
          </div>
        )}

        {step === 1 && (
          <form onSubmit={handleStep1} className="mt-5 space-y-3.5">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Nama Perusahaan</label>
              <input
                type="text"
                required
                value={companyName}
                onChange={(e) => {
                  setCompanyName(e.target.value);
                  setSlug(
                    e.target.value
                      .toLowerCase()
                      .replace(/[^a-z0-9]+/g, '-')
                      .replace(/^-|-$/g, '')
                  );
                }}
                placeholder="Contoh: PT Sinar Karya Digital"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Slug Unik Workspace</label>
              <input
                type="text"
                required
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder="sinar-karya-digital"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Alamat Kantor (Opsional)</label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Jl. Jend. Sudirman Kav. 52, Jakarta"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-60 cursor-pointer"
              >
                {busy ? 'Membuat Workspace...' : 'Lanjut: Konfigurasi Operasional'}
              </button>
            </div>
          </form>
        )}

        {step === 2 && (
          <form onSubmit={handleStep2} className="mt-5 space-y-3.5">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Zona Waktu Tenant</label>
              <select
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="Asia/Jakarta">Asia/Jakarta (WIB / UTC+7)</option>
                <option value="Asia/Makassar">Asia/Makassar (WITA / UTC+8)</option>
                <option value="Asia/Jayapura">Asia/Jayapura (WIT / UTC+9)</option>
                <option value="Asia/Singapore">Asia/Singapore (SGT / UTC+8)</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Jam Buka Operasional</label>
                <input
                  type="time"
                  value={operatingStart}
                  onChange={(e) => setOperatingStart(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Jam Tutup Operasional</label>
                <input
                  type="time"
                  value={operatingEnd}
                  onChange={(e) => setOperatingEnd(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={requireApprovalDefault}
                onChange={(e) => setRequireApprovalDefault(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              Wajibkan persetujuan (approval) secara default untuk setiap booking baru
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setStep(3)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 cursor-pointer"
              >
                Lewati
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-60 cursor-pointer"
              >
                {busy ? 'Menyimpan...' : 'Simpan & Tambah Ruangan'}
              </button>
            </div>
          </form>
        )}

        {step === 3 && (
          <form onSubmit={handleStep3} className="mt-5 space-y-3.5">
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Kode Ruang</label>
                <input
                  type="text"
                  required
                  value={roomCode}
                  onChange={(e) => setRoomCode(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </div>
              <div className="col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-700">Nama Ruangan</label>
                <input
                  type="text"
                  required
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Gedung</label>
                <input
                  type="text"
                  required
                  value={roomBuilding}
                  onChange={(e) => setRoomBuilding(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Lantai</label>
                <input
                  type="text"
                  required
                  value={roomFloor}
                  onChange={(e) => setRoomFloor(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Kapasitas</label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  required
                  value={roomCapacity}
                  onChange={(e) => setRoomCapacity(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setStep(4)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 cursor-pointer"
              >
                Lewati
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-60 cursor-pointer"
              >
                {busy ? 'Menambahkan...' : 'Tambah Ruangan & Lanjut'}
              </button>
            </div>
          </form>
        )}

        {step === 4 && (
          <form onSubmit={handleStep4} className="mt-5 space-y-3.5">
            <p className="text-xs text-slate-600">
              Undang anggota tim pertama ke workspace Anda (opsional — bisa dilakukan nanti di menu Pengguna).
            </p>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Email Anggota</label>
              <input
                type="email"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="rekan@perusahaan.co.id"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Role</label>
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="TENANT_ADMIN">Tenant Admin</option>
                  <option value="FACILITY_ADMIN">Facility / Room Admin</option>
                  <option value="APPROVER">Approver</option>
                  <option value="EMPLOYEE">Employee</option>
                  <option value="REPORT_VIEWER">Report Viewer</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Departemen</label>
                <input
                  type="text"
                  value={inviteDepartment}
                  onChange={(e) => setInviteDepartment(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={finishNow}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 cursor-pointer"
              >
                Selesai Tanpa Undang
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 cursor-pointer"
              >
                {busy ? 'Menyelesaikan...' : 'Kirim Undangan & Buka Workspace'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
