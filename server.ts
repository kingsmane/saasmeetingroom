import http from 'http';
import path from 'path';
import crypto from 'crypto';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import { and, asc, desc, eq, gt, gte, inArray, lt, lte, ne } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import {
  auditLogs,
  bookingApprovals,
  bookingCheckins,
  bookings,
  facilities,
  invoices,
  notifications,
  paymentWebhookEvents,
  roomCategories,
  roomDisplayDevices,
  roomFacilities,
  roomMaintenance,
  rooms,
  tenantInvitations,
  tenants,
  tenantSettings,
  tenantUsers,
  users,
} from './src/db/schema.ts';
import {
  type AuthRequest,
  createUserSession,
  hashPassword,
  rateLimit,
  requireActiveTenantWrite,
  requireAuth,
  requireDisplayToken,
  requirePlatformSuperAdmin,
  requireRole,
  requireTenantContext,
  revokeAllUserSessions,
  revokeSessionToken,
  verifyPassword,
} from './src/middleware/auth.ts';
import { attachRealtimeServer, broadcastTenantEvent, notifyDisplayRevoked } from './src/server/realtime.ts';
import {
  buildDisplayPayload,
  createBookingTransactional,
  createNotification,
  generateDisplayToken,
  getTenantRoomsWithLiveState,
  listBookingsDetailed,
  provisionTenantWorkspace,
  ROOM_PHOTOS,
  validateAndPerformCheckin,
  writeAuditLog,
} from './src/server/service.ts';
import type { BookingStatus } from './src/shared/types.ts';

