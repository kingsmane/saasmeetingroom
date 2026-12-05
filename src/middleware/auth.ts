import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { roomDisplayDevices, sessions, tenants, tenantUsers, users } from '../db/schema.ts';
import type { TenantRole } from '../shared/types.ts';

export interface AuthRequest extends Request {
  authUser?: {
    id: number;
    uid: string;
    email: string;
    fullName: string;
    avatarUrl: string;
    isPlatformSuperAdmin: boolean;
  };
  tenantId?: number;
  tenantStatus?: string;
  tenantRole?: TenantRole | 'PLATFORM_SUPER_ADMIN';
  displayDevice?: {
    deviceId: number;
    tenantId: number;
    roomId: number;
    deviceName: string;
  };
}

const OWNER_EMAIL = (process.env.PLATFORM_OWNER_EMAIL || '').trim().toLowerCase();

// Lightweight in-memory rate limiter for auth & display endpoints
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip || 'unknown'}:${req.path}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    bucket.count += 1;
    if (bucket.count > maxRequests) {
      return res.status(429).json({
        error: 'Terlalu banyak permintaan. Silakan coba lagi beberapa saat lagi.',
      });
    }
    return next();
  };
}

export function hashDeviceToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt$')) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3) return false;
  const [, salt, hexHash] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hexHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export async function createUserSession(
  userId: number,
  meta?: { userAgent?: string; ipAddress?: string }
): Promise<{ token: string; expiresAt: Date }> {
  const rawToken = `rs_${crypto.randomBytes(32).toString('hex')}`;
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

  await db.insert(sessions).values({
    userId,
    tokenHash,
    userAgent: (meta?.userAgent || '').slice(0, 250),
    ipAddress: (meta?.ipAddress || '').slice(0, 80),
    expiresAt,
  });

  return { token: rawToken, expiresAt };
}

export async function verifySessionToken(rawToken: string) {
  if (!rawToken) return null;
  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();
  const rows = await db
    .select({
      user: users,
      sessionId: sessions.id,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(
      and(
        eq(sessions.tokenHash, tokenHash),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, now)
      )
    )
    .limit(1);

  if (rows.length === 0) return null;
  const u = rows[0].user;
  const shouldBeSuperAdmin = Boolean(OWNER_EMAIL) && u.email.toLowerCase() === OWNER_EMAIL;
  if (shouldBeSuperAdmin && !u.isPlatformSuperAdmin) {
    const [updated] = await db
      .update(users)
      .set({ isPlatformSuperAdmin: true, updatedAt: now })
      .where(eq(users.id, u.id))
      .returning();
    return updated;
  }
  return u;
}

export async function revokeSessionToken(rawToken: string) {
  if (!rawToken) return;
  const tokenHash = hashSessionToken(rawToken);
  await db
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(eq(sessions.tokenHash, tokenHash));
}

export async function revokeAllUserSessions(userId: number) {
  await db
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
}

export async function getOrCreateUser(uid: string, email: string, fullName: string, avatarUrl: string) {
  try {
    const normalizedEmail = email.toLowerCase();
    const shouldBeSuperAdmin = Boolean(OWNER_EMAIL) && normalizedEmail === OWNER_EMAIL;

    const existing = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    if (existing.length > 0) {
      const [updated] = await db
        .update(users)
        .set({
          email: normalizedEmail,
          fullName: fullName || existing[0].fullName,
          avatarUrl: avatarUrl || existing[0].avatarUrl,
          isPlatformSuperAdmin: existing[0].isPlatformSuperAdmin || shouldBeSuperAdmin,
          updatedAt: new Date(),
        })
        .where(eq(users.uid, uid))
        .returning();
      return updated;
    }

    // Link pre-seeded user row by email (e.g., seeded administrator) to real Firebase UID on first login
    const existingByEmail = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);
    if (existingByEmail.length > 0) {
      const [linked] = await db
        .update(users)
        .set({
          uid,
          fullName: fullName || existingByEmail[0].fullName,
          avatarUrl: avatarUrl || existingByEmail[0].avatarUrl,
          isPlatformSuperAdmin: existingByEmail[0].isPlatformSuperAdmin || shouldBeSuperAdmin,
          updatedAt: new Date(),
        })
        .where(eq(users.id, existingByEmail[0].id))
        .returning();
      return linked;
    }

    const totalUsers = await db.select({ id: users.id }).from(users).limit(1);
    const isFirstUser = totalUsers.length === 0;

    const [created] = await db
      .insert(users)
      .values({
        uid,
        email: normalizedEmail,
        fullName: fullName || normalizedEmail.split('@')[0],
        avatarUrl: avatarUrl || '',
        isPlatformSuperAdmin: shouldBeSuperAdmin || isFirstUser,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: normalizedEmail,
          fullName: fullName || normalizedEmail.split('@')[0],
          avatarUrl: avatarUrl || '',
          updatedAt: new Date(),
        },
      })
      .returning();

    return created;
  } catch (error) {
    console.error('Database error during user synchronization:', error);
    throw new Error('Gagal memverifikasi profil pengguna.', { cause: error });
  }
}

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Akses ditolak: Token autentikasi tidak ditemukan.' });
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return res.status(401).json({ error: 'Akses ditolak: Token autentikasi kosong.' });
  }

  try {
    const dbUser = await verifySessionToken(token);
    if (!dbUser) {
      return res.status(401).json({ error: 'Sesi autentikasi tidak valid atau telah berakhir.' });
    }
    req.authUser = {
      id: dbUser.id,
      uid: dbUser.uid,
      email: dbUser.email,
      fullName: dbUser.fullName,
      avatarUrl: dbUser.avatarUrl,
      isPlatformSuperAdmin: dbUser.isPlatformSuperAdmin,
    };
    return next();
  } catch (error) {
    console.error('Auth verification failed:', error);
    return res.status(401).json({ error: 'Sesi autentikasi tidak valid atau telah berakhir.' });
  }
};

