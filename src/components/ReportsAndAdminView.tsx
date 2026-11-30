import React, { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download, Plus, ShieldCheck, UserPlus } from 'lucide-react';
import { apiFetch, downloadCsv, formatDateID, formatDateTimeID, formatIdr } from '../lib/api';
import type {
  AuditLogDTO,
  InvoiceDTO,
  TenantRole,
  TenantSettingsDTO,
  TenantStatus,
} from '../shared/types';

interface ReportsAndAdminViewProps {
  section: 'reports' | 'users' | 'settings' | 'billing' | 'platform';
  timezone: string;
  isPlatformSuperAdmin: boolean;
  onRefreshGlobal: () => void;
}

interface ReportData {
  byRoom: Array<{
    roomCode: string;
    roomName: string;
    totalBookings: number;
    confirmedCount: number;
    cancelledCount: number;
    noShowCount: number;
    totalHours: number;
  }>;
  byDepartment: Array<{ department: string; count: number }>;
  statusBreakdown: Record<string, number>;
  maintenanceCount: number;
  totalBookings: number;
}

interface MemberRow {
  id: number;
  userId: number;
  email: string;
  fullName: string;
  role: TenantRole;
  department: string;
  status: string;
}

interface InvitationRow {
  id: number;
  email: string;
  role: string;
  department: string;
  status: string;
  createdAt: string;
}

interface PlatformTenantRow {
  id: number;
  name: string;
  slug: string;
  status: TenantStatus;
  serviceTier: string;
  billingContactEmail: string;
  roomCount: number;
  bookingCount: number;
  unpaidInvoicesCount: number;
  createdAt: string;
}

