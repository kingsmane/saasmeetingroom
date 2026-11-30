import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import {
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  CheckSquare,
  CreditCard,
  DoorOpen,
  LayoutDashboard,
  LogOut,
  Menu,
  Monitor,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { auth, googleAuthProvider } from './lib/firebase';
import { apiFetch, formatTimeID, setActiveTenantId } from './lib/api';
import { useRealtime } from './lib/useRealtime';
import { LandingPage } from './components/LandingPage';
import { MeetingRoomDisplay } from './components/MeetingRoomDisplay';
import { BookingModal } from './components/BookingModal';
import { BookingsAndApprovalView } from './components/BookingsAndApprovalView';
import { RoomsAndFacilitiesView } from './components/RoomsAndFacilitiesView';
import { ReportsAndAdminView } from './components/ReportsAndAdminView';
import type {
  BookingSummaryDTO,
  DisplayDeviceDTO,
  FacilityDTO,
  MaintenanceDTO,
  NotificationDTO,
  RoomCategoryDTO,
  RoomDTO,
  TenantMembership,
  TenantSettingsDTO,
  UserProfile,
} from './shared/types';

type NavTab =
  | 'dashboard'
  | 'bookings'
  | 'approvals'
  | 'rooms'
  | 'maintenance'
  | 'displays'
  | 'reports'
  | 'users'
  | 'settings'
  | 'billing'
  | 'platform';

interface DashboardPayload {
  tenant: { id: number; name: string; slug: string; status: string; serviceTier: string };
  settings: TenantSettingsDTO;
  kpis: {
    activeRooms: number;
    totalRooms: number;
    todayBookingsCount: number;
    upcomingBookingsCount: number;
    pendingApprovalsCount: number;
    occupiedRoomsCount: number;
    maintenanceRoomsCount: number;
    utilizationPct: number;
  };
  rooms: RoomDTO[];
  recentBookings: BookingSummaryDTO[];
}

function getDisplayTokenFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  if (!window.location.pathname.startsWith('/display/room/')) return null;
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const queryParams = new URLSearchParams(window.location.search);
  return hashParams.get('token') || queryParams.get('token');
}

