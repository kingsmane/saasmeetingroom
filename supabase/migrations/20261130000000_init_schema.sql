-- Migration: Initial Supabase PostgreSQL schema for RuangSync (Meeting Room Management SaaS)
-- Aligned with src/db/schema.ts and PRD v1.1

-- Extension untuk mencegah jadwal booking overlap langsung di level database (PRD Bab 9.2)
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ============================================================================
-- 1. SAAS & TENANT (PRD 10.1)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.tenants (
  id                    BIGSERIAL PRIMARY KEY,
  name                  TEXT NOT NULL,
  slug                  TEXT NOT NULL UNIQUE,
  status                TEXT NOT NULL DEFAULT 'ACTIVE'
                        CHECK (status IN ('ACTIVE', 'GRACE_PERIOD', 'SUSPENDED')),
  service_tier          TEXT NOT NULL DEFAULT 'ENTERPRISE',
  address               TEXT NOT NULL DEFAULT '',
  billing_contact_name  TEXT NOT NULL DEFAULT '',
  billing_contact_email TEXT NOT NULL DEFAULT '',
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.tenant_settings (
  id                        BIGSERIAL PRIMARY KEY,
  tenant_id                 BIGINT NOT NULL UNIQUE REFERENCES public.tenants(id) ON DELETE CASCADE,
  timezone                  TEXT NOT NULL DEFAULT 'Asia/Jakarta',
  operating_start           TEXT NOT NULL DEFAULT '08:00',
  operating_end             TEXT NOT NULL DEFAULT '18:00',
  working_days              TEXT NOT NULL DEFAULT '1,2,3,4,5',
  holidays_json             TEXT NOT NULL DEFAULT '[]',
  max_booking_duration_min  INTEGER NOT NULL DEFAULT 240,
  max_advance_days          INTEGER NOT NULL DEFAULT 30,
  checkin_window_before_min INTEGER NOT NULL DEFAULT 15,
  checkin_window_after_min  INTEGER NOT NULL DEFAULT 15,
  auto_noshow_enabled       BOOLEAN NOT NULL DEFAULT true,
  require_approval_default  BOOLEAN NOT NULL DEFAULT false,
  hold_slot_while_pending   BOOLEAN NOT NULL DEFAULT true,
  default_display_privacy   TEXT NOT NULL DEFAULT 'FULL'
                            CHECK (default_display_privacy IN ('FULL', 'MASK_TITLE', 'MASK_ALL')),
  qr_checkin_enabled        BOOLEAN NOT NULL DEFAULT true,
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================================
-- 2. IDENTITY & RBAC (PRD 10.2)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.users (
  id                      BIGSERIAL PRIMARY KEY,
  uid                     TEXT NOT NULL UNIQUE,
  email                   TEXT NOT NULL UNIQUE,
  password_hash           TEXT NOT NULL DEFAULT '',
  full_name               TEXT NOT NULL,
  avatar_url              TEXT NOT NULL DEFAULT '',
  is_platform_super_admin BOOLEAN NOT NULL DEFAULT false,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.sessions (
  id          BIGSERIAL PRIMARY KEY,
  user_id     BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL UNIQUE,
  user_agent  TEXT NOT NULL DEFAULT '',
  ip_address  TEXT NOT NULL DEFAULT '',
  expires_at  TIMESTAMPTZ NOT NULL,
  revoked_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON public.sessions (user_id);

CREATE TABLE IF NOT EXISTS public.tenant_users (
  id          BIGSERIAL PRIMARY KEY,
  tenant_id   BIGINT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id     BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  role        TEXT NOT NULL DEFAULT 'EMPLOYEE'
              CHECK (role IN ('TENANT_ADMIN', 'FACILITY_ADMIN', 'APPROVER', 'EMPLOYEE', 'REPORT_VIEWER')),
  department  TEXT NOT NULL DEFAULT 'General',
  status      TEXT NOT NULL DEFAULT 'ACTIVE'
              CHECK (status IN ('ACTIVE', 'INACTIVE')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id)
);
CREATE INDEX IF NOT EXISTS tenant_users_tenant_idx ON public.tenant_users (tenant_id);

CREATE TABLE IF NOT EXISTS public.tenant_invitations (
  id                 BIGSERIAL PRIMARY KEY,
  tenant_id          BIGINT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  email              TEXT NOT NULL,
  role               TEXT NOT NULL DEFAULT 'EMPLOYEE',
  department         TEXT NOT NULL DEFAULT 'General',
  status             TEXT NOT NULL DEFAULT 'PENDING'
                     CHECK (status IN ('PENDING', 'ACCEPTED', 'REVOKED')),
  invited_by_user_id BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tenant_invitations_tenant_idx ON public.tenant_invitations (tenant_id);

-- ============================================================================
-- 3. MEETING ROOM, FACILITY & MAINTENANCE (PRD 10.4)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.room_categories (
  id                        BIGSERIAL PRIMARY KEY,
  tenant_id                 BIGINT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  name                      TEXT NOT NULL,
  description               TEXT NOT NULL DEFAULT '',
  requires_approval_default BOOLEAN NOT NULL DEFAULT false,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS room_categories_tenant_idx ON public.room_categories (tenant_id);

CREATE TABLE IF NOT EXISTS public.facilities (
  id               BIGSERIAL PRIMARY KEY,
  tenant_id        BIGINT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  name             TEXT NOT NULL,
  icon_key         TEXT NOT NULL DEFAULT 'monitor',
  condition_status TEXT NOT NULL DEFAULT 'GOOD'
                   CHECK (condition_status IN ('GOOD', 'NEEDS_CHECK', 'OUT_OF_ORDER')),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS facilities_tenant_idx ON public.facilities (tenant_id);

CREATE TABLE IF NOT EXISTS public.rooms (
  id                BIGSERIAL PRIMARY KEY,
  tenant_id         BIGINT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  category_id       BIGINT REFERENCES public.room_categories(id) ON DELETE SET NULL,
  code              TEXT NOT NULL,
  name              TEXT NOT NULL,
  building          TEXT NOT NULL DEFAULT 'Gedung Utama',
  floor             TEXT NOT NULL DEFAULT 'Lantai 1',
  capacity          INTEGER NOT NULL DEFAULT 8 CHECK (capacity > 0),
  description       TEXT NOT NULL DEFAULT '',
  photo_url         TEXT NOT NULL DEFAULT '',
  status            TEXT NOT NULL DEFAULT 'ACTIVE'
                    CHECK (status IN ('ACTIVE', 'INACTIVE', 'MAINTENANCE')),
  requires_approval BOOLEAN NOT NULL DEFAULT false,
  display_privacy   TEXT NOT NULL DEFAULT 'INHERIT'
                    CHECK (display_privacy IN ('INHERIT', 'FULL', 'MASK_TITLE', 'MASK_ALL')),
  operating_start   TEXT NOT NULL DEFAULT '08:00',
  operating_end     TEXT NOT NULL DEFAULT '18:00',
  usage_notes       TEXT NOT NULL DEFAULT '',
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);
CREATE INDEX IF NOT EXISTS rooms_tenant_idx ON public.rooms (tenant_id);

CREATE TABLE IF NOT EXISTS public.room_facilities (
  id          BIGSERIAL PRIMARY KEY,
  tenant_id   BIGINT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  room_id     BIGINT NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  facility_id BIGINT NOT NULL REFERENCES public.facilities(id) ON DELETE CASCADE,
  UNIQUE (room_id, facility_id)
);
CREATE INDEX IF NOT EXISTS room_facilities_tenant_idx ON public.room_facilities (tenant_id);

CREATE TABLE IF NOT EXISTS public.room_maintenance (
  id                 BIGSERIAL PRIMARY KEY,
  tenant_id          BIGINT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  room_id            BIGINT NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  reason             TEXT NOT NULL,
  pic_name           TEXT NOT NULL,
  start_time         TIMESTAMPTZ NOT NULL,
  end_time           TIMESTAMPTZ NOT NULL,
  status             TEXT NOT NULL DEFAULT 'SCHEDULED'
                     CHECK (status IN ('SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
  created_by_user_id BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (start_time < end_time)
);
CREATE INDEX IF NOT EXISTS room_maintenance_tenant_room_idx ON public.room_maintenance (tenant_id, room_id);

-- ============================================================================
-- 4. BOOKING, APPROVAL, CHECK-IN & DISPLAY DEVICE (PRD 10.4)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.bookings (
  id                  BIGSERIAL PRIMARY KEY,
  tenant_id           BIGINT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  room_id             BIGINT NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  user_id             BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
  booking_code        TEXT NOT NULL UNIQUE,
  title               TEXT NOT NULL,
  description         TEXT NOT NULL DEFAULT '',
  organizer_name      TEXT NOT NULL,
  organizer_email     TEXT NOT NULL,
  department          TEXT NOT NULL DEFAULT 'General',
  start_time          TIMESTAMPTZ NOT NULL,
  end_time            TIMESTAMPTZ NOT NULL,
  attendee_count      INTEGER NOT NULL DEFAULT 2 CHECK (attendee_count > 0),
  attendees_json      TEXT NOT NULL DEFAULT '[]',
  status              TEXT NOT NULL DEFAULT 'CONFIRMED'
                      CHECK (status IN ('PENDING_APPROVAL', 'CONFIRMED', 'REJECTED', 'CANCELLED', 'COMPLETED', 'NO_SHOW')),
  source              TEXT NOT NULL DEFAULT 'WEB'
                      CHECK (source IN ('WEB', 'DISPLAY')),
  checkin_pin         TEXT NOT NULL DEFAULT '1234',
  cancellation_reason TEXT NOT NULL DEFAULT '',
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (start_time < end_time),
  CONSTRAINT bookings_no_overlap_excl EXCLUDE USING gist (
    room_id WITH =,
    tstzrange(start_time, end_time, '[)') WITH &&
  ) WHERE (status IN ('PENDING_APPROVAL', 'CONFIRMED'))
);
CREATE INDEX IF NOT EXISTS bookings_tenant_room_time_idx ON public.bookings (tenant_id, room_id, start_time, end_time);
CREATE INDEX IF NOT EXISTS bookings_tenant_status_idx ON public.bookings (tenant_id, status);

CREATE TABLE IF NOT EXISTS public.booking_approvals (
  id               BIGSERIAL PRIMARY KEY,
  tenant_id        BIGINT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  booking_id       BIGINT NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  approver_user_id BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
  approver_name    TEXT NOT NULL,
  decision         TEXT NOT NULL CHECK (decision IN ('APPROVED', 'REJECTED')),
  reason           TEXT NOT NULL DEFAULT '',
  decided_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS booking_approvals_tenant_booking_idx ON public.booking_approvals (tenant_id, booking_id);

CREATE TABLE IF NOT EXISTS public.booking_checkins (
  id                    BIGSERIAL PRIMARY KEY,
  tenant_id             BIGINT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  booking_id            BIGINT NOT NULL UNIQUE REFERENCES public.bookings(id) ON DELETE CASCADE,
  checked_in_by_user_id BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
  checked_in_by_name    TEXT NOT NULL,
  method                TEXT NOT NULL DEFAULT 'WEB'
                        CHECK (method IN ('WEB', 'TOUCHSCREEN', 'QR')),
  check_in_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  check_out_at          TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS booking_checkins_tenant_idx ON public.booking_checkins (tenant_id);

CREATE TABLE IF NOT EXISTS public.room_display_devices (
  id                BIGSERIAL PRIMARY KEY,
  tenant_id         BIGINT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  room_id           BIGINT NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  device_name       TEXT NOT NULL,
  token_hash        TEXT NOT NULL UNIQUE,
  token_prefix      TEXT NOT NULL,
  status            TEXT NOT NULL DEFAULT 'ACTIVE'
                    CHECK (status IN ('ACTIVE', 'REVOKED')),
  last_seen_at      TIMESTAMPTZ,
  paired_by_user_id BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS room_display_devices_tenant_room_idx ON public.room_display_devices (tenant_id, room_id);

-- ============================================================================
-- 5. NOTIFICATION, ENTERPRISE BILLING & AUDIT LOG (PRD 10.3 & 10.4)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.notifications (
  id                  BIGSERIAL PRIMARY KEY,
  tenant_id           BIGINT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id             BIGINT REFERENCES public.users(id) ON DELETE CASCADE,
  type                TEXT NOT NULL,
  title               TEXT NOT NULL,
  message             TEXT NOT NULL,
  is_read             BOOLEAN NOT NULL DEFAULT false,
  delivery_channel    TEXT NOT NULL DEFAULT 'IN_APP'
                      CHECK (delivery_channel IN ('IN_APP', 'EMAIL')),
  delivery_status     TEXT NOT NULL DEFAULT 'SENT'
                      CHECK (delivery_status IN ('SENT', 'FAILED', 'RETRIED')),
  related_entity_type TEXT NOT NULL DEFAULT '',
  related_entity_id   TEXT NOT NULL DEFAULT '',
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notifications_tenant_user_idx ON public.notifications (tenant_id, user_id);

CREATE TABLE IF NOT EXISTS public.invoices (
  id             BIGSERIAL PRIMARY KEY,
  tenant_id      BIGINT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  invoice_number TEXT NOT NULL UNIQUE,
  billing_period TEXT NOT NULL,
  amount_idr     INTEGER NOT NULL,
  status         TEXT NOT NULL DEFAULT 'ISSUED'
                 CHECK (status IN ('DRAFT', 'ISSUED', 'PAID', 'OVERDUE', 'VOID')),
  payment_method TEXT NOT NULL DEFAULT 'Virtual Account Enterprise',
  notes          TEXT NOT NULL DEFAULT 'Langganan RuangSync Enterprise',
  issued_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  due_at         TIMESTAMPTZ NOT NULL,
  paid_at        TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS invoices_tenant_idx ON public.invoices (tenant_id);

CREATE TABLE IF NOT EXISTS public.payment_webhook_events (
  id           BIGSERIAL PRIMARY KEY,
  tenant_id    BIGINT REFERENCES public.tenants(id) ON DELETE SET NULL,
  invoice_id   BIGINT REFERENCES public.invoices(id) ON DELETE SET NULL,
  event_id     TEXT NOT NULL UNIQUE,
  event_type   TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  verified     BOOLEAN NOT NULL DEFAULT true,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id            BIGSERIAL PRIMARY KEY,
  tenant_id     BIGINT REFERENCES public.tenants(id) ON DELETE SET NULL,
  actor_user_id BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
  actor_email   TEXT NOT NULL,
  action        TEXT NOT NULL,
  entity_type   TEXT NOT NULL,
  entity_id     TEXT NOT NULL DEFAULT '',
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_logs_tenant_time_idx ON public.audit_logs (tenant_id, created_at);

-- ============================================================================
-- 6. ROW LEVEL SECURITY (PRD 9.1 & Keamanan Supabase Data API)
-- ============================================================================
-- Mengaktifkan RLS tanpa policy publik mencegah akses langsung via anon key.
-- Backend Express yang terhubung via connection string postgres/service_role tetap dapat mengakses penuh.
ALTER TABLE public.tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_facilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_maintenance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_checkins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_display_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