export const ReportsAndAdminView: React.FC<ReportsAndAdminViewProps> = ({
  section,
  timezone,
  isPlatformSuperAdmin,
  onRefreshGlobal,
}) => {
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [loading, setLoading] = useState(false);

  // Reports + Audit
  const [report, setReport] = useState<ReportData | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogDTO[]>([]);

  // Users
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [invitations, setInvitations] = useState<InvitationRow[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<TenantRole>('EMPLOYEE');
  const [inviteDept, setInviteDept] = useState('Operations');

  // Settings
  const [companyName, setCompanyName] = useState('');
  const [companyAddress, setCompanyAddress] = useState('');
  const [billingEmail, setBillingEmail] = useState('');
  const [settingsForm, setSettingsForm] = useState<TenantSettingsDTO | null>(null);

  // Billing
  const [tenantBillingInfo, setTenantBillingInfo] = useState<{
    name: string;
    status: TenantStatus;
    serviceTier: string;
    billingContactEmail: string;
  } | null>(null);
  const [invoices, setInvoices] = useState<InvoiceDTO[]>([]);

  // Platform Admin
  const [platformTenants, setPlatformTenants] = useState<PlatformTenantRow[]>([]);
  const [platformAudit, setPlatformAudit] = useState<AuditLogDTO[]>([]);
  const [newTenantName, setNewTenantName] = useState('');
  const [newTenantSlug, setNewTenantSlug] = useState('');

  const loadSectionData = async () => {
    setLoading(true);
    setNotice(null);
    try {
      if (section === 'reports') {
        const [rep, aud] = await Promise.all([
          apiFetch<ReportData>('/api/reports'),
          apiFetch<{ logs: AuditLogDTO[] }>('/api/audit-logs').catch(() => ({ logs: [] })),
        ]);
        setReport(rep);
        setAuditLogs(aud.logs);
      } else if (section === 'users') {
        const res = await apiFetch<{ members: MemberRow[]; invitations: InvitationRow[] }>('/api/users');
        setMembers(res.members);
        setInvitations(res.invitations);
      } else if (section === 'settings') {
        const res = await apiFetch<{
          tenant: { name: string; address: string; billingContactEmail: string };
          settings: TenantSettingsDTO;
        }>('/api/settings');
        setCompanyName(res.tenant.name);
        setCompanyAddress(res.tenant.address);
        setBillingEmail(res.tenant.billingContactEmail);
        setSettingsForm(res.settings);
      } else if (section === 'billing') {
        const res = await apiFetch<{
          tenant: { name: string; status: TenantStatus; serviceTier: string; billingContactEmail: string };
          invoices: InvoiceDTO[];
        }>('/api/billing');
        setTenantBillingInfo(res.tenant);
        setInvoices(res.invoices);
      } else if (section === 'platform' && isPlatformSuperAdmin) {
        const res = await apiFetch<{
          tenants: PlatformTenantRow[];
          platformAudit: AuditLogDTO[];
        }>('/api/platform/tenants');
        setPlatformTenants(res.tenants);
        setPlatformAudit(res.platformAudit);
      }
    } catch (err: unknown) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Gagal memuat data modul.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSectionData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section]);

  if (section === 'reports') {
    return (
      <div className="space-y-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-950">Laporan Utilisasi & Audit Log</h1>
            <p className="mt-1 text-sm text-slate-600">
              Analisis jam pemakaian ruang rapat, pembatalan, no-show, dan catatan audit aktivitas penting.
            </p>
          </div>
          {report && (
            <button
              type="button"
              onClick={() =>
                downloadCsv(
                  `ruangsync-utilisasi-${new Date().toISOString().slice(0, 10)}.csv`,
                  ['Kode Ruang', 'Nama Ruang', 'Total Booking', 'Terkonfirmasi/Selesai', 'Batal', 'No-Show', 'Total Jam'],
                  report.byRoom.map((r) => [
                    r.roomCode,
                    r.roomName,
                    r.totalBookings,
                    r.confirmedCount,
                    r.cancelledCount,
                    r.noShowCount,
                    r.totalHours,
                  ])
                )
              }
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="h-4 w-4" />
              Ekspor CSV
            </button>
          )}
        </div>

        {notice && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {notice.text}
          </div>
        )}

        {report && (
          <>
            {/* Status Breakdown Strip */}
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
              {[
                { label: 'Total Booking', val: report.totalBookings },
                { label: 'Terkonfirmasi', val: report.statusBreakdown.CONFIRMED || 0 },
                { label: 'Selesai', val: report.statusBreakdown.COMPLETED || 0 },
                { label: 'Menunggu Approval', val: report.statusBreakdown.PENDING_APPROVAL || 0 },
                { label: 'Dibatalkan', val: report.statusBreakdown.CANCELLED || 0 },
                { label: 'No-Show', val: report.statusBreakdown.NO_SHOW || 0 },
              ].map((m) => (
                <div key={m.label} className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs text-slate-500">{m.label}</p>
                  <p className="mt-1 font-mono text-2xl font-bold text-slate-950 tabular-nums">{m.val}</p>
                </div>
              ))}
            </div>

            {/* Utilization Chart & Department Table */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-8">
                <h2 className="text-base font-bold text-slate-950">Utilisasi Jam Pemakaian per Ruangan</h2>
                <p className="text-xs text-slate-500 mb-4">Total jam booking terkonfirmasi & selesai</p>
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={report.byRoom} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="roomCode" tick={{ fontSize: 12, fill: '#475569' }} />
                      <YAxis tick={{ fontSize: 12, fill: '#475569' }} />
                      <Tooltip />
                      <Bar dataKey="totalHours" name="Total Jam" fill="#1D4ED8" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="totalBookings" name="Jumlah Booking" fill="#94A3B8" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-4">
                <h2 className="text-base font-bold text-slate-950">Aktivitas per Departemen</h2>
                <p className="text-xs text-slate-500 mb-4">Frekuensi pemesanan berdasarkan unit kerja</p>
                <div className="divide-y divide-slate-100">
                  {report.byDepartment.length === 0 ? (
                    <p className="text-sm text-slate-500">Belum ada data departemen.</p>
                  ) : (
                    report.byDepartment.map((d) => (
                      <div key={d.department} className="flex items-center justify-between py-2.5 text-sm">
                        <span className="text-slate-800">{d.department}</span>
                        <span className="font-mono font-semibold text-slate-950 tabular-nums">
                          {d.count} sesi
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </>
        )}

        {/* Audit Log */}
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-6 py-4">
            <h2 className="text-base font-bold text-slate-950">Audit Log Tenant</h2>
            <p className="text-xs text-slate-500">
              Catatan permanen setiap perubahan booking, approval, hak akses, perangkat display, dan konfigurasi.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                  <th className="px-4 py-2.5">Waktu</th>
                  <th className="px-4 py-2.5">Aktor</th>
                  <th className="px-4 py-2.5">Aksi</th>
                  <th className="px-4 py-2.5">Entitas</th>
                  <th className="px-4 py-2.5">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="px-4 py-2.5 font-mono text-slate-500 whitespace-nowrap tabular-nums">
                      {formatDateTimeID(log.createdAt, timezone)}
                    </td>
                    <td className="px-4 py-2.5 text-slate-800">{log.actorEmail}</td>
                    <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">{log.action}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-600">
                      {log.entityType}#{log.entityId}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-500 max-w-xs truncate">
                      {log.metadataJson}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  if (section === 'users') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-950">Pengguna & Kontrol Akses (RBAC)</h1>
          <p className="mt-1 text-sm text-slate-600">
            Undang karyawan, atur peran (Tenant Admin, Facility Admin, Approver, Employee, Report Viewer), dan kelola status akun.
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

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await apiFetch('/api/users/invite', {
                method: 'POST',
                body: JSON.stringify({ email: inviteEmail, role: inviteRole, department: inviteDept }),
              });
              setInviteEmail('');
              setNotice({ kind: 'ok', text: `Undangan untuk ${inviteEmail} berhasil dicatat.` });
              loadSectionData();
            } catch (err: unknown) {
              setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Gagal mengundang pengguna.' });
            }
          }}
          className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-6 md:grid-cols-12"
        >
          <div className="md:col-span-4">
            <label className="block text-xs font-semibold text-slate-700 mb-1">Email Pengguna</label>
            <input
              type="email"
              required
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="nama@perusahaan.co.id"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="md:col-span-3">
            <label className="block text-xs font-semibold text-slate-700 mb-1">Role RBAC</label>
            <select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as TenantRole)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="EMPLOYEE">Employee</option>
              <option value="APPROVER">Approver</option>
              <option value="FACILITY_ADMIN">Facility/Room Admin</option>
              <option value="REPORT_VIEWER">Report Viewer</option>
              <option value="TENANT_ADMIN">Tenant Admin</option>
            </select>
          </div>
          <div className="md:col-span-3">
            <label className="block text-xs font-semibold text-slate-700 mb-1">Departemen</label>
            <input
              type="text"
              required
              value={inviteDept}
              onChange={(e) => setInviteDept(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex items-end md:col-span-2">
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1E40AF] cursor-pointer"
            >
              <UserPlus className="h-4 w-4" />
              Undang
            </button>
          </div>
        </form>

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">Pengguna</th>
                <th className="px-4 py-3">Departemen</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {members.map((m) => (
                <tr key={m.id}>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-950">{m.fullName}</p>
                    <p className="text-xs text-slate-500">{m.email}</p>
                  </td>
                  <td className="px-4 py-3 text-slate-700">{m.department}</td>
                  <td className="px-4 py-3">
                    <select
                      value={m.role}
                      onChange={async (e) => {
                        await apiFetch(`/api/users/${m.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ role: e.target.value }),
                        });
                        loadSectionData();
                        onRefreshGlobal();
                      }}
                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800"
                    >
                      <option value="TENANT_ADMIN">TENANT_ADMIN</option>
                      <option value="FACILITY_ADMIN">FACILITY_ADMIN</option>
                      <option value="APPROVER">APPROVER</option>
                      <option value="EMPLOYEE">EMPLOYEE</option>
                      <option value="REPORT_VIEWER">REPORT_VIEWER</option>
                    </select>
                  </td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={async () => {
                        const nextStatus = m.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
                        await apiFetch(`/api/users/${m.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ status: nextStatus }),
                        });
                        loadSectionData();
                      }}
                      className={`text-xs font-bold cursor-pointer ${
                        m.status === 'ACTIVE' ? 'text-emerald-700' : 'text-slate-500'
                      }`}
                    >
                      {m.status}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {invitations.length > 0 && (
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-bold text-slate-900 mb-3">Riwayat Undangan Email</h3>
            <div className="divide-y divide-slate-100 text-xs">
              {invitations.map((inv) => (
                <div key={inv.id} className="flex items-center justify-between py-2">
                  <span>
                    <strong className="text-slate-900">{inv.email}</strong> · {inv.role} · {inv.department}
                  </span>
                  <span className="font-mono text-slate-500">{inv.status}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (section === 'settings') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-950">Pengaturan Perusahaan & Kebijakan</h1>
          <p className="mt-1 text-sm text-slate-600">
            Konfigurasi zona waktu, jam operasional, jendela check-in, kebijakan approval, dan privasi layar display.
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

        {settingsForm && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await apiFetch('/api/settings', {
                  method: 'PUT',
                  body: JSON.stringify({
                    companyName,
                    address: companyAddress,
                    billingContactEmail: billingEmail,
                    timezone: settingsForm.timezone,
                    operatingStart: settingsForm.operatingStart,
                    operatingEnd: settingsForm.operatingEnd,
                    maxBookingDurationMin: Number(settingsForm.maxBookingDurationMin),
                    checkinWindowBeforeMin: Number(settingsForm.checkinWindowBeforeMin),
                    checkinWindowAfterMin: Number(settingsForm.checkinWindowAfterMin),
                    autoNoshowEnabled: settingsForm.autoNoshowEnabled,
                    requireApprovalDefault: settingsForm.requireApprovalDefault,
                    holdSlotWhilePending: settingsForm.holdSlotWhilePending,
                    defaultDisplayPrivacy: settingsForm.defaultDisplayPrivacy,
                    qrCheckinEnabled: settingsForm.qrCheckinEnabled,
                  }),
                });
                setNotice({ kind: 'ok', text: 'Konfigurasi perusahaan berhasil disimpan.' });
                onRefreshGlobal();
              } catch (err: unknown) {
                setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Gagal menyimpan.' });
              }
            }}
            className="space-y-6 rounded-xl border border-slate-200 bg-white p-6"
          >
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Perusahaan</label>
                <input
                  type="text"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Email Kontak Billing</label>
                <input
                  type="email"
                  value={billingEmail}
                  onChange={(e) => setBillingEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Alamat Kantor</label>
                <input
                  type="text"
                  value={companyAddress}
                  onChange={(e) => setCompanyAddress(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 border-t border-slate-200 pt-5 md:grid-cols-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Zona Waktu</label>
                <select
                  value={settingsForm.timezone}
                  onChange={(e) => setSettingsForm({ ...settingsForm, timezone: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="Asia/Jakarta">Asia/Jakarta (WIB)</option>
                  <option value="Asia/Makassar">Asia/Makassar (WITA)</option>
                  <option value="Asia/Jayapura">Asia/Jayapura (WIT)</option>
                  <option value="Asia/Singapore">Asia/Singapore (SGT)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Jam Operasional Mulai</label>
                <input
                  type="time"
                  value={settingsForm.operatingStart}
                  onChange={(e) => setSettingsForm({ ...settingsForm, operatingStart: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Jam Operasional Selesai</label>
                <input
                  type="time"
                  value={settingsForm.operatingEnd}
                  onChange={(e) => setSettingsForm({ ...settingsForm, operatingEnd: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Maks. Durasi Booking (menit)</label>
                <input
                  type="number"
                  min={30}
                  max={720}
                  value={settingsForm.maxBookingDurationMin}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, maxBookingDurationMin: Number(e.target.value) })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Jendela Check-in Sebelum (menit)</label>
                <input
                  type="number"
                  min={5}
                  max={60}
                  value={settingsForm.checkinWindowBeforeMin}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, checkinWindowBeforeMin: Number(e.target.value) })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Privasi Default Layar 16:9</label>
                <select
                  value={settingsForm.defaultDisplayPrivacy}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      defaultDisplayPrivacy: e.target.value as 'FULL' | 'MASK_TITLE' | 'MASK_ALL',
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="FULL">Tampilkan Penuh</option>
                  <option value="MASK_TITLE">Samarkan Judul Rapat</option>
                  <option value="MASK_ALL">Sembunyikan Judul & Pemesan</option>
                </select>
              </div>
            </div>

            <div className="space-y-2.5 border-t border-slate-200 pt-5 text-sm text-slate-800">
              <label className="flex items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={settingsForm.requireApprovalDefault}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, requireApprovalDefault: e.target.checked })
                  }
                />
                Wajibkan approval secara default untuk seluruh ruangan
              </label>
              <label className="flex items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={settingsForm.holdSlotWhilePending}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, holdSlotWhilePending: e.target.checked })
                  }
                />
                Tahan slot jadwal selama booking berstatus PENDING_APPROVAL agar tidak bentrok
              </label>
              <label className="flex items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={settingsForm.qrCheckinEnabled}
                  onChange={(e) => setSettingsForm({ ...settingsForm, qrCheckinEnabled: e.target.checked })}
                />
                Aktifkan metode QR Check-in pada portal web dan layar 16:9
              </label>
            </div>

            <div className="flex justify-end border-t border-slate-200 pt-4">
              <button
                type="submit"
                className="rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1E40AF] cursor-pointer"
              >
                Simpan Pengaturan
              </button>
            </div>
          </form>
        )}
      </div>
    );
  }

  if (section === 'billing') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-950">Enterprise Billing</h1>
          <p className="mt-1 text-sm text-slate-600">
            Satu layanan standar Enterprise untuk seluruh fitur tanpa pembatasan tier. Billing terpisah dari aktivitas booking dan penangguhan tidak pernah menghapus data operasional.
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

        {tenantBillingInfo && (
          <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-6 md:grid-cols-3">
            <div>
              <p className="text-xs text-slate-500">Tipe Layanan</p>
              <p className="mt-1 text-lg font-bold text-slate-950">RuangSync {tenantBillingInfo.serviceTier}</p>
              <p className="text-xs text-slate-500">Akses penuh tanpa paket bertingkat</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Status Layanan</p>
              <p
                className={`mt-1 text-lg font-bold ${
                  tenantBillingInfo.status === 'ACTIVE' ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {tenantBillingInfo.status}
              </p>
              <p className="text-xs text-slate-500">Retensi data operasional dijamin penuh</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Kontak Penagihan</p>
              <p className="mt-1 text-sm font-semibold text-slate-900">{tenantBillingInfo.billingContactEmail}</p>
            </div>
          </div>
        )}

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">No. Invoice</th>
                <th className="px-4 py-3">Periode</th>
                <th className="px-4 py-3">Nominal</th>
                <th className="px-4 py-3">Jatuh Tempo</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Pembayaran</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {invoices.map((inv) => (
                <tr key={inv.id}>
                  <td className="px-4 py-3 font-mono font-semibold text-slate-900">{inv.invoiceNumber}</td>
                  <td className="px-4 py-3 text-slate-700">{inv.billingPeriod}</td>
                  <td className="px-4 py-3 font-mono font-semibold text-slate-950 tabular-nums">
                    {formatIdr(inv.amountIdr)}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums">
                    {formatDateID(inv.dueAt, timezone)}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`text-xs font-bold ${
                        inv.status === 'PAID' ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {inv.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    {inv.status !== 'PAID' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/billing/invoices/${inv.id}/pay`, {
                            method: 'POST',
                            body: JSON.stringify({}),
                          });
                          setNotice({
                            kind: 'ok',
                            text: `Pembayaran ${inv.invoiceNumber} terverifikasi idempotent dan layanan aktif.`,
                          });
                          loadSectionData();
                          onRefreshGlobal();
                        }}
                        className="rounded-md bg-[#1D4ED8] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1E40AF] cursor-pointer"
                      >
                        Konfirmasi Pembayaran
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // Platform Super Admin Console (PRD 7.1)
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2.5">
        <ShieldCheck className="h-6 w-6 text-[#1D4ED8]" />
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-950">SaaS Platform Administration</h1>
          <p className="text-sm text-slate-600">
            Kelola seluruh tenant perusahaan Enterprise, status layanan, penerbitan invoice, dan audit platform.
          </p>
        </div>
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

      <form
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await apiFetch('/api/tenants', {
              method: 'POST',
              body: JSON.stringify({
                companyName: newTenantName,
                slug: newTenantSlug.toLowerCase(),
                seedSampleData: true,
              }),
            });
            setNewTenantName('');
            setNewTenantSlug('');
            setNotice({ kind: 'ok', text: 'Tenant Enterprise baru berhasil diprovisioning.' });
            loadSectionData();
            onRefreshGlobal();
          } catch (err: unknown) {
            setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Gagal provisioning tenant.' });
          }
        }}
        className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-6 md:grid-cols-12"
      >
        <div className="md:col-span-5">
          <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Perusahaan Tenant Baru</label>
          <input
            type="text"
            required
            value={newTenantName}
            onChange={(e) => {
              setNewTenantName(e.target.value);
              setNewTenantSlug(
                e.target.value
                  .toLowerCase()
                  .replace(/[^a-z0-9]+/g, '-')
                  .replace(/^-|-$/g, '')
              );
            }}
            placeholder="Contoh: PT Mandiri Logistik"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        <div className="md:col-span-4">
          <label className="block text-xs font-semibold text-slate-700 mb-1">Slug Workspace</label>
          <input
            type="text"
            required
            value={newTenantSlug}
            onChange={(e) => setNewTenantSlug(e.target.value)}
            placeholder="mandiri-logistik"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
          />
        </div>
        <div className="flex items-end md:col-span-3">
          <button
            type="submit"
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1E40AF] cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Provision Tenant
          </button>
        </div>
      </form>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">Perusahaan & Slug</th>
                <th className="px-4 py-3">Layanan</th>
                <th className="px-4 py-3">Ruang / Booking</th>
                <th className="px-4 py-3">Status Layanan</th>
                <th className="px-4 py-3 text-right">Aksi Platform</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loading && platformTenants.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-500">
                    Memuat daftar tenant...
                  </td>
                </tr>
              ) : (
                platformTenants.map((t) => (
                  <tr key={t.id}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-950">{t.name}</p>
                      <p className="font-mono text-xs text-slate-500">
                        {t.slug} · {t.billingContactEmail}
                      </p>
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-800">{t.serviceTier}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700 tabular-nums">
                      {t.roomCount} ruang · {t.bookingCount} booking
                    </td>
                    <td className="px-4 py-3">
                      <select
                        value={t.status}
                        onChange={async (e) => {
                          await apiFetch(`/api/platform/tenants/${t.id}/status`, {
                            method: 'PATCH',
                            body: JSON.stringify({ status: e.target.value }),
                          });
                          setNotice({
                            kind: 'ok',
                            text: `Status layanan ${t.name} diubah menjadi ${e.target.value} (data tetap tersimpan aman).`,
                          });
                          loadSectionData();
                          onRefreshGlobal();
                        }}
                        className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold"
                      >
                        <option value="ACTIVE">ACTIVE</option>
                        <option value="GRACE_PERIOD">GRACE_PERIOD</option>
                        <option value="SUSPENDED">SUSPENDED</option>
                      </select>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/platform/tenants/${t.id}/invoices`, {
                            method: 'POST',
                            body: JSON.stringify({ amountIdr: 4500000 }),
                          });
                          setNotice({ kind: 'ok', text: `Invoice Enterprise baru diterbitkan untuk ${t.name}.` });
                          loadSectionData();
                        }}
                        className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        Terbitkan Invoice
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {platformAudit.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-bold text-slate-900 mb-3">Aktivitas Audit Platform Terbaru</h3>
          <div className="divide-y divide-slate-100 text-xs">
            {platformAudit.slice(0, 10).map((log) => (
              <div key={log.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <strong className="font-mono text-slate-900">{log.action}</strong> · {log.actorEmail} ·{' '}
                  {log.entityType}#{log.entityId}
                </span>
                <span className="font-mono text-slate-500 tabular-nums">
                  {formatDateTimeID(log.createdAt, timezone)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