export const requireTenantContext = async (req: AuthRequest, res: Response, next: NextFunction) => {
  if (!req.authUser) {
    return res.status(401).json({ error: 'Autentikasi diperlukan.' });
  }

  try {
    const requestedTenantIdRaw = req.headers['x-tenant-id'];
    const requestedTenantId =
      typeof requestedTenantIdRaw === 'string' && /^\d+$/.test(requestedTenantIdRaw)
        ? Number(requestedTenantIdRaw)
        : null;

    if (requestedTenantId !== null) {
      const membership = await db
        .select({
          tenantId: tenantUsers.tenantId,
          role: tenantUsers.role,
          memberStatus: tenantUsers.status,
          tenantStatus: tenants.status,
        })
        .from(tenantUsers)
        .innerJoin(tenants, eq(tenantUsers.tenantId, tenants.id))
        .where(and(eq(tenantUsers.tenantId, requestedTenantId), eq(tenantUsers.userId, req.authUser.id)))
        .limit(1);

      if (membership.length > 0 && membership[0].memberStatus === 'ACTIVE') {
        req.tenantId = membership[0].tenantId;
        req.tenantStatus = membership[0].tenantStatus;
        req.tenantRole = membership[0].role as TenantRole;
        return next();
      }

      if (req.authUser.isPlatformSuperAdmin) {
        const tenantRow = await db
          .select({ id: tenants.id, status: tenants.status })
          .from(tenants)
          .where(eq(tenants.id, requestedTenantId))
          .limit(1);
        if (tenantRow.length > 0) {
          req.tenantId = tenantRow[0].id;
          req.tenantStatus = tenantRow[0].status;
          req.tenantRole = 'PLATFORM_SUPER_ADMIN';
          return next();
        }
      }

      return res.status(403).json({
        error: 'Isolasi tenant: Anda tidak memiliki akses ke workspace perusahaan tersebut.',
      });
    }

    // Fallback to user's first active tenant
    const firstMembership = await db
      .select({
        tenantId: tenantUsers.tenantId,
        role: tenantUsers.role,
        tenantStatus: tenants.status,
      })
      .from(tenantUsers)
      .innerJoin(tenants, eq(tenantUsers.tenantId, tenants.id))
      .where(and(eq(tenantUsers.userId, req.authUser.id), eq(tenantUsers.status, 'ACTIVE')))
      .limit(1);

    if (firstMembership.length === 0) {
      return res.status(403).json({
        error: 'Belum ada workspace aktif. Silakan daftarkan perusahaan terlebih dahulu.',
      });
    }

    req.tenantId = firstMembership[0].tenantId;
    req.tenantStatus = firstMembership[0].tenantStatus;
    req.tenantRole = firstMembership[0].role as TenantRole;
    return next();
  } catch (error) {
    console.error('Tenant context resolution error:', error);
    return res.status(500).json({ error: 'Gagal memvalidasi konteks workspace.' });
  }
};

