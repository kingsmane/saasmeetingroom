-- Migration & Seed: Native Email/Password Auth (tanpa Firebase) + Akun Administrator
-- Email: herman.sadi@gmail.com | Nama: herman | Password awal: Admin123!

-- 1. Pastikan kolom password_hash & tabel sessions tersedia (aman dijalankan ulang)
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS password_hash TEXT NOT NULL DEFAULT '';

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
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;

-- 2. Seed Platform Super Admin (herman.sadi@gmail.com) dengan scrypt hash untuk password: Admin123!
INSERT INTO public.users (uid, email, password_hash, full_name, avatar_url, is_platform_super_admin)
VALUES (
  'seed-admin-herman',
  'herman.sadi@gmail.com',
  'scrypt$6cfa87e4669922b236eb3ca4ead93cc8$289b2595b7fa45c90edfbf93b6082d6fcc9c3741d2b7cd5f2c6a8f269ab22f70d21bbf283d5bd47bfb33808b627fc4fb9c85221e98e20cc5a24d75319d0d273e',
  'herman',
  '',
  true
)
ON CONFLICT (email) DO UPDATE
SET
  password_hash = EXCLUDED.password_hash,
  full_name = EXCLUDED.full_name,
  is_platform_super_admin = true,
  updated_at = now();

-- 3. Pastikan tenant Enterprise default tersedia dan herman menjadi TENANT_ADMIN
INSERT INTO public.tenants (name, slug, status, service_tier, billing_contact_name, billing_contact_email)
VALUES ('RuangSync Enterprise HQ', 'ruangsync-hq', 'ACTIVE', 'ENTERPRISE', 'herman', 'herman.sadi@gmail.com')
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.tenant_settings (tenant_id)
SELECT id FROM public.tenants WHERE slug = 'ruangsync-hq'
ON CONFLICT (tenant_id) DO NOTHING;

INSERT INTO public.tenant_users (tenant_id, user_id, role, department, status)
SELECT t.id, u.id, 'TENANT_ADMIN', 'Executive & IT', 'ACTIVE'
FROM public.tenants t
JOIN public.users u ON u.email = 'herman.sadi@gmail.com'
WHERE t.slug = 'ruangsync-hq'
ON CONFLICT (tenant_id, user_id) DO UPDATE
SET role = 'TENANT_ADMIN', status = 'ACTIVE';