export default function App() {
  // Check if opened directly in dedicated 16:9 Meeting Room Display kiosk route
  const [activeDisplayToken, setActiveDisplayToken] = useState<string | null>(() =>
    getDisplayTokenFromUrl()
  );

  // Auth & Session state
  const [authReady, setAuthReady] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [memberships, setMemberships] = useState<TenantMembership[]>([]);
  const [selectedTenantId, setSelectedTenantId] = useState<number | null>(null);

  // Navigation & Modals
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [bookingModalState, setBookingModalState] = useState<{
    open: boolean;
    roomId?: number;
    date?: string;
    startTime?: string;
    endTime?: string;
  }>({ open: false });
  const [onboardingModalOpen, setOnboardingModalOpen] = useState(false);
  const [newCompanyName, setNewCompanyName] = useState('');
  const [newCompanySlug, setNewCompanySlug] = useState('');
  const [onboardingError, setOnboardingError] = useState<string | null>(null);

  // Workspace Data
  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [rooms, setRooms] = useState<RoomDTO[]>([]);
  const [categories, setCategories] = useState<RoomCategoryDTO[]>([]);
  const [facilities, setFacilities] = useState<FacilityDTO[]>([]);
  const [bookings, setBookings] = useState<BookingSummaryDTO[]>([]);
  const [maintenances, setMaintenances] = useState<MaintenanceDTO[]>([]);
  const [devices, setDevices] = useState<DisplayDeviceDTO[]>([]);
  const [notifications, setNotifications] = useState<NotificationDTO[]>([]);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  // Quick Availability Finder state on Dashboard
  const [availDate, setAvailDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [availStart, setAvailStart] = useState('10:00');
  const [availEnd, setAvailEnd] = useState('11:00');
  const [availCapacity, setAvailCapacity] = useState(2);
  const [availResults, setAvailResults] = useState<
    Array<RoomDTO & { availableForWindow: boolean; unavailableReason: string }> | null
  >(null);

  const loadSession = useCallback(async () => {
    try {
      const res = await apiFetch<{ user: UserProfile; memberships: TenantMembership[] }>('/api/me', {
        tenantId: null,
      });
      setProfile(res.user);
      setMemberships(res.memberships);
      setSelectedTenantId((prev) => {
        if (prev && res.memberships.some((m) => m.tenantId === prev)) {
          setActiveTenantId(prev);
          return prev;
        }
        const firstId = res.memberships[0]?.tenantId ?? null;
        setActiveTenantId(firstId);
        return firstId;
      });
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Gagal memuat profil sesi.');
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser) {
        await loadSession();
      } else {
        setProfile(null);
        setMemberships([]);
        setSelectedTenantId(null);
        setActiveTenantId(null);
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, [loadSession]);

  const activeMembership = memberships.find((m) => m.tenantId === selectedTenantId) || memberships[0];
  const currentRole =
    profile?.isPlatformSuperAdmin
      ? 'PLATFORM_SUPER_ADMIN'
      : activeMembership?.role || 'EMPLOYEE';
  const canManageRooms =
    currentRole === 'PLATFORM_SUPER_ADMIN' ||
    currentRole === 'TENANT_ADMIN' ||
    currentRole === 'FACILITY_ADMIN';

  const loadWorkspaceData = useCallback(async () => {
    if (!selectedTenantId) return;
    setActiveTenantId(selectedTenantId);
    try {
      const [dash, roomRes, bookRes, maintRes, notifRes] = await Promise.all([
        apiFetch<DashboardPayload>('/api/dashboard'),
        apiFetch<{ rooms: RoomDTO[]; categories: RoomCategoryDTO[]; facilities: FacilityDTO[] }>('/api/rooms'),
        apiFetch<{ bookings: BookingSummaryDTO[] }>('/api/bookings'),
        apiFetch<{ maintenances: MaintenanceDTO[] }>('/api/maintenance'),
        apiFetch<{ notifications: NotificationDTO[] }>('/api/notifications'),
      ]);
      setDashboard(dash);
      setRooms(roomRes.rooms);
      setCategories(roomRes.categories);
      setFacilities(roomRes.facilities);
      setBookings(bookRes.bookings);
      setMaintenances(maintRes.maintenances);
      setNotifications(notifRes.notifications);
      setWorkspaceError(null);

      if (canManageRooms) {
        apiFetch<{ devices: DisplayDeviceDTO[] }>('/api/display-devices')
          .then((d) => setDevices(d.devices))
          .catch(() => {});
      }
    } catch (err: unknown) {
      setWorkspaceError(err instanceof Error ? err.message : 'Gagal memuat data workspace.');
    }
  }, [selectedTenantId, canManageRooms]);

  useEffect(() => {
    if (profile && selectedTenantId) {
      loadWorkspaceData();
    }
  }, [profile, selectedTenantId, loadWorkspaceData]);

  // Real-time WebSocket subscription for tenant workspace
  useRealtime({
    mode: 'tenant',
    tenantId: selectedTenantId,
    enabled: Boolean(profile && selectedTenantId && !activeDisplayToken),
    onEvent: () => {
      loadWorkspaceData();
    },
  });

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err: unknown) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Login Google dibatalkan atau gagal. Silakan coba lagi.'
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handleCheckAvailability = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const startDt = new Date(`${availDate}T${availStart}:00`);
      const endDt = new Date(`${availDate}T${availEnd}:00`);
      const params = new URLSearchParams({
        startTime: startDt.toISOString(),
        endTime: endDt.toISOString(),
        minCapacity: String(availCapacity),
      });
      const res = await apiFetch<{
        rooms: Array<RoomDTO & { availableForWindow: boolean; unavailableReason: string }>;
      }>(`/api/availability?${params.toString()}`);
      setAvailResults(res.rooms);
    } catch (err: unknown) {
      setWorkspaceError(err instanceof Error ? err.message : 'Gagal memeriksa ketersediaan.');
    }
  };

  const handleCreateTenantWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    setOnboardingError(null);
    try {
      const res = await apiFetch<{ tenant: { id: number } }>('/api/tenants', {
        method: 'POST',
        body: JSON.stringify({
          companyName: newCompanyName,
          slug: newCompanySlug.toLowerCase(),
          seedSampleData: true,
        }),
      });
      setOnboardingModalOpen(false);
      setNewCompanyName('');
      setNewCompanySlug('');
      await loadSession();
      setSelectedTenantId(res.tenant.id);
      setActiveTenantId(res.tenant.id);
    } catch (err: unknown) {
      setOnboardingError(err instanceof Error ? err.message : 'Gagal mendaftarkan perusahaan.');
    }
  };

  // Dedicated 16:9 Meeting Room Display mode (bypasses admin UI completely!)
  if (activeDisplayToken) {
    return (
      <MeetingRoomDisplay
        deviceToken={activeDisplayToken}
        onExitPreview={
          profile
            ? () => {
                setActiveDisplayToken(null);
                if (window.location.pathname.startsWith('/display/')) {
                  window.history.pushState({}, '', '/');
                }
              }
            : undefined
        }
      />
    );
  }

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] text-slate-600 text-sm">
        Memuat RuangSync Enterprise...
      </div>
    );
  }

  if (!profile) {
    return (
      <LandingPage onSignIn={handleGoogleSignIn} signingIn={signingIn} authError={authError} />
    );
  }

  const timezone = dashboard?.settings?.timezone || 'Asia/Jakarta';
  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const pendingApprovalCount = dashboard?.kpis.pendingApprovalsCount || 0;

  const navItems: Array<{
    id: NavTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    visible: boolean;
    count?: number;
  }> = [
    { id: 'dashboard', label: 'Dashboard & Ruang', icon: LayoutDashboard, visible: true },
    { id: 'bookings', label: 'Jadwal & Booking', icon: CalendarDays, visible: true },
    {
      id: 'approvals',
      label: 'Persetujuan',
      icon: CheckSquare,
      visible:
        currentRole === 'PLATFORM_SUPER_ADMIN' ||
        currentRole === 'TENANT_ADMIN' ||
        currentRole === 'APPROVER',
      count: pendingApprovalCount,
    },
    { id: 'rooms', label: 'Ruangan & Fasilitas', icon: DoorOpen, visible: true },
    { id: 'maintenance', label: 'Pemeliharaan', icon: Wrench, visible: true },
    {
      id: 'displays',
      label: 'Layar Display 16:9',
      icon: Monitor,
      visible: canManageRooms,
    },
    {
      id: 'reports',
      label: 'Laporan & Audit',
      icon: BarChart3,
      visible:
        currentRole === 'PLATFORM_SUPER_ADMIN' ||
        currentRole === 'TENANT_ADMIN' ||
        currentRole === 'FACILITY_ADMIN' ||
        currentRole === 'REPORT_VIEWER',
    },
    {
      id: 'users',
      label: 'Pengguna & RBAC',
      icon: Users,
      visible: currentRole === 'PLATFORM_SUPER_ADMIN' || currentRole === 'TENANT_ADMIN',
    },
    {
      id: 'settings',
      label: 'Pengaturan Tenant',
      icon: Settings,
      visible: currentRole === 'PLATFORM_SUPER_ADMIN' || currentRole === 'TENANT_ADMIN',
    },
    {
      id: 'billing',
      label: 'Enterprise Billing',
      icon: CreditCard,
      visible: currentRole === 'PLATFORM_SUPER_ADMIN' || currentRole === 'TENANT_ADMIN',
    },
    {
      id: 'platform',
      label: 'Platform Admin',
      icon: ShieldCheck,
      visible: profile.isPlatformSuperAdmin,
    },
  ];

  const activeNavLabel = navItems.find((i) => i.id === activeTab)?.label || 'Dashboard';

  const SidebarContent = (
    <div className="flex h-full flex-col justify-between bg-white border-r border-slate-200">
      <div className="p-4">
        <div className="flex items-center justify-between px-2 pb-4 border-b border-slate-200">
          <span
            className="text-lg font-extrabold tracking-tight text-slate-950"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            RuangSync
          </span>
          <span className="font-mono text-[11px] font-semibold text-slate-500">Enterprise</span>
        </div>

        {/* Tenant Workspace Switcher */}
        <div className="mt-4">
          <label className="block px-2 text-[11px] font-semibold text-slate-500 mb-1.5">
            Workspace Perusahaan
          </label>
          <select
            value={selectedTenantId ?? ''}
            onChange={(e) => {
              const nextId = Number(e.target.value);
              setSelectedTenantId(nextId);
              setActiveTenantId(nextId);
              setAvailResults(null);
            }}
            className="w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
          >
            {memberships.map((m) => (
              <option key={m.tenantId} value={m.tenantId}>
                {m.tenantName}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setOnboardingModalOpen(true)}
            className="mt-1.5 flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-[#1D4ED8] hover:bg-blue-50 cursor-pointer"
          >
            <Building2 className="h-3.5 w-3.5" />
            Daftarkan Perusahaan Baru
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="mt-5 space-y-1">
          {navItems
            .filter((item) => item.visible)
            .map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'bg-[#EFF6FF] text-[#1D4ED8] font-semibold'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-950'
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.count !== undefined && item.count > 0 && (
                    <span className="font-mono text-xs font-bold text-amber-700 tabular-nums">
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
        </nav>
      </div>

      {/* Account Footer */}
      <div className="border-t border-slate-200 p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-xs font-bold text-slate-950">{profile.fullName}</p>
            <p className="truncate text-[11px] text-slate-500">
              {currentRole.replace(/_/g, ' ')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => signOut(auth)}
            title="Keluar"
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#F8FAFC] text-slate-900">
      {/* Desktop Sidebar (256px) */}
      <aside className="hidden w-64 shrink-0 lg:block sticky top-0 h-screen overflow-y-auto">
        {SidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="w-64 h-full shadow-xl">{SidebarContent}</div>
          <div
            className="flex-1 bg-slate-950/40"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar Contract: Breadcrumb on left, Notifications + 1 primary CTA on right */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 py-3.5 backdrop-blur-sm sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg border border-slate-200 p-2 text-slate-700 lg:hidden cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden text-slate-500 sm:inline truncate">
                {activeMembership?.tenantName || 'Workspace'}
              </span>
              <span className="hidden text-slate-300 sm:inline">/</span>
              <span className="font-semibold text-slate-950 truncate">{activeNavLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((prev) => !prev)}
                aria-label="Notifikasi"
                className="relative rounded-lg border border-slate-200 bg-white p-2 text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#1D4ED8] px-1 font-mono text-[10px] font-bold text-white">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-xl border border-slate-200 bg-white shadow-xl z-40">
                  <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
                    <span className="text-xs font-bold text-slate-950">Notifikasi</span>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch('/api/notifications/read-all', { method: 'POST' });
                        loadWorkspaceData();
                      }}
                      className="text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
                    >
                      Tandai dibaca
                    </button>
                  </div>
                  <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
                    {notifications.length === 0 ? (
                      <p className="p-4 text-xs text-slate-500">Belum ada notifikasi.</p>
                    ) : (
                      notifications.slice(0, 12).map((n) => (
                        <div
                          key={n.id}
                          className={`px-4 py-3 text-xs ${n.isRead ? 'bg-white' : 'bg-blue-50/50'}`}
                        >
                          <p className="font-semibold text-slate-900">{n.title}</p>
                          <p className="mt-0.5 text-slate-600">{n.message}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setBookingModalState({ open: true })}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1E40AF] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Booking Baru
            </button>
          </div>
        </header>

        {/* Suspension Notice Banner if Tenant is Suspended */}
        {dashboard?.tenant.status === 'SUSPENDED' && (
          <div className="border-b border-amber-200 bg-amber-50 px-6 py-3 text-sm text-amber-900">
            Layanan workspace sedang ditangguhkan. Seluruh data operasional dan riwayat tetap aman tersimpan; selesaikan tagihan pada menu Enterprise Billing untuk mengaktifkan kembali pemesanan.
          </div>
        )}

        {workspaceError && (
          <div className="mx-6 mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {workspaceError}
          </div>
        )}

        {/* Active View Content */}
        <main className="mx-auto w-full max-w-[1280px] flex-1 p-4 sm:p-6 lg:p-8">
          {activeTab === 'dashboard' && (
            <div className="space-y-8">
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-slate-950">
                  Ringkasan Ruang Rapat Real-Time
                </h1>
                <p className="mt-1 text-sm text-slate-600">
                  {dashboard?.tenant.name || 'Workspace'} · Zona waktu {timezone} · Jam operasional{' '}
                  {dashboard?.settings?.operatingStart || '08:00'}–{dashboard?.settings?.operatingEnd || '18:00'}
                </p>
              </div>

              {/* KPI Strip (PRD 7.14) */}
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
                {[
                  { label: 'Ruang Aktif', val: dashboard?.kpis.activeRooms ?? 0, sub: `dari ${dashboard?.kpis.totalRooms ?? 0}` },
                  { label: 'Booking Hari Ini', val: dashboard?.kpis.todayBookingsCount ?? 0, sub: 'sesi terjadwal' },
                  { label: 'Sedang Digunakan', val: dashboard?.kpis.occupiedRoomsCount ?? 0, sub: 'ruangan aktif' },
                  { label: 'Menunggu Approval', val: dashboard?.kpis.pendingApprovalsCount ?? 0, sub: 'butuh tinjauan' },
                  { label: 'Maintenance', val: dashboard?.kpis.maintenanceRoomsCount ?? 0, sub: 'diblokir sementara' },
                  { label: 'Utilisasi Hari Ini', val: `${dashboard?.kpis.utilizationPct ?? 0}%`, sub: 'estimasi kapasitas' },
                ].map((kpi) => (
                  <div key={kpi.label} className="rounded-xl border border-slate-200 bg-white p-4">
                    <p className="text-xs font-medium text-slate-500">{kpi.label}</p>
                    <p className="mt-1.5 font-mono text-2xl font-bold text-slate-950 tabular-nums">
                      {kpi.val}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">{kpi.sub}</p>
                  </div>
                ))}
              </div>

              {/* Quick Room Availability Finder (PRD 7.8) */}
              <div className="rounded-xl border border-slate-200 bg-white p-6">
                <h2 className="text-base font-bold text-slate-950">Cek Ketersediaan Ruang Rapat</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Filter ruangan kosong berdasarkan tanggal, rentang waktu, dan kapasitas peserta.
                </p>
                <form
                  onSubmit={handleCheckAvailability}
                  className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12"
                >
                  <div className="lg:col-span-3">
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Tanggal</label>
                    <input
                      type="date"
                      value={availDate}
                      onChange={(e) => setAvailDate(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                    />
                  </div>
                  <div className="lg:col-span-2">
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Mulai</label>
                    <input
                      type="time"
                      value={availStart}
                      onChange={(e) => setAvailStart(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                    />
                  </div>
                  <div className="lg:col-span-2">
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Selesai</label>
                    <input
                      type="time"
                      value={availEnd}
                      onChange={(e) => setAvailEnd(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                    />
                  </div>
                  <div className="lg:col-span-2">
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Min. Kapasitas</label>
                    <input
                      type="number"
                      min={1}
                      value={availCapacity}
                      onChange={(e) => setAvailCapacity(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                    />
                  </div>
                  <div className="flex items-end lg:col-span-3">
                    <button
                      type="submit"
                      className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 cursor-pointer"
                    >
                      <Search className="h-4 w-4" />
                      Cari Ruang Kosong
                    </button>
                  </div>
                </form>

                {availResults && (
                  <div className="mt-5 divide-y divide-slate-200 border-t border-slate-200 pt-3">
                    {availResults.length === 0 ? (
                      <p className="py-3 text-sm text-slate-500">
                        Tidak ada ruangan dengan kapasitas tersebut.
                      </p>
                    ) : (
                      availResults.map((r) => (
                        <div
                          key={r.id}
                          className="flex flex-col justify-between gap-3 py-3 sm:flex-row sm:items-center"
                        >
                          <div>
                            <p className="text-sm font-semibold text-slate-950">
                              {r.code} — {r.name}
                            </p>
                            <p className="text-xs text-slate-500">
                              {r.floor} · {r.capacity} orang ·{' '}
                              {r.availableForWindow ? (
                                <span className="font-semibold text-emerald-700">Tersedia pada slot ini</span>
                              ) : (
                                <span className="font-semibold text-red-700">{r.unavailableReason}</span>
                              )}
                            </p>
                          </div>
                          {r.availableForWindow && (
                            <button
                              type="button"
                              onClick={() =>
                                setBookingModalState({
                                  open: true,
                                  roomId: r.id,
                                  date: availDate,
                                  startTime: availStart,
                                  endTime: availEnd,
                                })
                              }
                              className="rounded-lg bg-[#1D4ED8] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1E40AF] whitespace-nowrap cursor-pointer"
                            >
                              Pesan Slot Ini
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>

              {/* Live Room Status Grid */}
              <div>
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-lg font-bold text-slate-950">Status Langsung Ruang Rapat</h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab('displays')}
                    className="text-xs font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                  >
                    Kelola Layar 16:9 →
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  {rooms.map((r) => {
                    const stateColor =
                      r.liveState === 'AVAILABLE'
                        ? 'text-emerald-700'
                        : r.liveState === 'OCCUPIED'
                          ? 'text-red-700'
                          : r.liveState === 'UPCOMING'
                            ? 'text-amber-700'
                            : 'text-slate-600';
                    const stateLabel =
                      r.liveState === 'AVAILABLE'
                        ? 'Tersedia'
                        : r.liveState === 'OCCUPIED'
                          ? 'Sedang Digunakan'
                          : r.liveState === 'UPCOMING'
                            ? 'Segera Dimulai'
                            : r.liveState === 'MAINTENANCE'
                              ? 'Maintenance'
                              : 'Nonaktif';

                    return (
                      <div
                        key={r.id}
                        className="overflow-hidden rounded-xl border border-slate-200 bg-white"
                      >
                        <div className="relative h-40 w-full bg-slate-100">
                          {r.photoUrl && (
                            <img
                              src={r.photoUrl}
                              alt={r.name}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          )}
                        </div>
                        <div className="p-5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-mono font-semibold text-slate-600">
                              {r.code} · {r.floor} · {r.capacity} Orang
                            </span>
                            <span className={`font-bold ${stateColor}`}>{stateLabel}</span>
                          </div>
                          <h3 className="mt-1 text-base font-bold text-slate-950">{r.name}</h3>

                          <div className="mt-3 border-t border-slate-100 pt-3 text-xs text-slate-600">
                            {r.currentBooking ? (
                              <p>
                                Berlangsung: <strong className="text-slate-900">{r.currentBooking.title}</strong>{' '}
                                <span className="font-mono tabular-nums">
                                  ({formatTimeID(r.currentBooking.startTime, timezone)}–
                                  {formatTimeID(r.currentBooking.endTime, timezone)})
                                </span>
                              </p>
                            ) : r.nextBooking ? (
                              <p>
                                Berikutnya: <strong className="text-slate-900">{r.nextBooking.title}</strong>{' '}
                                <span className="font-mono tabular-nums">
                                  ({formatTimeID(r.nextBooking.startTime, timezone)})
                                </span>
                              </p>
                            ) : (
                              <p>Tidak ada jadwal rapat dalam waktu dekat.</p>
                            )}
                          </div>

                          <div className="mt-4 flex items-center justify-between gap-2">
                            <span className="text-xs text-slate-500">
                              {r.requiresApproval ? 'Memerlukan Approval' : 'Konfirmasi Otomatis'}
                            </span>
                            <button
                              type="button"
                              disabled={r.status !== 'ACTIVE'}
                              onClick={() => setBookingModalState({ open: true, roomId: r.id })}
                              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                            >
                              Pesan Ruang
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {(activeTab === 'bookings' || activeTab === 'approvals') && (
            <BookingsAndApprovalView
              mode={activeTab}
              bookings={bookings}
              rooms={rooms}
              timezone={timezone}
              userRole={currentRole}
              onRefresh={loadWorkspaceData}
              onOpenNewBooking={(roomId) => setBookingModalState({ open: true, roomId })}
            />
          )}

          {(activeTab === 'rooms' || activeTab === 'maintenance' || activeTab === 'displays') && (
            <RoomsAndFacilitiesView
              section={activeTab}
              rooms={rooms}
              categories={categories}
              facilities={facilities}
              maintenances={maintenances}
              devices={devices}
              timezone={timezone}
              canManage={canManageRooms}
              onRefresh={loadWorkspaceData}
              onLaunchDisplay={(token) => setActiveDisplayToken(token)}
            />
          )}

          {(activeTab === 'reports' ||
            activeTab === 'users' ||
            activeTab === 'settings' ||
            activeTab === 'billing' ||
            activeTab === 'platform') && (
            <ReportsAndAdminView
              section={activeTab}
              timezone={timezone}
              isPlatformSuperAdmin={profile.isPlatformSuperAdmin}
              onRefreshGlobal={() => {
                loadSession();
                loadWorkspaceData();
              }}
            />
          )}
        </main>
      </div>

      {/* Booking Modal */}
      {bookingModalState.open && (
        <BookingModal
          rooms={rooms}
          initialRoomId={bookingModalState.roomId}
          initialDate={bookingModalState.date}
          initialStartTime={bookingModalState.startTime}
          initialEndTime={bookingModalState.endTime}
          onClose={() => setBookingModalState({ open: false })}
          onCreated={loadWorkspaceData}
        />
      )}

      {/* Tenant Onboarding Modal (PRD 7.2) */}
      {onboardingModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-lg font-bold text-slate-950">Daftarkan Workspace Perusahaan</h2>
              <button
                type="button"
                onClick={() => setOnboardingModalOpen(false)}
                className="rounded p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Setiap perusahaan memperoleh lingkungan data terisolasi (multi-tenant) dengan layanan penuh RuangSync Enterprise.
            </p>
            <form onSubmit={handleCreateTenantWorkspace} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Perusahaan</label>
                <input
                  type="text"
                  required
                  value={newCompanyName}
                  onChange={(e) => {
                    setNewCompanyName(e.target.value);
                    setNewCompanySlug(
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
                <label className="block text-xs font-semibold text-slate-700 mb-1">Slug Unik Perusahaan</label>
                <input
                  type="text"
                  required
                  value={newCompanySlug}
                  onChange={(e) => setNewCompanySlug(e.target.value)}
                  placeholder="sinar-karya-digital"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </div>
              {onboardingError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                  {onboardingError}
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setOnboardingModalOpen(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1E40AF] cursor-pointer"
                >
                  Buat Workspace Enterprise
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