export function requireActiveTenantWrite(req: AuthRequest, res: Response, next: NextFunction) {
  if (req.tenantStatus === 'SUSPENDED' && !req.authUser?.isPlatformSuperAdmin) {
    return res.status(403).json({
      error:
        'Layanan workspace sedang ditangguhkan. Data tetap aman tersimpan; hubungi administrator atau selesaikan tagihan Enterprise untuk reaktivasi.',
    });
  }
  return next();
}

export function requireRole(allowed: Array<TenantRole | 'PLATFORM_SUPER_ADMIN'>) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.authUser || !req.tenantRole) {
      return res.status(403).json({ error: 'Hak akses tidak mencukupi.' });
    }
    if (req.authUser.isPlatformSuperAdmin || req.tenantRole === 'PLATFORM_SUPER_ADMIN') {
      return next();
    }
    if (allowed.includes(req.tenantRole)) {
      return next();
    }
    return res.status(403).json({
      error: `Akses ditolak: Role ${req.tenantRole} tidak memiliki izin untuk tindakan ini.`,
    });
  };
}

export function requirePlatformSuperAdmin(req: AuthRequest, res: Response, next: NextFunction) {
  if (!req.authUser?.isPlatformSuperAdmin) {
    return res.status(403).json({
      error: 'Akses ditolak: Khusus Platform Super Admin.',
    });
  }
  return next();
}

export async function requireDisplayToken(req: AuthRequest, res: Response, next: NextFunction) {
  const tokenHeader = req.headers['x-display-token'];
  const rawToken =
    typeof tokenHeader === 'string'
      ? tokenHeader.trim()
      : typeof req.query.token === 'string'
        ? req.query.token.trim()
        : '';

  if (!rawToken) {
    return res.status(401).json({
      error: 'Token perangkat display tidak ditemukan. Lakukan pairing perangkat melalui admin.',
    });
  }

  try {
    const tokenHash = hashDeviceToken(rawToken);
    const devices = await db
      .select()
      .from(roomDisplayDevices)
      .where(and(eq(roomDisplayDevices.tokenHash, tokenHash), eq(roomDisplayDevices.status, 'ACTIVE')))
      .limit(1);

    if (devices.length === 0) {
      return res.status(401).json({
        error: 'Token perangkat display tidak valid atau telah dicabut oleh administrator.',
      });
    }

    const device = devices[0];
    // Touch lastSeenAt asynchronously without blocking
    db.update(roomDisplayDevices)
      .set({ lastSeenAt: new Date() })
      .where(eq(roomDisplayDevices.id, device.id))
      .catch(() => {});

    req.displayDevice = {
      deviceId: device.id,
      tenantId: device.tenantId,
      roomId: device.roomId,
      deviceName: device.deviceName,
    };
    return next();
  } catch (error) {
    console.error('Display token verification error:', error);
    return res.status(500).json({ error: 'Gagal memverifikasi perangkat display.' });
  }
}