const PORT = Number(process.env.PORT) || 3006;

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  const server = http.createServer(app);
  attachRealtimeServer(server);

  // Healthcheck
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', time: new Date().toISOString() });
  });

  // =========================================================================
  // 1. AUTH & SESSION BOOTSTRAP (Native Email/Password + DB Sessions, PRD 7.3)
  // =========================================================================
  const registerSchema = z.object({
    fullName: z.string().trim().min(2, 'Nama lengkap minimal 2 karakter.').max(120),
    email: z.string().trim().email('Format email tidak valid.').max(150),
    password: z.string().min(6, 'Password minimal 6 karakter.').max(128),
  });

  app.post('/api/auth/register', rateLimit(15, 60_000), async (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data registrasi tidak valid.' });
    }
    try {
      const normalizedEmail = parsed.data.email.toLowerCase();
      const existing = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);
      if (existing.length > 0 && existing[0].passwordHash) {
        return res.status(409).json({ error: 'Email sudah terdaftar. Silakan masuk dengan password Anda.' });
      }

      const passwordHash = hashPassword(parsed.data.password);
      const ownerEmail = (process.env.PLATFORM_OWNER_EMAIL || '').trim().toLowerCase();
      const shouldBeSuperAdmin = Boolean(ownerEmail) && normalizedEmail === ownerEmail;

      let dbUser;
      if (existing.length > 0) {
        const [updated] = await db
          .update(users)
          .set({
            fullName: parsed.data.fullName,
            passwordHash,
            isPlatformSuperAdmin: existing[0].isPlatformSuperAdmin || shouldBeSuperAdmin,
            updatedAt: new Date(),
          })
          .where(eq(users.id, existing[0].id))
          .returning();
        dbUser = updated;
      } else {
        const anyUser = await db.select({ id: users.id }).from(users).limit(1);
        const isFirstUser = anyUser.length === 0;
        const [created] = await db
          .insert(users)
          .values({
            uid: `usr_${crypto.randomBytes(12).toString('hex')}`,
            email: normalizedEmail,
            passwordHash,
            fullName: parsed.data.fullName,
            avatarUrl: '',
            isPlatformSuperAdmin: shouldBeSuperAdmin || isFirstUser,
          })
          .returning();
        dbUser = created;
      }

      const session = await createUserSession(dbUser.id, {
        userAgent: req.headers['user-agent'] || '',
        ipAddress: req.ip || '',
      });

      await writeAuditLog({
        tenantId: null,
        actorUserId: dbUser.id,
        actorEmail: dbUser.email,
        action: 'AUTH_REGISTER',
        entityType: 'user',
        entityId: dbUser.id,
        metadata: { ip: req.ip || '' },
      });

      return res.status(201).json({
        token: session.token,
        expiresAt: session.expiresAt.toISOString(),
        user: {
          id: dbUser.id,
          uid: dbUser.uid,
          email: dbUser.email,
          fullName: dbUser.fullName,
          avatarUrl: dbUser.avatarUrl,
          isPlatformSuperAdmin: dbUser.isPlatformSuperAdmin,
        },
      });
    } catch (error) {
      console.error('POST /api/auth/register failed:', error);
      return res.status(500).json({ error: 'Gagal mendaftarkan akun baru.' });
    }
  });

  const loginSchema = z.object({
    email: z.string().trim().email('Format email tidak valid.'),
    password: z.string().min(1, 'Password wajib diisi.'),
  });

  app.post('/api/auth/login', rateLimit(20, 60_000), async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Email atau password tidak valid.' });
    }
    try {
      const normalizedEmail = parsed.data.email.toLowerCase();
      const [dbUser] = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);
      if (!dbUser || !verifyPassword(parsed.data.password, dbUser.passwordHash)) {
        return res.status(401).json({ error: 'Email atau password tidak sesuai.' });
      }

      const session = await createUserSession(dbUser.id, {
        userAgent: req.headers['user-agent'] || '',
        ipAddress: req.ip || '',
      });

      await writeAuditLog({
        tenantId: null,
        actorUserId: dbUser.id,
        actorEmail: dbUser.email,
        action: 'AUTH_LOGIN',
        entityType: 'user',
        entityId: dbUser.id,
        metadata: { ip: req.ip || '' },
      });

      return res.json({
        token: session.token,
        expiresAt: session.expiresAt.toISOString(),
        user: {
          id: dbUser.id,
          uid: dbUser.uid,
          email: dbUser.email,
          fullName: dbUser.fullName,
          avatarUrl: dbUser.avatarUrl,
          isPlatformSuperAdmin: dbUser.isPlatformSuperAdmin,
        },
      });
    } catch (error) {
      console.error('POST /api/auth/login failed:', error);
      return res.status(500).json({ error: 'Gagal memproses login.' });
    }
  });

  app.post('/api/auth/logout', requireAuth, async (req: AuthRequest, res) => {
    try {
      const token = (req.headers.authorization || '').slice(7).trim();
      await revokeSessionToken(token);
      return res.json({ ok: true });
    } catch {
      return res.status(500).json({ error: 'Gagal logout.' });
    }
  });

  app.post('/api/auth/logout-all', requireAuth, async (req: AuthRequest, res) => {
    try {
      await revokeAllUserSessions(req.authUser!.id);
      return res.json({ ok: true });
    } catch {
      return res.status(500).json({ error: 'Gagal mencabut semua sesi.' });
    }
  });

  app.post('/api/auth/change-password', requireAuth, async (req: AuthRequest, res) => {
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    if (newPassword.length < 6) {
      return res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
    }
    try {
      const [dbUser] = await db.select().from(users).where(eq(users.id, req.authUser!.id)).limit(1);
      if (!dbUser || !verifyPassword(currentPassword, dbUser.passwordHash)) {
        return res.status(400).json({ error: 'Password saat ini tidak sesuai.' });
      }
      await db
        .update(users)
        .set({ passwordHash: hashPassword(newPassword), updatedAt: new Date() })
        .where(eq(users.id, dbUser.id));

      await writeAuditLog({
        tenantId: null,
        actorUserId: dbUser.id,
        actorEmail: dbUser.email,
        action: 'AUTH_PASSWORD_CHANGED',
        entityType: 'user',
        entityId: dbUser.id,
      });

      return res.json({ ok: true });
    } catch {
      return res.status(500).json({ error: 'Gagal mengubah password.' });
    }
  });

  app.get('/api/me', rateLimit(60, 60_000), requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;

      // Auto-accept any pending invitations for this email
      const pendingInvites = await db
        .select()
        .from(tenantInvitations)
        .where(and(eq(tenantInvitations.email, user.email), eq(tenantInvitations.status, 'PENDING')));

      for (const inv of pendingInvites) {
        await db
          .insert(tenantUsers)
          .values({
            tenantId: inv.tenantId,
            userId: user.id,
            role: inv.role,
            department: inv.department,
            status: 'ACTIVE',
          })
          .onConflictDoNothing();
        await db
          .update(tenantInvitations)
          .set({ status: 'ACCEPTED' })
          .where(eq(tenantInvitations.id, inv.id));
      }

      let memberships = await db
        .select({
          tenantId: tenantUsers.tenantId,
          tenantName: tenants.name,
          tenantSlug: tenants.slug,
          tenantStatus: tenants.status,
          serviceTier: tenants.serviceTier,
          role: tenantUsers.role,
          department: tenantUsers.department,
          memberStatus: tenantUsers.status,
        })
        .from(tenantUsers)
        .innerJoin(tenants, eq(tenantUsers.tenantId, tenants.id))
        .where(and(eq(tenantUsers.userId, user.id), eq(tenantUsers.status, 'ACTIVE')))
        .orderBy(asc(tenants.id));

      // If this user has no workspace yet, auto-provision a rich default Enterprise workspace
      if (memberships.length === 0) {
        const slugBase = `pt-nusantara-${user.id}`;
        await provisionTenantWorkspace({
          ownerUserId: user.id,
          ownerEmail: user.email,
          ownerName: user.fullName,
          companyName: 'PT Nusantara Teknologi',
          slug: slugBase,
          seedSampleData: true,
        });

        memberships = await db
          .select({
            tenantId: tenantUsers.tenantId,
            tenantName: tenants.name,
            tenantSlug: tenants.slug,
            tenantStatus: tenants.status,
            serviceTier: tenants.serviceTier,
            role: tenantUsers.role,
            department: tenantUsers.department,
            memberStatus: tenantUsers.status,
          })
          .from(tenantUsers)
          .innerJoin(tenants, eq(tenantUsers.tenantId, tenants.id))
          .where(and(eq(tenantUsers.userId, user.id), eq(tenantUsers.status, 'ACTIVE')))
          .orderBy(asc(tenants.id));
      }

      return res.json({
        user,
        memberships,
      });
    } catch (error) {
      console.error('GET /api/me failed:', error);
      return res.status(500).json({ error: 'Gagal memuat sesi pengguna.' });
    }
  });

  // 7.2 Tenant Onboarding — Create new isolated company workspace
  const createTenantSchema = z.object({
    companyName: z.string().trim().min(2).max(120),
    slug: z
      .string()
      .trim()
      .min(3)
      .max(60)
      .regex(/^[a-z0-9-]+$/, 'Slug hanya boleh berisi huruf kecil, angka, dan tanda hubung.'),
    address: z.string().trim().max(250).optional(),
    timezone: z.string().trim().min(3).max(60).optional(),
    operatingStart: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    operatingEnd: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    seedSampleData: z.boolean().optional(),
  });

  app.post('/api/tenants', rateLimit(15, 60_000), requireAuth, async (req: AuthRequest, res) => {
    const parsed = createTenantSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data registrasi tidak valid.' });
    }
    try {
      const user = req.authUser!;
      const tenant = await provisionTenantWorkspace({
        ownerUserId: user.id,
        ownerEmail: user.email,
        ownerName: user.fullName,
        companyName: parsed.data.companyName,
        slug: parsed.data.slug,
        address: parsed.data.address,
        timezone: parsed.data.timezone,
        operatingStart: parsed.data.operatingStart,
        operatingEnd: parsed.data.operatingEnd,
        seedSampleData: parsed.data.seedSampleData ?? true,
      });
      return res.status(201).json({ tenant });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Gagal membuat workspace.';
      return res.status(400).json({ error: msg });
    }
  });

  // =========================================================================
  // 2. DASHBOARD OVERVIEW & TENANT SETTINGS (7.4, 7.14)
  // =========================================================================
  app.get('/api/dashboard', requireAuth, requireTenantContext, async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const [roomList, bookingList, maintList, [settings], [tenant]] = await Promise.all([
        getTenantRoomsWithLiveState(tenantId),
        listBookingsDetailed(tenantId),
        db
          .select()
          .from(roomMaintenance)
          .where(
            and(
              eq(roomMaintenance.tenantId, tenantId),
              inArray(roomMaintenance.status, ['SCHEDULED', 'IN_PROGRESS'])
            )
          ),
        db.select().from(tenantSettings).where(eq(tenantSettings.tenantId, tenantId)).limit(1),
        db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1),
      ]);

      const now = new Date();
      const startOfDay = new Date(now);
      startOfDay.setHours(0, 0, 0, 0);
      const endOfDay = new Date(now);
      endOfDay.setHours(23, 59, 59, 999);

      const todayBookings = bookingList.filter((b) => {
        const s = new Date(b.startTime);
        return s >= startOfDay && s <= endOfDay && b.status !== 'CANCELLED' && b.status !== 'REJECTED';
      });
      const upcomingBookings = bookingList.filter(
        (b) => new Date(b.startTime) > now && b.status === 'CONFIRMED'
      );
      const pendingApprovals = bookingList.filter((b) => b.status === 'PENDING_APPROVAL');
      const occupiedRooms = roomList.filter((r) => r.liveState === 'OCCUPIED').length;
      const maintenanceRooms = roomList.filter((r) => r.liveState === 'MAINTENANCE').length;
      const activeRooms = roomList.filter((r) => r.status === 'ACTIVE').length;

      const totalCompletedOrConfirmed = bookingList.filter(
        (b) => b.status === 'CONFIRMED' || b.status === 'COMPLETED'
      ).length;
      const utilizationPct =
        activeRooms > 0 ? Math.min(100, Math.round((todayBookings.length / (activeRooms * 3)) * 100)) : 0;

      return res.json({
        tenant,
        settings,
        kpis: {
          activeRooms,
          totalRooms: roomList.length,
          todayBookingsCount: todayBookings.length,
          upcomingBookingsCount: upcomingBookings.length,
          pendingApprovalsCount: pendingApprovals.length,
          occupiedRoomsCount: occupiedRooms,
          maintenanceRoomsCount: maintenanceRooms,
          utilizationPct,
          totalCompletedOrConfirmed,
          scheduledMaintenanceCount: maintList.length,
        },
        rooms: roomList,
        recentBookings: bookingList.slice(0, 12),
      });
    } catch (error) {
      console.error('GET /api/dashboard failed:', error);
      return res.status(500).json({ error: 'Gagal memuat ringkasan dashboard.' });
    }
  });

  app.get('/api/settings', requireAuth, requireTenantContext, async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const [[tenant], [settings]] = await Promise.all([
        db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1),
        db.select().from(tenantSettings).where(eq(tenantSettings.tenantId, tenantId)).limit(1),
      ]);
      return res.json({ tenant, settings });
    } catch {
      return res.status(500).json({ error: 'Gagal memuat konfigurasi perusahaan.' });
    }
  });

  const updateSettingsSchema = z.object({
    companyName: z.string().trim().min(2).max(120).optional(),
    address: z.string().trim().max(250).optional(),
    billingContactName: z.string().trim().max(120).optional(),
    billingContactEmail: z.string().email().optional(),
    timezone: z.string().trim().min(3).max(60).optional(),
    operatingStart: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    operatingEnd: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    workingDays: z.string().trim().max(40).optional(),
    maxBookingDurationMin: z.number().int().min(30).max(720).optional(),
    maxAdvanceDays: z.number().int().min(1).max(365).optional(),
    checkinWindowBeforeMin: z.number().int().min(5).max(60).optional(),
    checkinWindowAfterMin: z.number().int().min(5).max(60).optional(),
    autoNoshowEnabled: z.boolean().optional(),
    requireApprovalDefault: z.boolean().optional(),
    holdSlotWhilePending: z.boolean().optional(),
    defaultDisplayPrivacy: z.enum(['FULL', 'MASK_TITLE', 'MASK_ALL']).optional(),
    qrCheckinEnabled: z.boolean().optional(),
    holidaysJson: z.string().max(10_000).optional(),
  });

  app.put(
    '/api/settings',
    requireAuth,
    requireTenantContext,
    requireActiveTenantWrite,
    requireRole(['TENANT_ADMIN']),
    async (req: AuthRequest, res) => {
      const parsed = updateSettingsSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Konfigurasi tidak valid.' });
      }
      try {
        const tenantId = req.tenantId!;
        const d = parsed.data;

        if (d.companyName || d.address !== undefined || d.billingContactName !== undefined || d.billingContactEmail) {
          await db
            .update(tenants)
            .set({
              ...(d.companyName ? { name: d.companyName } : {}),
              ...(d.address !== undefined ? { address: d.address } : {}),
              ...(d.billingContactName !== undefined ? { billingContactName: d.billingContactName } : {}),
              ...(d.billingContactEmail ? { billingContactEmail: d.billingContactEmail } : {}),
              updatedAt: new Date(),
            })
            .where(eq(tenants.id, tenantId));
        }

        const [updatedSettings] = await db
          .update(tenantSettings)
          .set({
            ...(d.timezone ? { timezone: d.timezone } : {}),
            ...(d.operatingStart ? { operatingStart: d.operatingStart } : {}),
            ...(d.operatingEnd ? { operatingEnd: d.operatingEnd } : {}),
            ...(d.workingDays ? { workingDays: d.workingDays } : {}),
            ...(d.maxBookingDurationMin !== undefined ? { maxBookingDurationMin: d.maxBookingDurationMin } : {}),
            ...(d.maxAdvanceDays !== undefined ? { maxAdvanceDays: d.maxAdvanceDays } : {}),
            ...(d.checkinWindowBeforeMin !== undefined ? { checkinWindowBeforeMin: d.checkinWindowBeforeMin } : {}),
            ...(d.checkinWindowAfterMin !== undefined ? { checkinWindowAfterMin: d.checkinWindowAfterMin } : {}),
            ...(d.autoNoshowEnabled !== undefined ? { autoNoshowEnabled: d.autoNoshowEnabled } : {}),
            ...(d.requireApprovalDefault !== undefined ? { requireApprovalDefault: d.requireApprovalDefault } : {}),
            ...(d.holdSlotWhilePending !== undefined ? { holdSlotWhilePending: d.holdSlotWhilePending } : {}),
            ...(d.defaultDisplayPrivacy ? { defaultDisplayPrivacy: d.defaultDisplayPrivacy } : {}),
            ...(d.qrCheckinEnabled !== undefined ? { qrCheckinEnabled: d.qrCheckinEnabled } : {}),
            ...(d.holidaysJson !== undefined ? { holidaysJson: d.holidaysJson } : {}),
            updatedAt: new Date(),
          })
          .where(eq(tenantSettings.tenantId, tenantId))
          .returning();

        await writeAuditLog({
          tenantId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'TENANT_SETTINGS_UPDATED',
          entityType: 'tenant_settings',
          entityId: tenantId,
          metadata: d,
        });

        broadcastTenantEvent(tenantId, { type: 'room:changed' });
        return res.json({ settings: updatedSettings });
      } catch (error) {
        console.error('PUT /api/settings failed:', error);
        return res.status(500).json({ error: 'Gagal menyimpan konfigurasi perusahaan.' });
      }
    }
  );

  // =========================================================================
  // 3. ROOMS, CATEGORIES & FACILITIES (7.6, 7.7)
  // =========================================================================
  app.get('/api/rooms', requireAuth, requireTenantContext, async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const [roomList, categories, facilityList] = await Promise.all([
        getTenantRoomsWithLiveState(tenantId),
        db.select().from(roomCategories).where(eq(roomCategories.tenantId, tenantId)).orderBy(asc(roomCategories.name)),
        db.select().from(facilities).where(eq(facilities.tenantId, tenantId)).orderBy(asc(facilities.name)),
      ]);
      return res.json({ rooms: roomList, categories, facilities: facilityList });
    } catch {
      return res.status(500).json({ error: 'Gagal memuat data ruang rapat.' });
    }
  });

  const roomPayloadSchema = z.object({
    code: z.string().trim().min(2).max(24),
    name: z.string().trim().min(2).max(120),
    categoryId: z.number().int().nullable().optional(),
    building: z.string().trim().min(1).max(80),
    floor: z.string().trim().min(1).max(40),
    capacity: z.number().int().min(1).max(500),
    description: z.string().trim().max(500).optional(),
    photoUrl: z.string().trim().max(300).optional(),
    status: z.enum(['ACTIVE', 'INACTIVE', 'MAINTENANCE']).default('ACTIVE'),
    requiresApproval: z.boolean().default(false),
    displayPrivacy: z.enum(['INHERIT', 'FULL', 'MASK_TITLE', 'MASK_ALL']).default('INHERIT'),
    operatingStart: z.string().regex(/^\d{2}:\d{2}$/).default('08:00'),
    operatingEnd: z.string().regex(/^\d{2}:\d{2}$/).default('18:00'),
    usageNotes: z.string().trim().max(300).optional(),
    facilityIds: z.array(z.number().int()).default([]),
  });

  app.post(
    '/api/rooms',
    requireAuth,
    requireTenantContext,
    requireActiveTenantWrite,
    requireRole(['TENANT_ADMIN', 'FACILITY_ADMIN']),
    async (req: AuthRequest, res) => {
      const parsed = roomPayloadSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data ruangan tidak valid.' });
      }
      try {
        const tenantId = req.tenantId!;
        const d = parsed.data;
        const safePhoto =
          d.photoUrl && (d.photoUrl.startsWith('/src/assets/') || d.photoUrl.startsWith('https://'))
            ? d.photoUrl
            : ROOM_PHOTOS.collab;

        const [room] = await db
          .insert(rooms)
          .values({
            tenantId,
            categoryId: d.categoryId ?? null,
            code: d.code.toUpperCase(),
            name: d.name,
            building: d.building,
            floor: d.floor,
            capacity: d.capacity,
            description: d.description || '',
            photoUrl: safePhoto,
            status: d.status,
            requiresApproval: d.requiresApproval,
            displayPrivacy: d.displayPrivacy,
            operatingStart: d.operatingStart,
            operatingEnd: d.operatingEnd,
            usageNotes: d.usageNotes || '',
          })
          .returning();

        if (d.facilityIds.length > 0) {
          const validFacs = await db
            .select({ id: facilities.id })
            .from(facilities)
            .where(and(eq(facilities.tenantId, tenantId), inArray(facilities.id, d.facilityIds)));
          for (const f of validFacs) {
            await db
              .insert(roomFacilities)
              .values({ tenantId, roomId: room.id, facilityId: f.id })
              .onConflictDoNothing();
          }
        }

        await writeAuditLog({
          tenantId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'ROOM_CREATED',
          entityType: 'room',
          entityId: room.id,
          metadata: { code: room.code, name: room.name },
        });

        broadcastTenantEvent(tenantId, { type: 'room:changed', roomId: room.id });
        return res.status(201).json({ room });
      } catch (error) {
        console.error('POST /api/rooms failed:', error);
        return res.status(400).json({ error: 'Gagal menambahkan ruangan. Pastikan kode ruangan unik.' });
      }
    }
  );

  app.put(
    '/api/rooms/:id',
    requireAuth,
    requireTenantContext,
    requireActiveTenantWrite,
    requireRole(['TENANT_ADMIN', 'FACILITY_ADMIN']),
    async (req: AuthRequest, res) => {
      const roomId = Number(req.params.id);
      if (!Number.isInteger(roomId)) return res.status(400).json({ error: 'ID ruangan tidak valid.' });
      const parsed = roomPayloadSchema.partial().safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data ruangan tidak valid.' });
      }
      try {
        const tenantId = req.tenantId!;
        const d = parsed.data;
        const [updated] = await db
          .update(rooms)
          .set({
            ...(d.code ? { code: d.code.toUpperCase() } : {}),
            ...(d.name ? { name: d.name } : {}),
            ...(d.categoryId !== undefined ? { categoryId: d.categoryId } : {}),
            ...(d.building ? { building: d.building } : {}),
            ...(d.floor ? { floor: d.floor } : {}),
            ...(d.capacity !== undefined ? { capacity: d.capacity } : {}),
            ...(d.description !== undefined ? { description: d.description } : {}),
            ...(d.status ? { status: d.status } : {}),
            ...(d.requiresApproval !== undefined ? { requiresApproval: d.requiresApproval } : {}),
            ...(d.displayPrivacy ? { displayPrivacy: d.displayPrivacy } : {}),
            ...(d.operatingStart ? { operatingStart: d.operatingStart } : {}),
            ...(d.operatingEnd ? { operatingEnd: d.operatingEnd } : {}),
            ...(d.usageNotes !== undefined ? { usageNotes: d.usageNotes } : {}),
            updatedAt: new Date(),
          })
          .where(and(eq(rooms.id, roomId), eq(rooms.tenantId, tenantId)))
          .returning();

        if (!updated) return res.status(404).json({ error: 'Ruangan tidak ditemukan.' });

        if (d.facilityIds) {
          await db
            .delete(roomFacilities)
            .where(and(eq(roomFacilities.roomId, roomId), eq(roomFacilities.tenantId, tenantId)));
          if (d.facilityIds.length > 0) {
            const validFacs = await db
              .select({ id: facilities.id })
              .from(facilities)
              .where(and(eq(facilities.tenantId, tenantId), inArray(facilities.id, d.facilityIds)));
            for (const f of validFacs) {
              await db
                .insert(roomFacilities)
                .values({ tenantId, roomId, facilityId: f.id })
                .onConflictDoNothing();
            }
          }
        }

        await writeAuditLog({
          tenantId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'ROOM_UPDATED',
          entityType: 'room',
          entityId: roomId,
          metadata: { code: updated.code, status: updated.status, displayPrivacy: updated.displayPrivacy },
        });

        broadcastTenantEvent(tenantId, { type: 'room:changed', roomId });
        return res.json({ room: updated });
      } catch {
        return res.status(500).json({ error: 'Gagal memperbarui ruangan.' });
      }
    }
  );

  // Master Facilities CRUD (7.7)
  const facilitySchema = z.object({
    name: z.string().trim().min(2).max(80),
    iconKey: z.string().trim().max(30).default('monitor'),
    conditionStatus: z.enum(['GOOD', 'NEEDS_CHECK', 'OUT_OF_ORDER']).default('GOOD'),
  });

  app.post(
    '/api/facilities',
    requireAuth,
    requireTenantContext,
    requireActiveTenantWrite,
    requireRole(['TENANT_ADMIN', 'FACILITY_ADMIN']),
    async (req: AuthRequest, res) => {
      const parsed = facilitySchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Data fasilitas tidak valid.' });
      try {
        const tenantId = req.tenantId!;
        const [fac] = await db
          .insert(facilities)
          .values({
            tenantId,
            name: parsed.data.name,
            iconKey: parsed.data.iconKey,
            conditionStatus: parsed.data.conditionStatus,
          })
          .returning();
        await writeAuditLog({
          tenantId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'FACILITY_CREATED',
          entityType: 'facility',
          entityId: fac.id,
          metadata: { name: fac.name },
        });
        return res.status(201).json({ facility: fac });
      } catch {
        return res.status(500).json({ error: 'Gagal menambahkan fasilitas.' });
      }
    }
  );

  app.patch(
    '/api/facilities/:id',
    requireAuth,
    requireTenantContext,
    requireActiveTenantWrite,
    requireRole(['TENANT_ADMIN', 'FACILITY_ADMIN']),
    async (req: AuthRequest, res) => {
      const facId = Number(req.params.id);
      const parsed = facilitySchema.partial().safeParse(req.body);
      if (!Number.isInteger(facId) || !parsed.success) {
        return res.status(400).json({ error: 'Data fasilitas tidak valid.' });
      }
      try {
        const tenantId = req.tenantId!;
        const [updated] = await db
          .update(facilities)
          .set(parsed.data)
          .where(and(eq(facilities.id, facId), eq(facilities.tenantId, tenantId)))
          .returning();
        if (!updated) return res.status(404).json({ error: 'Fasilitas tidak ditemukan.' });
        return res.json({ facility: updated });
      } catch {
        return res.status(500).json({ error: 'Gagal memperbarui fasilitas.' });
      }
    }
  );

  // Room Categories CRUD (PRD 4.1 & 7.6)
  const roomCategorySchema = z.object({
    name: z.string().trim().min(2).max(80),
    description: z.string().trim().max(300).default(''),
    requiresApprovalDefault: z.boolean().default(false),
  });

  app.post(
    '/api/room-categories',
    requireAuth,
    requireTenantContext,
    requireActiveTenantWrite,
    requireRole(['TENANT_ADMIN', 'FACILITY_ADMIN']),
    async (req: AuthRequest, res) => {
      const parsed = roomCategorySchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Data kategori ruangan tidak valid.' });
      try {
        const tenantId = req.tenantId!;
        const [cat] = await db
          .insert(roomCategories)
          .values({
            tenantId,
            name: parsed.data.name,
            description: parsed.data.description,
            requiresApprovalDefault: parsed.data.requiresApprovalDefault,
          })
          .returning();
        await writeAuditLog({
          tenantId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'ROOM_CATEGORY_CREATED',
          entityType: 'room_category',
          entityId: cat.id,
          metadata: { name: cat.name },
        });
        return res.status(201).json({ category: cat });
      } catch {
        return res.status(500).json({ error: 'Gagal menambahkan kategori ruangan.' });
      }
    }
  );

  app.put(
    '/api/room-categories/:id',
    requireAuth,
    requireTenantContext,
    requireActiveTenantWrite,
    requireRole(['TENANT_ADMIN', 'FACILITY_ADMIN']),
    async (req: AuthRequest, res) => {
      const catId = Number(req.params.id);
      const parsed = roomCategorySchema.partial().safeParse(req.body);
      if (!Number.isInteger(catId) || !parsed.success) {
        return res.status(400).json({ error: 'Data kategori ruangan tidak valid.' });
      }
      try {
        const tenantId = req.tenantId!;
        const [updated] = await db
          .update(roomCategories)
          .set(parsed.data)
          .where(and(eq(roomCategories.id, catId), eq(roomCategories.tenantId, tenantId)))
          .returning();
        if (!updated) return res.status(404).json({ error: 'Kategori ruangan tidak ditemukan.' });
        await writeAuditLog({
          tenantId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'ROOM_CATEGORY_UPDATED',
          entityType: 'room_category',
          entityId: updated.id,
          metadata: { name: updated.name },
        });
        return res.json({ category: updated });
      } catch {
        return res.status(500).json({ error: 'Gagal memperbarui kategori ruangan.' });
      }
    }
  );

  app.delete(
    '/api/room-categories/:id',
    requireAuth,
    requireTenantContext,
    requireActiveTenantWrite,
    requireRole(['TENANT_ADMIN', 'FACILITY_ADMIN']),
    async (req: AuthRequest, res) => {
      const catId = Number(req.params.id);
      if (!Number.isInteger(catId)) {
        return res.status(400).json({ error: 'ID kategori tidak valid.' });
      }
      try {
        const tenantId = req.tenantId!;
        const [deleted] = await db
          .delete(roomCategories)
          .where(and(eq(roomCategories.id, catId), eq(roomCategories.tenantId, tenantId)))
          .returning();
        if (!deleted) return res.status(404).json({ error: 'Kategori ruangan tidak ditemukan.' });
        await writeAuditLog({
          tenantId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'ROOM_CATEGORY_DELETED',
          entityType: 'room_category',
          entityId: deleted.id,
          metadata: { name: deleted.name },
        });
        return res.json({ ok: true });
      } catch {
        return res.status(500).json({ error: 'Gagal menghapus kategori ruangan.' });
      }
    }
  );

  // =========================================================================
  // 4. AVAILABILITY & BOOKINGS (7.8, 7.9, 7.10, 7.11)
  // =========================================================================
  app.get('/api/availability', requireAuth, requireTenantContext, async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const startIso = typeof req.query.startTime === 'string' ? req.query.startTime : '';
      const endIso = typeof req.query.endTime === 'string' ? req.query.endTime : '';
      const minCapacity = Number(req.query.minCapacity || 0);
      const floor = typeof req.query.floor === 'string' ? req.query.floor : '';

      const startTime = startIso ? new Date(startIso) : new Date();
      const endTime = endIso ? new Date(endIso) : new Date(startTime.getTime() + 60 * 60_000);
      if (isNaN(startTime.getTime()) || isNaN(endTime.getTime()) || startTime >= endTime) {
        return res.status(400).json({ error: 'Rentang waktu pencarian tidak valid.' });
      }

      const [roomList, [settings], busyBookings, busyMaint] = await Promise.all([
        getTenantRoomsWithLiveState(tenantId),
        db.select().from(tenantSettings).where(eq(tenantSettings.tenantId, tenantId)).limit(1),
        db
          .select({ roomId: bookings.roomId, bookingCode: bookings.bookingCode })
          .from(bookings)
          .where(
            and(
              eq(bookings.tenantId, tenantId),
              inArray(bookings.status, ['CONFIRMED', 'PENDING_APPROVAL']),
              lt(bookings.startTime, endTime),
              gt(bookings.endTime, startTime)
            )
          ),
        db
          .select({ roomId: roomMaintenance.roomId, reason: roomMaintenance.reason })
          .from(roomMaintenance)
          .where(
            and(
              eq(roomMaintenance.tenantId, tenantId),
              inArray(roomMaintenance.status, ['SCHEDULED', 'IN_PROGRESS']),
              lt(roomMaintenance.startTime, endTime),
              gt(roomMaintenance.endTime, startTime)
            )
          ),
      ]);

      const busyBookingMap = new Map(busyBookings.map((b) => [b.roomId, b.bookingCode]));
      const busyMaintMap = new Map(busyMaint.map((m) => [m.roomId, m.reason]));

      const results = roomList
        .filter((r) => (minCapacity > 0 ? r.capacity >= minCapacity : true))
        .filter((r) => (floor ? r.floor.toLowerCase().includes(floor.toLowerCase()) : true))
        .map((r) => {
          let available = r.status === 'ACTIVE';
          let unavailableReason = '';
          if (r.status !== 'ACTIVE') {
            available = false;
            unavailableReason =
              r.status === 'MAINTENANCE' ? 'Ruangan dalam status Maintenance' : 'Ruangan nonaktif';
          } else if (busyMaintMap.has(r.id)) {
            available = false;
            unavailableReason = `Pemeliharaan terjadwal: ${busyMaintMap.get(r.id)}`;
          } else if (busyBookingMap.has(r.id)) {
            available = false;
            unavailableReason = `Terpesan (${busyBookingMap.get(r.id)})`;
          }
          return { ...r, availableForWindow: available, unavailableReason };
        });

      return res.json({
        timezone: settings?.timezone || 'Asia/Jakarta',
        rooms: results,
      });
    } catch {
      return res.status(500).json({ error: 'Gagal memeriksa ketersediaan ruangan.' });
    }
  });

  app.get('/api/bookings', requireAuth, requireTenantContext, async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const roomId = req.query.roomId ? Number(req.query.roomId) : undefined;
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;
      const list = await listBookingsDetailed(tenantId, {
        roomId: roomId && Number.isInteger(roomId) ? roomId : undefined,
        status,
      });
      return res.json({ bookings: list });
    } catch {
      return res.status(500).json({ error: 'Gagal memuat daftar booking.' });
    }
  });

  const createBookingSchema = z.object({
    roomId: z.number().int().positive(),
    title: z.string().trim().min(3, 'Judul rapat minimal 3 karakter.').max(140),
    description: z.string().trim().max(500).optional(),
    startTime: z.string().datetime(),
    endTime: z.string().datetime(),
    attendeeCount: z.number().int().min(1).max(500),
    attendees: z.array(z.string().trim().max(100)).max(50).optional(),
    department: z.string().trim().max(80).optional(),
  });

  app.post(
    '/api/bookings',
    requireAuth,
    requireTenantContext,
    requireActiveTenantWrite,
    requireRole(['TENANT_ADMIN', 'FACILITY_ADMIN', 'APPROVER', 'EMPLOYEE']),
    async (req: AuthRequest, res) => {
      const parsed = createBookingSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data booking tidak valid.' });
      }
      try {
        const user = req.authUser!;
        const tenantId = req.tenantId!;
        const [member] = await db
          .select({ department: tenantUsers.department })
          .from(tenantUsers)
          .where(and(eq(tenantUsers.tenantId, tenantId), eq(tenantUsers.userId, user.id)))
          .limit(1);

        const booking = await createBookingTransactional({
          tenantId,
          roomId: parsed.data.roomId,
          userId: user.id,
          organizerName: user.fullName,
          organizerEmail: user.email,
          department: parsed.data.department || member?.department || 'General',
          title: parsed.data.title,
          description: parsed.data.description || '',
          startTime: new Date(parsed.data.startTime),
          endTime: new Date(parsed.data.endTime),
          attendeeCount: parsed.data.attendeeCount,
          attendees: parsed.data.attendees || [],
          source: 'WEB',
        });

        return res.status(201).json({ booking });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Gagal membuat booking.';
        return res.status(409).json({ error: msg });
      }
    }
  );

  // Booking detail with approval history & checkin (PRD 7.9)
  app.get(
    '/api/bookings/:id',
    requireAuth,
    requireTenantContext,
    async (req: AuthRequest, res) => {
      const bookingId = Number(req.params.id);
      if (!Number.isInteger(bookingId)) return res.status(400).json({ error: 'ID booking tidak valid.' });
      try {
        const tenantId = req.tenantId!;
        const [booking] = await db
          .select()
          .from(bookings)
          .where(and(eq(bookings.id, bookingId), eq(bookings.tenantId, tenantId)))
          .limit(1);
        if (!booking) return res.status(404).json({ error: 'Booking tidak ditemukan.' });

        const [room, approvals, [checkin]] = await Promise.all([
          db.select().from(rooms).where(eq(rooms.id, booking.roomId)).limit(1),
          db
            .select()
            .from(bookingApprovals)
            .where(and(eq(bookingApprovals.tenantId, tenantId), eq(bookingApprovals.bookingId, bookingId)))
            .orderBy(desc(bookingApprovals.decidedAt)),
          db
            .select()
            .from(bookingCheckins)
            .where(and(eq(bookingCheckins.tenantId, tenantId), eq(bookingCheckins.bookingId, bookingId)))
            .limit(1),
        ]);

        let attendees: string[] = [];
        try {
          const parsed = JSON.parse(booking.attendeesJson || '[]');
          if (Array.isArray(parsed)) attendees = parsed;
        } catch {
          attendees = [];
        }

        return res.json({
          booking: {
            ...booking,
            roomName: room[0]?.name || '',
            roomCode: room[0]?.code || '',
            roomFloor: room[0]?.floor || '',
            attendees,
            approvals,
            checkin: checkin || null,
          },
        });
      } catch {
        return res.status(500).json({ error: 'Gagal memuat detail booking.' });
      }
    }
  );

  // Edit / Reschedule booking (PRD 7.9)
  app.put(
    '/api/bookings/:id',
    requireAuth,
    requireTenantContext,
    requireActiveTenantWrite,
    async (req: AuthRequest, res) => {
      const bookingId = Number(req.params.id);
      const parsed = createBookingSchema.safeParse(req.body);
      if (!Number.isInteger(bookingId) || !parsed.success) {
        return res.status(400).json({ error: 'Data perubahan booking tidak valid.' });
      }
      try {
        const tenantId = req.tenantId!;
        const user = req.authUser!;
        const startTime = new Date(parsed.data.startTime);
        const endTime = new Date(parsed.data.endTime);
        if (isNaN(startTime.getTime()) || isNaN(endTime.getTime()) || startTime >= endTime) {
          return res.status(400).json({ error: 'Waktu mulai harus lebih awal daripada waktu selesai.' });
        }

        const updated = await db.transaction(async (tx) => {
          const [existing] = await tx
            .select()
            .from(bookings)
            .where(and(eq(bookings.id, bookingId), eq(bookings.tenantId, tenantId)))
            .limit(1);
          if (!existing) throw new Error('Booking tidak ditemukan.');

          const canEditAny =
            user.isPlatformSuperAdmin || req.tenantRole === 'TENANT_ADMIN' || req.tenantRole === 'FACILITY_ADMIN';
          if (!canEditAny && existing.userId !== user.id) {
            throw new Error('Anda hanya dapat mengubah booking milik Anda sendiri.');
          }
          if (!['CONFIRMED', 'PENDING_APPROVAL'].includes(existing.status)) {
            throw new Error('Hanya booking aktif atau menunggu approval yang dapat diubah.');
          }

          const [room] = await tx
            .select()
            .from(rooms)
            .where(and(eq(rooms.id, parsed.data.roomId), eq(rooms.tenantId, tenantId)))
            .limit(1);
          if (!room) throw new Error('Ruangan tidak ditemukan.');
          if (room.status !== 'ACTIVE') throw new Error('Ruangan sedang nonaktif atau maintenance.');
          if (parsed.data.attendeeCount > room.capacity) {
            throw new Error(`Jumlah peserta melebihi kapasitas ruangan (${room.capacity} orang).`);
          }

          const [settings] = await tx
            .select()
            .from(tenantSettings)
            .where(eq(tenantSettings.tenantId, tenantId))
            .limit(1);

          const blockingStatuses =
            settings?.holdSlotWhilePending !== false ? ['CONFIRMED', 'PENDING_APPROVAL'] : ['CONFIRMED'];

          const overlapBookings = await tx
            .select({ id: bookings.id, bookingCode: bookings.bookingCode })
            .from(bookings)
            .where(
              and(
                eq(bookings.tenantId, tenantId),
                eq(bookings.roomId, parsed.data.roomId),
                ne(bookings.id, bookingId),
                inArray(bookings.status, blockingStatuses),
                lt(bookings.startTime, endTime),
                gt(bookings.endTime, startTime)
              )
            )
            .limit(1);
          if (overlapBookings.length > 0) {
            throw new Error(`Jadwal baru bentrok dengan booking ${overlapBookings[0].bookingCode}.`);
          }

          const overlapMaint = await tx
            .select({ id: roomMaintenance.id, reason: roomMaintenance.reason })
            .from(roomMaintenance)
            .where(
              and(
                eq(roomMaintenance.tenantId, tenantId),
                eq(roomMaintenance.roomId, parsed.data.roomId),
                inArray(roomMaintenance.status, ['SCHEDULED', 'IN_PROGRESS']),
                lt(roomMaintenance.startTime, endTime),
                gt(roomMaintenance.endTime, startTime)
              )
            )
            .limit(1);
          if (overlapMaint.length > 0) {
            throw new Error(`Jadwal baru bentrok dengan pemeliharaan: ${overlapMaint[0].reason}.`);
          }

          const needsApproval = room.requiresApproval || Boolean(settings?.requireApprovalDefault);
          const nextStatus = needsApproval ? 'PENDING_APPROVAL' : 'CONFIRMED';

          const [saved] = await tx
            .update(bookings)
            .set({
              roomId: parsed.data.roomId,
              title: parsed.data.title,
              description: parsed.data.description || '',
              startTime,
              endTime,
              attendeeCount: parsed.data.attendeeCount,
              attendeesJson: JSON.stringify(parsed.data.attendees || []),
              department: parsed.data.department || existing.department,
              status: nextStatus,
              updatedAt: new Date(),
            })
            .where(eq(bookings.id, bookingId))
            .returning();

          return saved;
        });

        await writeAuditLog({
          tenantId,
          actorUserId: user.id,
          actorEmail: user.email,
          action: 'BOOKING_UPDATED',
          entityType: 'booking',
          entityId: updated.id,
          metadata: { bookingCode: updated.bookingCode, roomId: updated.roomId },
        });
        broadcastTenantEvent(tenantId, { type: 'booking:updated', roomId: updated.roomId, entityId: updated.id });
        return res.json({ booking: updated });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Gagal mengubah booking.';
        return res.status(409).json({ error: msg });
      }
    }
  );

  // Cancel booking
  app.post(
    '/api/bookings/:id/cancel',
    requireAuth,
    requireTenantContext,
    requireActiveTenantWrite,
    async (req: AuthRequest, res) => {
      const bookingId = Number(req.params.id);
      if (!Number.isInteger(bookingId)) return res.status(400).json({ error: 'ID booking tidak valid.' });
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 250) : '';
      try {
        const tenantId = req.tenantId!;
        const user = req.authUser!;
        const [existing] = await db
          .select()
          .from(bookings)
          .where(and(eq(bookings.id, bookingId), eq(bookings.tenantId, tenantId)))
          .limit(1);
        if (!existing) return res.status(404).json({ error: 'Booking tidak ditemukan.' });

        const canCancelAny =
          user.isPlatformSuperAdmin || req.tenantRole === 'TENANT_ADMIN' || req.tenantRole === 'FACILITY_ADMIN';
        if (!canCancelAny && existing.userId !== user.id) {
          return res.status(403).json({ error: 'Anda hanya dapat membatalkan booking milik Anda sendiri.' });
        }

        if (!['PENDING_APPROVAL', 'CONFIRMED'].includes(existing.status)) {
          return res
            .status(400)
            .json({ error: `Booking berstatus ${existing.status} tidak dapat dibatalkan.` });
        }

        const [updated] = await db
          .update(bookings)
          .set({ status: 'CANCELLED', cancellationReason: reason || 'Dibatalkan oleh pemesan', updatedAt: new Date() })
          .where(and(eq(bookings.id, bookingId), eq(bookings.tenantId, tenantId)))
          .returning();

        await writeAuditLog({
          tenantId,
          actorUserId: user.id,
          actorEmail: user.email,
          action: 'BOOKING_CANCELLED',
          entityType: 'booking',
          entityId: bookingId,
          metadata: { bookingCode: existing.bookingCode, reason },
        });

        await createNotification({
          tenantId,
          userId: existing.userId,
          type: 'BOOKING_CANCELLED',
          title: 'Booking Dibatalkan',
          message: `Booking ${existing.bookingCode} (${existing.title}) telah dibatalkan.`,
          relatedEntityType: 'booking',
          relatedEntityId: bookingId,
        });

        broadcastTenantEvent(tenantId, { type: 'booking:changed', roomId: existing.roomId, entityId: bookingId });
        return res.json({ booking: updated });
      } catch {
        return res.status(500).json({ error: 'Gagal membatalkan booking.' });
      }
    }
  );

  // 7.10 Approval Workflow (Approve / Reject with mandatory reason)
  const approvalSchema = z.object({
    decision: z.enum(['APPROVED', 'REJECTED']),
    reason: z.string().trim().max(300).optional(),
  });

  app.post(
    '/api/bookings/:id/approve',
    requireAuth,
    requireTenantContext,
    requireActiveTenantWrite,
    requireRole(['TENANT_ADMIN', 'APPROVER']),
    async (req: AuthRequest, res) => {
      const bookingId = Number(req.params.id);
      if (!Number.isInteger(bookingId)) return res.status(400).json({ error: 'ID booking tidak valid.' });
      const parsed = approvalSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Keputusan persetujuan tidak valid.' });
      if (parsed.data.decision === 'REJECTED' && (!parsed.data.reason || parsed.data.reason.length < 3)) {
        return res.status(400).json({ error: 'Penolakan booking wajib menyertakan alasan.' });
      }

      try {
        const tenantId = req.tenantId!;
        const user = req.authUser!;

        const result = await db.transaction(async (tx) => {
          const [existing] = await tx
            .select()
            .from(bookings)
            .where(and(eq(bookings.id, bookingId), eq(bookings.tenantId, tenantId)))
            .for('update');

          if (!existing) throw new Error('Booking tidak ditemukan.');
          if (existing.status !== 'PENDING_APPROVAL') {
            throw new Error(`Booking sudah diproses (status saat ini: ${existing.status}).`);
          }

          if (parsed.data.decision === 'APPROVED') {
            // Re-verify conflict before confirming
            const conflict = await tx
              .select()
              .from(bookings)
              .where(
                and(
                  eq(bookings.tenantId, tenantId),
                  eq(bookings.roomId, existing.roomId),
                  eq(bookings.status, 'CONFIRMED'),
                  lt(bookings.startTime, existing.endTime),
                  gt(bookings.endTime, existing.startTime)
                )
              )
              .limit(1);
            if (conflict.length > 0) {
              throw new Error(`Tidak dapat menyetujui: bertabrakan dengan booking terkonfirmasi (${conflict[0].bookingCode}).`);
            }
          }

          const nextStatus: BookingStatus = parsed.data.decision === 'APPROVED' ? 'CONFIRMED' : 'REJECTED';
          const [updated] = await tx
            .update(bookings)
            .set({ status: nextStatus, updatedAt: new Date() })
            .where(eq(bookings.id, bookingId))
            .returning();

          await tx.insert(bookingApprovals).values({
            tenantId,
            bookingId,
            approverUserId: user.id,
            approverName: user.fullName,
            decision: parsed.data.decision,
            reason: parsed.data.reason || (parsed.data.decision === 'APPROVED' ? 'Disetujui' : ''),
          });

          return updated;
        });

        await writeAuditLog({
          tenantId,
          actorUserId: user.id,
          actorEmail: user.email,
          action: parsed.data.decision === 'APPROVED' ? 'BOOKING_APPROVED' : 'BOOKING_REJECTED',
          entityType: 'booking',
          entityId: bookingId,
          metadata: { bookingCode: result.bookingCode, reason: parsed.data.reason || '' },
        });

        await createNotification({
          tenantId,
          userId: result.userId,
          type: parsed.data.decision === 'APPROVED' ? 'BOOKING_APPROVED' : 'BOOKING_REJECTED',
          title: parsed.data.decision === 'APPROVED' ? 'Booking Disetujui' : 'Booking Ditolak',
          message:
            parsed.data.decision === 'APPROVED'
              ? `Booking ${result.bookingCode} (${result.title}) telah disetujui oleh ${user.fullName}.`
              : `Booking ${result.bookingCode} ditolak: ${parsed.data.reason}`,
          relatedEntityType: 'booking',
          relatedEntityId: bookingId,
        });

        broadcastTenantEvent(tenantId, { type: 'booking:changed', roomId: result.roomId, entityId: bookingId });
        return res.json({ booking: result });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Gagal memproses persetujuan.';
        return res.status(400).json({ error: msg });
      }
    }
  );

  // 7.11 Check-in, Check-out, No-Show
  app.post(
    '/api/bookings/:id/checkin',
    requireAuth,
    requireTenantContext,
    requireActiveTenantWrite,
    async (req: AuthRequest, res) => {
      const bookingId = Number(req.params.id);
      if (!Number.isInteger(bookingId)) return res.status(400).json({ error: 'ID booking tidak valid.' });
      const method = req.body?.method === 'QR' ? 'QR' : 'WEB';
      try {
        const checkin = await validateAndPerformCheckin({
          tenantId: req.tenantId!,
          bookingId,
          actorUserId: req.authUser!.id,
          actorName: req.authUser!.fullName,
          actorEmail: req.authUser!.email,
          method,
        });
        return res.json({ checkin });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Gagal check-in.';
        return res.status(400).json({ error: msg });
      }
    }
  );

  app.post(
    '/api/bookings/:id/checkout',
    requireAuth,
    requireTenantContext,
    requireActiveTenantWrite,
    async (req: AuthRequest, res) => {
      const bookingId = Number(req.params.id);
      if (!Number.isInteger(bookingId)) return res.status(400).json({ error: 'ID booking tidak valid.' });
      try {
        const tenantId = req.tenantId!;
        const [booking] = await db
          .select()
          .from(bookings)
          .where(and(eq(bookings.id, bookingId), eq(bookings.tenantId, tenantId)))
          .limit(1);
        if (!booking) return res.status(404).json({ error: 'Booking tidak ditemukan.' });

        const now = new Date();
        await db
          .update(bookingCheckins)
          .set({ checkOutAt: now })
          .where(and(eq(bookingCheckins.bookingId, bookingId), eq(bookingCheckins.tenantId, tenantId)));

        const [updated] = await db
          .update(bookings)
          .set({ status: 'COMPLETED', updatedAt: now })
          .where(and(eq(bookings.id, bookingId), eq(bookings.tenantId, tenantId)))
          .returning();

        await writeAuditLog({
          tenantId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'BOOKING_CHECKOUT',
          entityType: 'booking',
          entityId: bookingId,
          metadata: { bookingCode: booking.bookingCode },
        });

        broadcastTenantEvent(tenantId, { type: 'booking:changed', roomId: booking.roomId, entityId: bookingId });
        return res.json({ booking: updated });
      } catch {
        return res.status(500).json({ error: 'Gagal memproses check-out.' });
      }
    }
  );

  app.post(
    '/api/bookings/:id/noshow',
    requireAuth,
    requireTenantContext,
    requireActiveTenantWrite,
    requireRole(['TENANT_ADMIN', 'FACILITY_ADMIN']),
    async (req: AuthRequest, res) => {
      const bookingId = Number(req.params.id);
      if (!Number.isInteger(bookingId)) return res.status(400).json({ error: 'ID booking tidak valid.' });
      try {
        const tenantId = req.tenantId!;
        const [updated] = await db
          .update(bookings)
          .set({ status: 'NO_SHOW', updatedAt: new Date() })
          .where(and(eq(bookings.id, bookingId), eq(bookings.tenantId, tenantId)))
          .returning();
        if (!updated) return res.status(404).json({ error: 'Booking tidak ditemukan.' });

        await writeAuditLog({
          tenantId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'BOOKING_MARKED_NOSHOW',
          entityType: 'booking',
          entityId: bookingId,
          metadata: { bookingCode: updated.bookingCode },
        });

        broadcastTenantEvent(tenantId, { type: 'booking:changed', roomId: updated.roomId, entityId: bookingId });
        return res.json({ booking: updated });
      } catch {
        return res.status(500).json({ error: 'Gagal menandai No-Show.' });
      }
    }
  );

  // =========================================================================
  // 5. MAINTENANCE MANAGEMENT (7.12)
  // =========================================================================
  app.get('/api/maintenance', requireAuth, requireTenantContext, async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const rows = await db
        .select({
          maint: roomMaintenance,
          roomCode: rooms.code,
          roomName: rooms.name,
        })
        .from(roomMaintenance)
        .innerJoin(rooms, eq(roomMaintenance.roomId, rooms.id))
        .where(eq(roomMaintenance.tenantId, tenantId))
        .orderBy(desc(roomMaintenance.startTime));

      return res.json({
        maintenances: rows.map((r) => ({
          id: r.maint.id,
          tenantId: r.maint.tenantId,
          roomId: r.maint.roomId,
          roomCode: r.roomCode,
          roomName: r.roomName,
          reason: r.maint.reason,
          picName: r.maint.picName,
          startTime: r.maint.startTime.toISOString(),
          endTime: r.maint.endTime.toISOString(),
          status: r.maint.status,
          createdAt: r.maint.createdAt.toISOString(),
        })),
      });
    } catch {
      return res.status(500).json({ error: 'Gagal memuat jadwal pemeliharaan.' });
    }
  });

  const maintSchema = z.object({
    roomId: z.number().int().positive(),
    reason: z.string().trim().min(3).max(250),
    picName: z.string().trim().min(2).max(120),
    startTime: z.string().datetime(),
    endTime: z.string().datetime(),
  });

  app.post(
    '/api/maintenance',
    requireAuth,
    requireTenantContext,
    requireActiveTenantWrite,
    requireRole(['TENANT_ADMIN', 'FACILITY_ADMIN']),
    async (req: AuthRequest, res) => {
      const parsed = maintSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Data pemeliharaan tidak valid.' });
      const startTime = new Date(parsed.data.startTime);
      const endTime = new Date(parsed.data.endTime);
      if (startTime >= endTime) {
        return res.status(400).json({ error: 'Waktu mulai maintenance harus sebelum waktu selesai.' });
      }

      try {
        const tenantId = req.tenantId!;
        const [room] = await db
          .select()
          .from(rooms)
          .where(and(eq(rooms.id, parsed.data.roomId), eq(rooms.tenantId, tenantId)))
          .limit(1);
        if (!room) return res.status(404).json({ error: 'Ruang rapat tidak ditemukan.' });

        const now = new Date();
        const status = startTime <= now && endTime > now ? 'IN_PROGRESS' : 'SCHEDULED';

        const [created] = await db
          .insert(roomMaintenance)
          .values({
            tenantId,
            roomId: room.id,
            reason: parsed.data.reason,
            picName: parsed.data.picName,
            startTime,
            endTime,
            status,
            createdByUserId: req.authUser!.id,
          })
          .returning();

        // Check affected bookings and notify
        const affected = await db
          .select()
          .from(bookings)
          .where(
            and(
              eq(bookings.tenantId, tenantId),
              eq(bookings.roomId, room.id),
              inArray(bookings.status, ['CONFIRMED', 'PENDING_APPROVAL']),
              lt(bookings.startTime, endTime),
              gt(bookings.endTime, startTime)
            )
          );

        for (const b of affected) {
          await createNotification({
            tenantId,
            userId: b.userId,
            type: 'MAINTENANCE_IMPACT',
            title: 'Jadwal Pemeliharaan Berdampak pada Booking',
            message: `Pemeliharaan pada ${room.name} berdampak pada booking ${b.bookingCode} (${b.title}).`,
            relatedEntityType: 'booking',
            relatedEntityId: b.id,
          });
        }

        await writeAuditLog({
          tenantId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'MAINTENANCE_SCHEDULED',
          entityType: 'room_maintenance',
          entityId: created.id,
          metadata: { roomCode: room.code, reason: parsed.data.reason, affectedBookings: affected.length },
        });

        broadcastTenantEvent(tenantId, { type: 'maintenance:changed', roomId: room.id });
        return res.status(201).json({ maintenance: created, affectedBookingsCount: affected.length });
      } catch {
        return res.status(500).json({ error: 'Gagal menyimpan jadwal pemeliharaan.' });
      }
    }
  );

  app.patch(
    '/api/maintenance/:id',
    requireAuth,
    requireTenantContext,
    requireActiveTenantWrite,
    requireRole(['TENANT_ADMIN', 'FACILITY_ADMIN']),
    async (req: AuthRequest, res) => {
      const maintId = Number(req.params.id);
      const status = req.body?.status;
      if (!Number.isInteger(maintId) || !['SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'].includes(status)) {
        return res.status(400).json({ error: 'Status pemeliharaan tidak valid.' });
      }
      try {
        const tenantId = req.tenantId!;
        const [updated] = await db
          .update(roomMaintenance)
          .set({ status })
          .where(and(eq(roomMaintenance.id, maintId), eq(roomMaintenance.tenantId, tenantId)))
          .returning();
        if (!updated) return res.status(404).json({ error: 'Jadwal pemeliharaan tidak ditemukan.' });

        await writeAuditLog({
          tenantId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'MAINTENANCE_STATUS_UPDATED',
          entityType: 'room_maintenance',
          entityId: maintId,
          metadata: { status },
        });

        broadcastTenantEvent(tenantId, { type: 'maintenance:changed', roomId: updated.roomId });
        return res.json({ maintenance: updated });
      } catch {
        return res.status(500).json({ error: 'Gagal memperbarui status pemeliharaan.' });
      }
    }
  );

  // =========================================================================
  // 6. MEETING ROOM DISPLAY MANAGEMENT & KIOSK ENDPOINTS (7.16)
  // =========================================================================
  app.get(
    '/api/display-devices',
    requireAuth,
    requireTenantContext,
    requireRole(['TENANT_ADMIN', 'FACILITY_ADMIN']),
    async (req: AuthRequest, res) => {
      try {
        const tenantId = req.tenantId!;
        const rows = await db
          .select({
            device: roomDisplayDevices,
            roomCode: rooms.code,
            roomName: rooms.name,
          })
          .from(roomDisplayDevices)
          .innerJoin(rooms, eq(roomDisplayDevices.roomId, rooms.id))
          .where(eq(roomDisplayDevices.tenantId, tenantId))
          .orderBy(desc(roomDisplayDevices.createdAt));

        return res.json({
          devices: rows.map((r) => ({
            id: r.device.id,
            tenantId: r.device.tenantId,
            roomId: r.device.roomId,
            roomCode: r.roomCode,
            roomName: r.roomName,
            deviceName: r.device.deviceName,
            tokenPrefix: r.device.tokenPrefix,
            status: r.device.status,
            lastSeenAt: r.device.lastSeenAt ? r.device.lastSeenAt.toISOString() : null,
            createdAt: r.device.createdAt.toISOString(),
          })),
        });
      } catch {
        return res.status(500).json({ error: 'Gagal memuat daftar perangkat display.' });
      }
    }
  );

  const pairDeviceSchema = z.object({
    roomId: z.number().int().positive(),
    deviceName: z.string().trim().min(2).max(100),
  });

  app.post(
    '/api/display-devices',
    requireAuth,
    requireTenantContext,
    requireActiveTenantWrite,
    requireRole(['TENANT_ADMIN', 'FACILITY_ADMIN']),
    async (req: AuthRequest, res) => {
      const parsed = pairDeviceSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Data perangkat display tidak valid.' });
      try {
        const tenantId = req.tenantId!;
        const [room] = await db
          .select()
          .from(rooms)
          .where(and(eq(rooms.id, parsed.data.roomId), eq(rooms.tenantId, tenantId)))
          .limit(1);
        if (!room) return res.status(404).json({ error: 'Ruangan tidak ditemukan.' });

        const { rawToken, tokenHash, tokenPrefix } = generateDisplayToken();
        const [device] = await db
          .insert(roomDisplayDevices)
          .values({
            tenantId,
            roomId: room.id,
            deviceName: parsed.data.deviceName,
            tokenHash,
            tokenPrefix,
            status: 'ACTIVE',
            pairedByUserId: req.authUser!.id,
          })
          .returning();

        await writeAuditLog({
          tenantId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'DISPLAY_DEVICE_PAIRED',
          entityType: 'room_display_device',
          entityId: device.id,
          metadata: { roomCode: room.code, deviceName: device.deviceName, tokenPrefix },
        });

        return res.status(201).json({
          device: {
            ...device,
            roomCode: room.code,
            roomName: room.name,
          },
          rawToken, // Returned once upon pairing!
        });
      } catch {
        return res.status(500).json({ error: 'Gagal melakukan pairing perangkat display.' });
      }
    }
  );

  app.post(
    '/api/display-devices/:id/revoke',
    requireAuth,
    requireTenantContext,
    requireActiveTenantWrite,
    requireRole(['TENANT_ADMIN', 'FACILITY_ADMIN']),
    async (req: AuthRequest, res) => {
      const deviceId = Number(req.params.id);
      if (!Number.isInteger(deviceId)) return res.status(400).json({ error: 'ID perangkat tidak valid.' });
      try {
        const tenantId = req.tenantId!;
        const [revoked] = await db
          .update(roomDisplayDevices)
          .set({ status: 'REVOKED' })
          .where(and(eq(roomDisplayDevices.id, deviceId), eq(roomDisplayDevices.tenantId, tenantId)))
          .returning();
        if (!revoked) return res.status(404).json({ error: 'Perangkat tidak ditemukan.' });

        notifyDisplayRevoked(deviceId);
        await writeAuditLog({
          tenantId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'DISPLAY_DEVICE_REVOKED',
          entityType: 'room_display_device',
          entityId: deviceId,
          metadata: { deviceName: revoked.deviceName },
        });

        return res.json({ device: revoked });
      } catch {
        return res.status(500).json({ error: 'Gagal mencabut token perangkat.' });
      }
    }
  );

  // Scoped Display Kiosk API (Uses ONLY X-Display-Token — zero admin access!)
  app.get('/api/display/state', rateLimit(120, 60_000), requireDisplayToken, async (req: AuthRequest, res) => {
    try {
      const { tenantId, roomId } = req.displayDevice!;
      const payload = await buildDisplayPayload(tenantId, roomId);
      res.setHeader('Cache-Control', 'no-store');
      return res.json(payload);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Gagal memuat status layar ruangan.';
      return res.status(500).json({ error: msg });
    }
  });

  const displayCheckinSchema = z.object({
    bookingId: z.number().int().positive(),
    pin: z.string().trim().min(4).max(8),
  });

  app.post('/api/display/checkin', rateLimit(30, 60_000), requireDisplayToken, async (req: AuthRequest, res) => {
    const parsed = displayCheckinSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Masukkan PIN check-in 4 digit yang valid.' });
    try {
      const { tenantId, roomId, deviceName } = req.displayDevice!;
      const checkin = await validateAndPerformCheckin({
        tenantId,
        bookingId: parsed.data.bookingId,
        actorUserId: null,
        actorName: `Touchscreen (${deviceName})`,
        actorEmail: `display@${deviceName.toLowerCase().replace(/\s+/g, '-')}`,
        method: 'TOUCHSCREEN',
        expectedRoomId: roomId,
        pin: parsed.data.pin,
      });
      return res.json({ checkin });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Check-in gagal.';
      return res.status(400).json({ error: msg });
    }
  });

  const displayBookingSchema = z.object({
    title: z.string().trim().min(3, 'Judul rapat minimal 3 karakter.').max(120),
    organizerName: z.string().trim().min(2, 'Nama pemesan wajib diisi.').max(80),
    organizerEmail: z.string().email('Email pemesan tidak valid.'),
    durationMinutes: z.number().int().min(15).max(180),
    startTime: z.string().datetime().optional(),
    attendeeCount: z.number().int().min(1).max(200).default(2),
  });

  app.post('/api/display/book', rateLimit(20, 60_000), requireDisplayToken, async (req: AuthRequest, res) => {
    const parsed = displayBookingSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data booking tidak valid.' });
    }
    try {
      const { tenantId, roomId } = req.displayDevice!;
      const [tenant] = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
      if (tenant?.status === 'SUSPENDED') {
        return res.status(403).json({ error: 'Booking dinonaktifkan sementara karena status layanan tenant.' });
      }

      const startTime = parsed.data.startTime ? new Date(parsed.data.startTime) : new Date();
      const endTime = new Date(startTime.getTime() + parsed.data.durationMinutes * 60_000);

      const booking = await createBookingTransactional({
        tenantId,
        roomId,
        userId: null,
        organizerName: parsed.data.organizerName,
        organizerEmail: parsed.data.organizerEmail,
        department: 'Walk-in Touchscreen',
        title: parsed.data.title,
        description: 'Booking langsung melalui layar Meeting Room Display 16:9',
        startTime,
        endTime,
        attendeeCount: parsed.data.attendeeCount,
        attendees: [parsed.data.organizerName],
        source: 'DISPLAY',
      });

      return res.status(201).json({
        booking: {
          id: booking.id,
          bookingCode: booking.bookingCode,
          status: booking.status,
          checkinPin: booking.checkinPin,
          startTime: booking.startTime.toISOString(),
          endTime: booking.endTime.toISOString(),
        },
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Booking dari layar gagal.';
      return res.status(409).json({ error: msg });
    }
  });

  // Pairless Display Mode (Authenticated session preview / direct room display without device pairing)
  app.get('/api/rooms/:id/display/state', requireAuth, requireTenantContext, async (req: AuthRequest, res) => {
    const roomId = Number(req.params.id);
    if (!Number.isInteger(roomId)) return res.status(400).json({ error: 'ID ruangan tidak valid.' });
    try {
      const payload = await buildDisplayPayload(req.tenantId!, roomId);
      res.setHeader('Cache-Control', 'no-store');
      return res.json(payload);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Gagal memuat status layar ruangan.';
      return res.status(404).json({ error: msg });
    }
  });

  app.post(
    '/api/rooms/:id/display/checkin',
    requireAuth,
    requireTenantContext,
    requireActiveTenantWrite,
    async (req: AuthRequest, res) => {
      const roomId = Number(req.params.id);
      const parsed = displayCheckinSchema.safeParse(req.body);
      if (!Number.isInteger(roomId) || !parsed.success) {
        return res.status(400).json({ error: 'Masukkan PIN check-in 4 digit yang valid.' });
      }
      try {
        const checkin = await validateAndPerformCheckin({
          tenantId: req.tenantId!,
          bookingId: parsed.data.bookingId,
          actorUserId: req.authUser!.id,
          actorName: req.authUser!.fullName,
          actorEmail: req.authUser!.email,
          method: 'TOUCHSCREEN',
          expectedRoomId: roomId,
          pin: parsed.data.pin,
        });
        return res.json({ checkin });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Check-in gagal.';
        return res.status(400).json({ error: msg });
      }
    }
  );

  app.post(
    '/api/rooms/:id/display/book',
    requireAuth,
    requireTenantContext,
    requireActiveTenantWrite,
    async (req: AuthRequest, res) => {
      const roomId = Number(req.params.id);
      const parsed = displayBookingSchema.safeParse(req.body);
      if (!Number.isInteger(roomId) || !parsed.success) {
        return res.status(400).json({ error: parsed.error?.issues[0]?.message || 'Data booking tidak valid.' });
      }
      try {
        const startTime = parsed.data.startTime ? new Date(parsed.data.startTime) : new Date();
        const endTime = new Date(startTime.getTime() + parsed.data.durationMinutes * 60_000);
        const booking = await createBookingTransactional({
          tenantId: req.tenantId!,
          roomId,
          userId: req.authUser!.id,
          organizerName: parsed.data.organizerName,
          organizerEmail: parsed.data.organizerEmail,
          department: 'Walk-in Touchscreen',
          title: parsed.data.title,
          description: 'Booking langsung melalui layar Meeting Room Display 16:9',
          startTime,
          endTime,
          attendeeCount: parsed.data.attendeeCount,
          attendees: [parsed.data.organizerName],
          source: 'DISPLAY',
        });
        return res.status(201).json({
          booking: {
            id: booking.id,
            bookingCode: booking.bookingCode,
            status: booking.status,
            checkinPin: booking.checkinPin,
            startTime: booking.startTime.toISOString(),
            endTime: booking.endTime.toISOString(),
          },
        });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Booking dari layar gagal.';
        return res.status(409).json({ error: msg });
      }
    }
  );

  // =========================================================================
  // 7. USER MANAGEMENT & RBAC (7.5)
  // =========================================================================
  app.get(
    '/api/users',
    requireAuth,
    requireTenantContext,
    requireRole(['TENANT_ADMIN', 'FACILITY_ADMIN', 'APPROVER']),
    async (req: AuthRequest, res) => {
      try {
        const tenantId = req.tenantId!;
        const [members, invitations] = await Promise.all([
          db
            .select({
              id: tenantUsers.id,
              userId: users.id,
              email: users.email,
              fullName: users.fullName,
              avatarUrl: users.avatarUrl,
              role: tenantUsers.role,
              department: tenantUsers.department,
              status: tenantUsers.status,
              createdAt: tenantUsers.createdAt,
            })
            .from(tenantUsers)
            .innerJoin(users, eq(tenantUsers.userId, users.id))
            .where(eq(tenantUsers.tenantId, tenantId))
            .orderBy(asc(users.fullName)),
          db
            .select()
            .from(tenantInvitations)
            .where(eq(tenantInvitations.tenantId, tenantId))
            .orderBy(desc(tenantInvitations.createdAt)),
        ]);

        return res.json({ members, invitations });
      } catch {
        return res.status(500).json({ error: 'Gagal memuat daftar pengguna.' });
      }
    }
  );

  const inviteSchema = z.object({
    email: z.string().email('Format email tidak valid.'),
    role: z.enum(['TENANT_ADMIN', 'FACILITY_ADMIN', 'APPROVER', 'EMPLOYEE', 'REPORT_VIEWER']),
    department: z.string().trim().min(1).max(80),
  });

  app.post(
    '/api/users/invite',
    requireAuth,
    requireTenantContext,
    requireActiveTenantWrite,
    requireRole(['TENANT_ADMIN']),
    async (req: AuthRequest, res) => {
      const parsed = inviteSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data undangan tidak valid.' });
      }
      try {
        const tenantId = req.tenantId!;
        const emailLower = parsed.data.email.toLowerCase();

        // Check if user already exists in platform
        const [existingUser] = await db.select().from(users).where(eq(users.email, emailLower)).limit(1);
        if (existingUser) {
          await db
            .insert(tenantUsers)
            .values({
              tenantId,
              userId: existingUser.id,
              role: parsed.data.role,
              department: parsed.data.department,
              status: 'ACTIVE',
            })
            .onConflictDoUpdate({
              target: [tenantUsers.tenantId, tenantUsers.userId],
              set: { role: parsed.data.role, department: parsed.data.department, status: 'ACTIVE' },
            });
        }

        const [invitation] = await db
          .insert(tenantInvitations)
          .values({
            tenantId,
            email: emailLower,
            role: parsed.data.role,
            department: parsed.data.department,
            status: existingUser ? 'ACCEPTED' : 'PENDING',
            invitedByUserId: req.authUser!.id,
          })
          .returning();

        await writeAuditLog({
          tenantId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'USER_INVITED',
          entityType: 'tenant_invitation',
          entityId: invitation.id,
          metadata: { email: emailLower, role: parsed.data.role, department: parsed.data.department },
        });

        await createNotification({
          tenantId,
          userId: req.authUser!.id,
          type: 'USER_INVITED',
          title: 'Undangan Pengguna Terkirim',
          message: `Undangan untuk ${emailLower} sebagai ${parsed.data.role} telah dicatat.`,
        });

        return res.status(201).json({ invitation });
      } catch {
        return res.status(500).json({ error: 'Gagal mengirim undangan pengguna.' });
      }
    }
  );

  const updateMemberSchema = z.object({
    role: z.enum(['TENANT_ADMIN', 'FACILITY_ADMIN', 'APPROVER', 'EMPLOYEE', 'REPORT_VIEWER']).optional(),
    department: z.string().trim().min(1).max(80).optional(),
    status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  });

  app.patch(
    '/api/users/:memberId',
    requireAuth,
    requireTenantContext,
    requireActiveTenantWrite,
    requireRole(['TENANT_ADMIN']),
    async (req: AuthRequest, res) => {
      const memberId = Number(req.params.memberId);
      const parsed = updateMemberSchema.safeParse(req.body);
      if (!Number.isInteger(memberId) || !parsed.success) {
        return res.status(400).json({ error: 'Data pembaruan pengguna tidak valid.' });
      }
      try {
        const tenantId = req.tenantId!;
        const [updated] = await db
          .update(tenantUsers)
          .set(parsed.data)
          .where(and(eq(tenantUsers.id, memberId), eq(tenantUsers.tenantId, tenantId)))
          .returning();
        if (!updated) return res.status(404).json({ error: 'Pengguna tidak ditemukan pada workspace ini.' });

        await writeAuditLog({
          tenantId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'USER_ROLE_STATUS_UPDATED',
          entityType: 'tenant_user',
          entityId: memberId,
          metadata: parsed.data,
        });

        return res.json({ member: updated });
      } catch {
        return res.status(500).json({ error: 'Gagal memperbarui pengguna.' });
      }
    }
  );

  // =========================================================================
  // 8. NOTIFICATIONS, REPORTS & AUDIT LOGS (7.13, 7.14, 7.15)
  // =========================================================================
  app.get('/api/notifications', requireAuth, requireTenantContext, async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const rows = await db
        .select()
        .from(notifications)
        .where(eq(notifications.tenantId, tenantId))
        .orderBy(desc(notifications.createdAt))
        .limit(40);
      return res.json({ notifications: rows });
    } catch {
      return res.status(500).json({ error: 'Gagal memuat notifikasi.' });
    }
  });

  app.post('/api/notifications/read-all', requireAuth, requireTenantContext, async (req: AuthRequest, res) => {
    try {
      await db
        .update(notifications)
        .set({ isRead: true })
        .where(eq(notifications.tenantId, req.tenantId!));
      return res.json({ ok: true });
    } catch {
      return res.status(500).json({ error: 'Gagal menandai notifikasi.' });
    }
  });

  app.get(
    '/api/reports',
    requireAuth,
    requireTenantContext,
    requireRole(['TENANT_ADMIN', 'FACILITY_ADMIN', 'REPORT_VIEWER', 'APPROVER']),
    async (req: AuthRequest, res) => {
      try {
        const tenantId = req.tenantId!;
        const startDate = typeof req.query.startDate === 'string' && req.query.startDate ? new Date(`${req.query.startDate}T00:00:00`) : null;
        const endDate = typeof req.query.endDate === 'string' && req.query.endDate ? new Date(`${req.query.endDate}T23:59:59`) : null;
        const buildingFilter = typeof req.query.building === 'string' && req.query.building !== 'ALL' ? req.query.building : '';
        const roomIdFilter = req.query.roomId && req.query.roomId !== 'ALL' ? Number(req.query.roomId) : null;
        const statusFilter = typeof req.query.status === 'string' && req.query.status !== 'ALL' ? req.query.status : '';

        const [roomList, allBookings, maintList] = await Promise.all([
          getTenantRoomsWithLiveState(tenantId),
          listBookingsDetailed(tenantId),
          db
            .select({ maint: roomMaintenance, roomName: rooms.name, roomCode: rooms.code, building: rooms.building })
            .from(roomMaintenance)
            .innerJoin(rooms, eq(roomMaintenance.roomId, rooms.id))
            .where(eq(roomMaintenance.tenantId, tenantId))
            .orderBy(desc(roomMaintenance.startTime)),
        ]);

        const filteredRooms = roomList.filter((r) => {
          if (buildingFilter && r.building !== buildingFilter) return false;
          if (roomIdFilter && r.id !== roomIdFilter) return false;
          return true;
        });
        const allowedRoomIds = new Set(filteredRooms.map((r) => r.id));

        const bookingList = allBookings.filter((b) => {
          if (!allowedRoomIds.has(b.roomId)) return false;
          if (statusFilter && b.status !== statusFilter) return false;
          const st = new Date(b.startTime);
          if (startDate && !isNaN(startDate.getTime()) && st < startDate) return false;
          if (endDate && !isNaN(endDate.getTime()) && st > endDate) return false;
          return true;
        });

        const filteredMaint = maintList.filter((m) => {
          if (buildingFilter && m.building !== buildingFilter) return false;
          if (roomIdFilter && m.maint.roomId !== roomIdFilter) return false;
          const st = new Date(m.maint.startTime);
          if (startDate && !isNaN(startDate.getTime()) && st < startDate) return false;
          if (endDate && !isNaN(endDate.getTime()) && st > endDate) return false;
          return true;
        });

        const byRoom = filteredRooms.map((r) => {
          const rb = bookingList.filter((b) => b.roomId === r.id);
          const confirmed = rb.filter((b) => b.status === 'CONFIRMED' || b.status === 'COMPLETED');
          const totalMinutes = confirmed.reduce(
            (acc, b) => acc + Math.max(0, (new Date(b.endTime).getTime() - new Date(b.startTime).getTime()) / 60_000),
            0
          );
          return {
            roomCode: r.code,
            roomName: r.name,
            building: r.building,
            totalBookings: rb.length,
            confirmedCount: confirmed.length,
            cancelledCount: rb.filter((b) => b.status === 'CANCELLED').length,
            noShowCount: rb.filter((b) => b.status === 'NO_SHOW').length,
            totalHours: Number((totalMinutes / 60).toFixed(1)),
          };
        });

        const deptCounts = new Map<string, number>();
        for (const b of bookingList) {
          deptCounts.set(b.department, (deptCounts.get(b.department) || 0) + 1);
        }
        const byDepartment = Array.from(deptCounts.entries())
          .map(([department, count]) => ({ department, count }))
          .sort((a, b) => b.count - a.count);

        const statusBreakdown = {
          CONFIRMED: bookingList.filter((b) => b.status === 'CONFIRMED').length,
          COMPLETED: bookingList.filter((b) => b.status === 'COMPLETED').length,
          PENDING_APPROVAL: bookingList.filter((b) => b.status === 'PENDING_APPROVAL').length,
          CANCELLED: bookingList.filter((b) => b.status === 'CANCELLED').length,
          REJECTED: bookingList.filter((b) => b.status === 'REJECTED').length,
          NO_SHOW: bookingList.filter((b) => b.status === 'NO_SHOW').length,
        };

        const maintenanceHistory = filteredMaint.map((m) => ({
          id: m.maint.id,
          roomCode: m.roomCode,
          roomName: m.roomName,
          building: m.building,
          reason: m.maint.reason,
          picName: m.maint.picName,
          startTime: m.maint.startTime.toISOString(),
          endTime: m.maint.endTime.toISOString(),
          status: m.maint.status,
        }));

        return res.json({
          byRoom,
          byDepartment,
          statusBreakdown,
          maintenanceCount: maintenanceHistory.length,
          maintenanceHistory,
          totalBookings: bookingList.length,
          buildings: Array.from(new Set(roomList.map((r) => r.building))).sort(),
          rooms: roomList.map((r) => ({ id: r.id, code: r.code, name: r.name, building: r.building })),
          bookingsExport: bookingList.map((b) => ({
            bookingCode: b.bookingCode,
            title: b.title,
            roomCode: b.roomCode,
            roomName: b.roomName,
            organizerName: b.organizerName,
            department: b.department,
            startTime: b.startTime,
            endTime: b.endTime,
            status: b.status,
            attendeeCount: b.attendeeCount,
          })),
        });
      } catch {
        return res.status(500).json({ error: 'Gagal menghasilkan laporan utilisasi.' });
      }
    }
  );

  app.get(
    '/api/audit-logs',
    requireAuth,
    requireTenantContext,
    requireRole(['TENANT_ADMIN', 'REPORT_VIEWER']),
    async (req: AuthRequest, res) => {
      try {
        const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
        const actionFilter = typeof req.query.action === 'string' && req.query.action !== 'ALL' ? req.query.action : '';
        const entityFilter = typeof req.query.entityType === 'string' && req.query.entityType !== 'ALL' ? req.query.entityType : '';

        const allLogs = await db
          .select()
          .from(auditLogs)
          .where(eq(auditLogs.tenantId, req.tenantId!))
          .orderBy(desc(auditLogs.createdAt))
          .limit(300);

        const logs = allLogs.filter((l) => {
          if (actionFilter && l.action !== actionFilter) return false;
          if (entityFilter && l.entityType !== entityFilter) return false;
          if (search) {
            return (
              l.actorEmail.toLowerCase().includes(search) ||
              l.action.toLowerCase().includes(search) ||
              l.entityType.toLowerCase().includes(search) ||
              l.metadataJson.toLowerCase().includes(search)
            );
          }
          return true;
        });

        return res.json({
          logs: logs.slice(0, 150),
          availableActions: Array.from(new Set(allLogs.map((l) => l.action))).sort(),
          availableEntities: Array.from(new Set(allLogs.map((l) => l.entityType))).sort(),
        });
      } catch {
        return res.status(500).json({ error: 'Gagal memuat audit log.' });
      }
    }
  );

  // =========================================================================
  // 9. ENTERPRISE BILLING & SAAS PLATFORM ADMINISTRATION (5.3, 7.1)
  // =========================================================================
  app.get(
    '/api/billing',
    requireAuth,
    requireTenantContext,
    requireRole(['TENANT_ADMIN']),
    async (req: AuthRequest, res) => {
      try {
        const tenantId = req.tenantId!;
        const [[tenant], tenantInvoices, webhooks] = await Promise.all([
          db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1),
          db.select().from(invoices).where(eq(invoices.tenantId, tenantId)).orderBy(desc(invoices.issuedAt)),
          db
            .select()
            .from(paymentWebhookEvents)
            .where(eq(paymentWebhookEvents.tenantId, tenantId))
            .orderBy(desc(paymentWebhookEvents.processedAt))
            .limit(20),
        ]);
        return res.json({ tenant, invoices: tenantInvoices, webhookEvents: webhooks });
      } catch {
        return res.status(500).json({ error: 'Gagal memuat informasi billing Enterprise.' });
      }
    }
  );

  // Idempotent Enterprise payment confirmation / webhook processing
  app.post(
    '/api/billing/invoices/:id/pay',
    requireAuth,
    requireTenantContext,
    requireRole(['TENANT_ADMIN']),
    async (req: AuthRequest, res) => {
      const invoiceId = Number(req.params.id);
      if (!Number.isInteger(invoiceId)) return res.status(400).json({ error: 'ID invoice tidak valid.' });
      const eventId =
        typeof req.body?.eventId === 'string' && req.body.eventId.trim()
          ? req.body.eventId.trim()
          : `evt_pay_${invoiceId}_${crypto.randomBytes(6).toString('hex')}`;
      try {
        const tenantId = req.tenantId!;
        const existingEvent = await db
          .select()
          .from(paymentWebhookEvents)
          .where(eq(paymentWebhookEvents.eventId, eventId))
          .limit(1);
        if (existingEvent.length > 0) {
          return res.json({ idempotent: true, message: 'Event pembayaran sudah diproses sebelumnya.' });
        }

        const [inv] = await db
          .select()
          .from(invoices)
          .where(and(eq(invoices.id, invoiceId), eq(invoices.tenantId, tenantId)))
          .limit(1);
        if (!inv) return res.status(404).json({ error: 'Invoice tidak ditemukan.' });

        const now = new Date();
        const [updated] = await db
          .update(invoices)
          .set({ status: 'PAID', paidAt: now })
          .where(eq(invoices.id, invoiceId))
          .returning();

        await db.insert(paymentWebhookEvents).values({
          tenantId,
          invoiceId,
          eventId,
          eventType: 'invoice.paid',
          payloadJson: JSON.stringify({ invoiceNumber: inv.invoiceNumber, amountIdr: inv.amountIdr }),
          verified: true,
        });

        // Reactivate tenant if in grace period or suspended (data was never deleted!)
        await db
          .update(tenants)
          .set({ status: 'ACTIVE', updatedAt: now })
          .where(eq(tenants.id, tenantId));

        await writeAuditLog({
          tenantId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'INVOICE_PAID',
          entityType: 'invoice',
          entityId: invoiceId,
          metadata: { invoiceNumber: inv.invoiceNumber, amountIdr: inv.amountIdr, eventId },
        });

        return res.json({ invoice: updated });
      } catch {
        return res.status(500).json({ error: 'Gagal memproses pembayaran invoice.' });
      }
    }
  );

  // External Payment Gateway Webhook with HMAC Signature Verification (PRD 5.3 & 11.5)
  app.post('/api/webhooks/payment', rateLimit(60, 60_000), async (req, res) => {
    try {
      const secret = process.env.PAYMENT_WEBHOOK_SECRET || '';
      const signature = typeof req.headers['x-webhook-signature'] === 'string' ? req.headers['x-webhook-signature'] : '';
      const rawBody = JSON.stringify(req.body || {});

      if (secret) {
        const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
        const sigBuf = Buffer.from(signature);
        const expBuf = Buffer.from(expected);
        if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
          return res.status(401).json({ error: 'Invalid webhook signature.' });
        }
      }

      const eventId = typeof req.body?.eventId === 'string' ? req.body.eventId.trim() : '';
      const invoiceNumber = typeof req.body?.invoiceNumber === 'string' ? req.body.invoiceNumber.trim() : '';
      const eventType = typeof req.body?.eventType === 'string' ? req.body.eventType.trim() : 'invoice.paid';
      const amountIdr = Number(req.body?.amountIdr || 0);

      if (!eventId || !invoiceNumber) {
        return res.status(400).json({ error: 'eventId dan invoiceNumber wajib disertakan.' });
      }

      const existing = await db
        .select()
        .from(paymentWebhookEvents)
        .where(eq(paymentWebhookEvents.eventId, eventId))
        .limit(1);
      if (existing.length > 0) {
        return res.json({ ok: true, idempotent: true });
      }

      const [inv] = await db.select().from(invoices).where(eq(invoices.invoiceNumber, invoiceNumber)).limit(1);
      if (!inv) {
        return res.status(404).json({ error: 'Invoice tidak ditemukan.' });
      }
      if (amountIdr > 0 && amountIdr !== inv.amountIdr) {
        return res.status(400).json({ error: 'Nominal pembayaran tidak sesuai dengan tagihan invoice.' });
      }

      const now = new Date();
      if (eventType === 'invoice.paid') {
        await db.update(invoices).set({ status: 'PAID', paidAt: now }).where(eq(invoices.id, inv.id));
        await db.update(tenants).set({ status: 'ACTIVE', updatedAt: now }).where(eq(tenants.id, inv.tenantId));
      }

      await db.insert(paymentWebhookEvents).values({
        tenantId: inv.tenantId,
        invoiceId: inv.id,
        eventId,
        eventType,
        payloadJson: rawBody,
        verified: Boolean(secret),
      });

      await writeAuditLog({
        tenantId: inv.tenantId,
        actorUserId: null,
        actorEmail: 'payment-gateway@webhook',
        action: 'PAYMENT_WEBHOOK_PROCESSED',
        entityType: 'invoice',
        entityId: inv.id,
        metadata: { eventId, eventType, invoiceNumber: inv.invoiceNumber },
      });

      return res.json({ ok: true, invoiceNumber: inv.invoiceNumber, status: eventType === 'invoice.paid' ? 'PAID' : inv.status });
    } catch {
      return res.status(500).json({ error: 'Gagal memproses webhook pembayaran.' });
    }
  });

  // Platform Super Admin Endpoints (7.1)
  app.get('/api/platform/tenants', requireAuth, requirePlatformSuperAdmin, async (_req: AuthRequest, res) => {
    try {
      const [allTenants, allInvoices, allRooms, allBookings, recentAudit] = await Promise.all([
        db.select().from(tenants).orderBy(asc(tenants.id)),
        db.select().from(invoices).orderBy(desc(invoices.issuedAt)),
        db.select({ id: rooms.id, tenantId: rooms.tenantId }).from(rooms),
        db.select({ id: bookings.id, tenantId: bookings.tenantId }).from(bookings),
        db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(50),
      ]);

      const enriched = allTenants.map((t) => ({
        ...t,
        roomCount: allRooms.filter((r) => r.tenantId === t.id).length,
        bookingCount: allBookings.filter((b) => b.tenantId === t.id).length,
        unpaidInvoicesCount: allInvoices.filter(
          (i) => i.tenantId === t.id && (i.status === 'ISSUED' || i.status === 'OVERDUE')
        ).length,
      }));

      return res.json({ tenants: enriched, invoices: allInvoices, platformAudit: recentAudit });
    } catch {
      return res.status(500).json({ error: 'Gagal memuat data administrasi platform.' });
    }
  });

  app.patch(
    '/api/platform/tenants/:id/status',
    requireAuth,
    requirePlatformSuperAdmin,
    async (req: AuthRequest, res) => {
      const targetTenantId = Number(req.params.id);
      const status = req.body?.status;
      if (!Number.isInteger(targetTenantId) || !['ACTIVE', 'GRACE_PERIOD', 'SUSPENDED'].includes(status)) {
        return res.status(400).json({ error: 'Status layanan tenant tidak valid.' });
      }
      try {
        const [updated] = await db
          .update(tenants)
          .set({ status, updatedAt: new Date() })
          .where(eq(tenants.id, targetTenantId))
          .returning();
        if (!updated) return res.status(404).json({ error: 'Tenant tidak ditemukan.' });

        await writeAuditLog({
          tenantId: targetTenantId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'PLATFORM_TENANT_STATUS_CHANGED',
          entityType: 'tenant',
          entityId: targetTenantId,
          metadata: { status, dataRetained: true },
        });

        return res.json({ tenant: updated });
      } catch {
        return res.status(500).json({ error: 'Gagal mengubah status layanan tenant.' });
      }
    }
  );

  app.post(
    '/api/platform/tenants/:id/invoices',
    requireAuth,
    requirePlatformSuperAdmin,
    async (req: AuthRequest, res) => {
      const targetTenantId = Number(req.params.id);
      const billingPeriod =
        typeof req.body?.billingPeriod === 'string' && req.body.billingPeriod.trim()
          ? req.body.billingPeriod.trim()
          : 'Periode Enterprise Bulanan';
      const amountIdr = Number(req.body?.amountIdr || 4500000);
      if (!Number.isInteger(targetTenantId) || !Number.isFinite(amountIdr) || amountIdr <= 0) {
        return res.status(400).json({ error: 'Data invoice tidak valid.' });
      }
      try {
        const now = new Date();
        const dueAt = new Date(now.getTime() + 14 * 86400_000);
        const invoiceNumber = `INV-${targetTenantId}-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}-${crypto.randomInt(100, 999)}`;
        const [inv] = await db
          .insert(invoices)
          .values({
            tenantId: targetTenantId,
            invoiceNumber,
            billingPeriod,
            amountIdr: Math.round(amountIdr),
            status: 'ISSUED',
            issuedAt: now,
            dueAt,
          })
          .returning();

        await writeAuditLog({
          tenantId: targetTenantId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'PLATFORM_INVOICE_ISSUED',
          entityType: 'invoice',
          entityId: inv.id,
          metadata: { invoiceNumber, amountIdr },
        });

        return res.status(201).json({ invoice: inv });
      } catch {
        return res.status(500).json({ error: 'Gagal menerbitkan invoice Enterprise.' });
      }
    }
  );

  // Ensure unknown /api/* routes return JSON 404 instead of falling through to SPA index.html
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  // =========================================================================
  // VITE / STATIC SERVING
  // =========================================================================
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // Background scheduler: Auto-mark overdue CONFIRMED bookings without check-in as NO_SHOW (PRD 7.11)
  const runAutoNoShowSweep = async () => {
    try {
      const now = new Date();
      const allSettings = await db
        .select()
        .from(tenantSettings)
        .where(eq(tenantSettings.autoNoshowEnabled, true));

      for (const s of allSettings) {
        const cutoff = new Date(now.getTime() - s.checkinWindowAfterMin * 60_000);
        const candidates = await db
          .select()
          .from(bookings)
          .where(
            and(
              eq(bookings.tenantId, s.tenantId),
              eq(bookings.status, 'CONFIRMED'),
              lte(bookings.startTime, cutoff)
            )
          );

        for (const b of candidates) {
          const [ci] = await db
            .select({ id: bookingCheckins.id })
            .from(bookingCheckins)
            .where(eq(bookingCheckins.bookingId, b.id))
            .limit(1);
          if (ci) continue;

          await db
            .update(bookings)
            .set({ status: 'NO_SHOW', updatedAt: now })
            .where(eq(bookings.id, b.id));

          await createNotification({
            tenantId: s.tenantId,
            userId: b.userId,
            type: 'BOOKING_NOSHOW',
            title: `Booking ${b.bookingCode} ditandai No-Show`,
            message: `Tidak ada check-in dalam ${s.checkinWindowAfterMin} menit setelah jadwal dimulai. Slot telah dilepaskan.`,
            relatedEntityType: 'booking',
            relatedEntityId: b.id,
          });
          broadcastTenantEvent(s.tenantId, { type: 'booking:noshow', roomId: b.roomId, entityId: b.id });
        }
      }
    } catch {
      // Non-fatal background sweep error
    }
  };
  setInterval(runAutoNoShowSweep, 5 * 60_000);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`RuangSync server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
