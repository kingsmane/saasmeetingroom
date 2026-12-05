import React, { useState } from 'react';
import {
  ArrowRight,
  Building2,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  Lock,
  MonitorSmartphone,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { AuthModal, type AuthMode } from './AuthModal';

interface LandingPageProps {
  onAuthenticated: () => Promise<void>;
  authError: string | null;
}

const HERO_IMAGE = '/src/assets/images/hero_boardroom_workspace_1796021792379.jpg';
const BOARDROOM_IMAGE = '/src/assets/images/room_executive_boardroom_1796021792946.jpg';
const COLLAB_IMAGE = '/src/assets/images/room_collab_studio_1796021793461.jpg';

export const LandingPage: React.FC<LandingPageProps> = ({ onAuthenticated, authError }) => {
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<AuthMode | null>(null);

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
      {/* Top Bar Contract: strictly 3 zones — 1-line Brand, 4 nav links, 1 primary CTA */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-8 px-6 py-4">
          <a
            href="#top"
            className="text-lg font-bold tracking-tight text-slate-950 whitespace-nowrap shrink-0"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            RuangSync
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a
              href="#kemampuan"
              className="hover:text-slate-950 transition-colors whitespace-nowrap shrink-0"
            >
              Kemampuan
            </a>
            <a
              href="#layar-display"
              className="hover:text-slate-950 transition-colors whitespace-nowrap shrink-0"
            >
              Layar 16:9
            </a>
            <a
              href="#enterprise"
              className="hover:text-slate-950 transition-colors whitespace-nowrap shrink-0"
            >
              Model Enterprise
            </a>
            <a
              href="#keamanan"
              className="hover:text-slate-950 transition-colors whitespace-nowrap shrink-0"
            >
              Keamanan
            </a>
          </nav>

          <button
            type="button"
            onClick={() => setAuthModalMode('login')}
            className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Masuk / Daftar
          </button>
        </div>
      </header>

      <main id="top">
        {/* Hero Section: Balanced 2-column split with items-stretch */}
        <section className="mx-auto max-w-[1200px] px-6 pt-12 pb-16 lg:pt-16 lg:pb-20">
          <div className="grid grid-cols-1 items-stretch gap-10 lg:grid-cols-12">
            <div className="flex flex-col justify-center lg:col-span-6">
              <p className="text-sm font-medium text-[#1D4ED8] mb-3">
                Platform Manajemen Ruang Rapat SaaS Multi-Tenant
              </p>
              <h1 className="text-[clamp(2.25rem,4vw,3.5rem)] font-bold leading-[1.12] tracking-tight text-slate-950">
                Kelola ruang rapat perusahaan tanpa benturan jadwal.
              </h1>
              <p className="mt-5 max-w-[58ch] text-base leading-relaxed text-slate-600">
                Satu sistem terpusat untuk pencarian ketersediaan, pemesanan real-time, alur persetujuan,
                check-in kehadiran, pemeliharaan ruang, hingga layar touchscreen 16:9 di depan setiap ruangan.
              </p>

              {authError && (
                <div
                  role="alert"
                  className="mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
                >
                  {authError}
                </div>
              )}

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => setAuthModalMode('register')}
                  className="inline-flex items-center gap-2.5 rounded-lg bg-[#1D4ED8] px-6 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Daftarkan Perusahaan
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setAuthModalMode('login')}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-5 py-3.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Masuk Akun
                </button>
                <a
                  href="#layar-display"
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0"
                >
                  Layar 16:9
                </a>
              </div>

              <div className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                <span>Satu layanan standar Enterprise</span>
                <span aria-hidden="true">·</span>
                <span>Isolasi data per tenant</span>
                <span aria-hidden="true">·</span>
                <span>Sinkronisasi WebSocket real-time</span>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative h-full min-h-[320px] overflow-hidden rounded-xl border border-slate-200 bg-slate-900">
                {!heroImgFailed ? (
                  <img
                    src={HERO_IMAGE}
                    alt="Koridor ruang rapat eksekutif modern dengan layar touchscreen 16:9 di depan pintu kaca"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgFailed(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center bg-slate-900 p-8 text-slate-200">
                    <MonitorSmartphone className="h-10 w-10 text-blue-400 mb-3" />
                    <p className="text-sm font-medium">RuangSync Enterprise Meeting Room Display</p>
                  </div>
                )}
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/85 via-slate-950/40 to-transparent p-6 text-white">
                  <p className="text-xs font-medium text-blue-200">
                    MR-01 · Garuda Executive Boardroom · Lantai 18
                  </p>
                  <p className="mt-1 text-sm font-semibold">
                    Status ruangan diperbarui seketika di web portal dan layar koridor 16:9.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Full-width 4-column operational baseline strip below hero split */}
          <div className="mt-12 grid grid-cols-2 gap-6 border-t border-b border-slate-200 py-7 lg:grid-cols-4">
            <div>
              <p className="font-mono text-2xl font-bold text-slate-950 tabular-nums">0 Konflik</p>
              <p className="mt-1 text-sm text-slate-600">Validasi transaksi database mencegah double-booking</p>
            </div>
            <div>
              <p className="font-mono text-2xl font-bold text-slate-950 tabular-nums">16:9</p>
              <p className="mt-1 text-sm text-slate-600">Mode layar touchscreen landscape khusus depan ruangan</p>
            </div>
            <div>
              <p className="font-mono text-2xl font-bold text-slate-950 tabular-nums">6 Role</p>
              <p className="mt-1 text-sm text-slate-600">Kontrol akses RBAC ketat diverifikasi di sisi server</p>
            </div>
            <div>
              <p className="font-mono text-2xl font-bold text-slate-950 tabular-nums">100%</p>
              <p className="mt-1 text-sm text-slate-600">Akses penuh seluruh fitur dalam satu layanan Enterprise</p>
            </div>
          </div>
        </section>

        {/* Core Capabilities — Asymmetric Bento Grid */}
        <section id="kemampuan" className="border-t border-slate-200 bg-white py-16 lg:py-20">
          <div className="mx-auto max-w-[1200px] px-6">
            <div className="max-w-2xl">
              <h2 className="text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
                Siklus penuh penggunaan ruang rapat dalam satu kendali.
              </h2>
              <p className="mt-3 text-base text-slate-600">
                Dirancang untuk operasional kantor modern dengan isolasi data antarperusahaan dan alur kerja yang terdokumentasi.
              </p>
            </div>

            <div className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-7 lg:col-span-7">
                <div className="flex items-center gap-3 text-[#1D4ED8]">
                  <CalendarCheck2 className="h-5 w-5" />
                  <span className="text-sm font-semibold">01. Ketersediaan & Pencegahan Benturan</span>
                </div>
                <h3 className="mt-4 text-xl font-bold text-slate-950">
                  Pencarian ruang berbasis kapasitas, fasilitas, dan jadwal pemeliharaan
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">
                  Setiap permintaan pemesanan divalidasi langsung dalam transaksi PostgreSQL dengan penguncian baris ruangan. Permintaan bersamaan tidak dapat mengambil slot yang sama, sementara jadwal maintenance otomatis memblokir ketersediaan.
                </p>
                <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                    <img
                      src={BOARDROOM_IMAGE}
                      alt="Garuda Executive Boardroom"
                      referrerPolicy="no-referrer"
                      className="h-36 w-full object-cover"
                    />
                    <div className="p-3.5">
                      <p className="text-sm font-semibold text-slate-900">Garuda Executive Boardroom</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Lantai 18 · 16 Orang · Perlu Approval
                      </p>
                    </div>
                  </div>
                  <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                    <img
                      src={COLLAB_IMAGE}
                      alt="Cendrawasih Collab Studio"
                      referrerPolicy="no-referrer"
                      className="h-36 w-full object-cover"
                    />
                    <div className="p-3.5">
                      <p className="text-sm font-semibold text-slate-900">Cendrawasih Collab Studio</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Lantai 12 · 8 Orang · Booking Instan
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-col justify-between gap-6 lg:col-span-5">
                <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-7">
                  <div className="flex items-center gap-3 text-[#1D4ED8]">
                    <CheckCircle2 className="h-5 w-5" />
                    <span className="text-sm font-semibold">02. Approval Workflow & Check-in</span>
                  </div>
                  <h3 className="mt-3 text-lg font-bold text-slate-950">
                    Persetujuan terdokumentasi & verifikasi kehadiran
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">
                    Atur kebijakan persetujuan per ruangan atau kategori. Approver dapat menyetujui atau menolak disertai alasan wajib. Check-in mendukung web, QR code, dan PIN touchscreen untuk mencegah ruang kosong tak terpakai.
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-7">
                  <div className="flex items-center gap-3 text-[#1D4ED8]">
                    <Users className="h-5 w-5" />
                    <span className="text-sm font-semibold">03. Utilisasi & Audit Log</span>
                  </div>
                  <h3 className="mt-3 text-lg font-bold text-slate-950">
                    Laporan pemanfaatan ruangan & jejak audit lengkap
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">
                    Pantau jam pemakaian per ruang, frekuensi departemen, tingkat pembatalan serta no-show dengan ekspor CSV. Setiap perubahan booking, hak akses, dan perangkat display tercatat permanen.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 16:9 Meeting Room Display Showcase */}
        <section id="layar-display" className="border-t border-slate-200 bg-[#0F172A] py-16 text-white lg:py-20">
          <div className="mx-auto max-w-[1200px] px-6">
            <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12">
              <div className="lg:col-span-5">
                <p className="text-sm font-medium text-blue-300">Meeting Room Display · Landscape 16:9</p>
                <h2 className="mt-3 text-2xl font-bold tracking-tight text-white sm:text-3xl">
                  Layar interaktif di depan setiap ruangan, terhubung real-time.
                </h2>
                <p className="mt-4 text-sm leading-relaxed text-slate-300">
                  Berjalan langsung melalui browser kiosk tanpa aplikasi native. Satu perangkat dipasangkan dengan satu ruangan menggunakan token perangkat terbatas yang dapat dicabut sewaktu-waktu.
                </p>
                <ul className="mt-6 space-y-3 text-sm text-slate-200">
                  <li className="flex items-start gap-2.5">
                    <Clock className="mt-0.5 h-4 w-4 text-blue-400 shrink-0" />
                    <span>Menampilkan status Available, Upcoming, Occupied, atau Maintenance seketika.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <MonitorSmartphone className="mt-0.5 h-4 w-4 text-blue-400 shrink-0" />
                    <span>Check-in dan booking langsung melalui touchscreen dengan aturan konflik yang sama.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Lock className="mt-0.5 h-4 w-4 text-blue-400 shrink-0" />
                    <span>Mode privasi layar menyamarkan judul atau nama pemesan pada rapat rahasia.</span>
                  </li>
                </ul>
              </div>

              {/* Stylized 16:9 Hardware Display Preview */}
              <div className="lg:col-span-7">
                <div className="aspect-video w-full overflow-hidden rounded-xl border border-slate-700 bg-slate-950 p-5 shadow-2xl">
                  <div className="grid h-full grid-cols-12 gap-5">
                    <div className="col-span-7 flex flex-col justify-between rounded-lg bg-[#064E3B] p-6">
                      <div>
                        <p className="text-xs font-medium text-emerald-200">
                          MR-02 · Menara Sudirman · Lantai 12 · 8 Orang
                        </p>
                        <h3 className="mt-2 text-2xl font-bold text-white">Cendrawasih Collab Studio</h3>
                      </div>
                      <div>
                        <p className="text-xs font-semibold tracking-wide text-emerald-200">STATUS RUANGAN</p>
                        <p className="mt-1 text-3xl font-bold text-white">Tersedia</p>
                        <p className="mt-1 text-xs text-emerald-100">
                          Kosong hingga 14:30 WIB · Berikutnya: Sprint Review Produk
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="rounded-lg bg-white px-4 py-2 text-xs font-bold text-emerald-950">
                          Book Room
                        </span>
                        <span className="rounded-lg border border-emerald-400/40 px-4 py-2 text-xs font-semibold text-white">
                          Lihat Jadwal
                        </span>
                      </div>
                    </div>
                    <div className="col-span-5 flex flex-col justify-between rounded-lg border border-slate-800 bg-slate-900/90 p-5">
                      <div className="flex items-baseline justify-between border-b border-slate-800 pb-3">
                        <span className="font-mono text-2xl font-bold text-white tabular-nums">13:45</span>
                        <span className="text-xs text-slate-400">Asia/Jakarta</span>
                      </div>
                      <div className="space-y-3 my-auto">
                        <div>
                          <p className="font-mono text-xs text-slate-400 tabular-nums">14:30 – 15:30</p>
                          <p className="text-sm font-semibold text-white">Sprint Review Produk</p>
                          <p className="text-xs text-slate-400">Product & Engineering</p>
                        </div>
                        <div className="border-t border-slate-800 pt-3">
                          <p className="font-mono text-xs text-slate-400 tabular-nums">16:00 – 17:00</p>
                          <p className="text-sm font-semibold text-white">Sinkronisasi Operasional</p>
                          <p className="text-xs text-slate-400">Workspace Operations</p>
                        </div>
                      </div>
                      <p className="text-[11px] text-slate-400">
                        Mode Kiosk 16:9 · Token perangkat terbatas
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Single Enterprise Model & Security Section */}
        <section id="enterprise" className="mx-auto max-w-[1200px] px-6 py-16 lg:py-20">
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
            <div className="rounded-xl border border-slate-200 bg-white p-8 lg:col-span-7">
              <div className="flex items-center gap-2.5 text-[#1D4ED8]">
                <Building2 className="h-5 w-5" />
                <span className="text-sm font-semibold">Satu Layanan Standar</span>
              </div>
              <h2 className="mt-3 text-2xl font-bold tracking-tight text-slate-950">
                RuangSync Enterprise — tanpa tingkatan paket.
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-slate-600">
                Seluruh perusahaan pelanggan langsung memperoleh cakupan fitur produk yang sama tanpa pembatasan tier Basic, Starter, maupun Professional. Perbedaan kebijakan booking, jam operasional, dan struktur ruangan dikelola melalui konfigurasi tenant masing-masing.
              </p>

              <div className="mt-6 grid grid-cols-1 gap-3 border-t border-slate-200 pt-6 sm:grid-cols-2 text-sm text-slate-700">
                <div>· Multi-tenant terisolasi penuh</div>
                <div>· Ruang rapat & fasilitas tak terbatas</div>
                <div>· Approval workflow & audit log</div>
                <div>· Check-in Web, QR & Touchscreen</div>
                <div>· Layar Meeting Room Display 16:9</div>
                <div>· Billing Enterprise & retensi data aman</div>
              </div>

              <div className="mt-8">
                <button
                  type="button"
                  onClick={() => setAuthModalMode('login')}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#1E40AF] cursor-pointer"
                >
                  Masuk & Buka Workspace Enterprise
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div id="keamanan" className="rounded-xl border border-slate-200 bg-white p-8 lg:col-span-5">
              <div className="flex items-center gap-2.5 text-slate-900">
                <ShieldCheck className="h-5 w-5 text-[#1D4ED8]" />
                <span className="text-sm font-semibold">Arsitektur Keamanan & Retensi</span>
              </div>
              <h3 className="mt-3 text-xl font-bold text-slate-950">
                Isolasi tenant ketat dan perlindungan data operasional.
              </h3>
              <dl className="mt-5 space-y-4 text-sm">
                <div>
                  <dt className="font-semibold text-slate-900">Otorisasi di Sisi Server</dt>
                  <dd className="mt-0.5 text-slate-600">
                    Seluruh query database diikat dengan <code>tenant_id</code> dari sesi terverifikasi, bukan input bebas klien.
                  </dd>
                </div>
                <div>
                  <dt className="font-semibold text-slate-900">Kredensial Display Terbatas</dt>
                  <dd className="mt-0.5 text-slate-600">
                    Layar depan ruang memakai device token ter-hash yang hanya dapat mengakses satu ruangan tertentu.
                  </dd>
                </div>
                <div>
                  <dt className="font-semibold text-slate-900">Tanpa Penghapusan Otomatis</dt>
                  <dd className="mt-0.5 text-slate-600">
                    Status penangguhan billing tidak pernah menghapus data operasional maupun riwayat audit tenant.
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white py-8">
        <div className="mx-auto flex max-w-[1200px] flex-col items-center justify-between gap-4 px-6 text-sm text-slate-500 sm:flex-row">
          <span className="font-semibold text-slate-900">RuangSync</span>
          <span>Meeting Room Management SaaS Platform · Layanan Enterprise</span>
          <span>© 2026 RuangSync</span>
        </div>
      </footer>

      {authModalMode && (
        <AuthModal
          initialMode={authModalMode}
          onClose={() => setAuthModalMode(null)}
          onAuthenticated={onAuthenticated}
          externalError={authError}
        />
      )}
    </div>
  );
};
