import crypto from 'crypto';
import { and, asc, desc, eq, gt, gte, inArray, lt, lte, ne } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  bookingApprovals,
  bookingCheckins,
  bookings,
  facilities,
  invoices,
  notifications,
  roomCategories,
  roomDisplayDevices,
  roomFacilities,
  roomMaintenance,
  rooms,
  tenants,
  tenantSettings,
  tenantUsers,
} from '../db/schema.ts';
import { hashDeviceToken } from '../middleware/auth.ts';
import { broadcastTenantEvent } from './realtime.ts';
import type {
  BookingStatus,
  BookingSummaryDTO,
  DisplayPrivacy,
  DisplayStatePayload,
  RoomDTO,
  RoomLiveState,
} from '../shared/types.ts';

export const ROOM_PHOTOS = {
  boardroom: '/src/assets/images/room_executive_boardroom_1796021792946.jpg',
  collab: '/src/assets/images/room_collab_studio_1796021793461.jpg',
  huddle: '/src/assets/images/room_huddle_pod_1796021794533.jpg',
  townhall: '/src/assets/images/room_townhall_auditorium_1796021794644.jpg',
};

export async function writeAuditLog(params: {
  tenantId: number | null;
  actorUserId: number | null;
  actorEmail: string;
  action: string;
  entityType: string;
  entityId?: string | number;
  metadata?: Record<string, unknown>;
}) {
  try {
    await db.insert(auditLogs).values({
      tenantId: params.tenantId,
      actorUserId: params.actorUserId,
      actorEmail: params.actorEmail,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId !== undefined ? String(params.entityId) : '',
      metadataJson: JSON.stringify(params.metadata || {}),
    });
  } catch (error) {
    console.error('Failed to write audit log:', error);
  }
}

export async function createNotification(params: {
  tenantId: number;
  userId?: number | null;
  type: string;
  title: string;
  message: string;
  relatedEntityType?: string;
  relatedEntityId?: string | number;
}) {
  try {
    await db.insert(notifications).values({
      tenantId: params.tenantId,
      userId: params.userId ?? null,
      type: params.type,
      title: params.title,
      message: params.message,
      isRead: false,
      deliveryChannel: 'IN_APP',
      deliveryStatus: 'SENT',
      relatedEntityType: params.relatedEntityType || '',
      relatedEntityId: params.relatedEntityId !== undefined ? String(params.relatedEntityId) : '',
    });
    broadcastTenantEvent(params.tenantId, { type: 'notification:new' });
  } catch (error) {
    console.error('Failed to create notification:', error);
  }
}

function generateBookingCode(): string {
  const now = new Date();
  const y = String(now.getFullYear()).slice(-2);
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const rand = crypto.randomInt(1000, 9999);
  return `BK-${y}${m}${d}-${rand}`;
}

function generatePin(): string {
  return String(crypto.randomInt(1000, 9999));
}

export function generateDisplayToken(): { rawToken: string; tokenHash: string; tokenPrefix: string } {
  const rawToken = `mrd_${crypto.randomBytes(24).toString('hex')}`;
  return {
    rawToken,
    tokenHash: hashDeviceToken(rawToken),
    tokenPrefix: rawToken.slice(0, 12),
  };
}

export async function provisionTenantWorkspace(params: {
  ownerUserId: number;
  ownerEmail: string;
  ownerName: string;
  companyName: string;
  slug: string;
  address?: string;
  timezone?: string;
  operatingStart?: string;
  operatingEnd?: string;
  seedSampleData?: boolean;
}) {
  try {
    const [tenant] = await db
      .insert(tenants)
      .values({
        name: params.companyName,
        slug: params.slug,
        status: 'ACTIVE',
        serviceTier: 'ENTERPRISE',
        address: params.address || 'Jl. Jenderal Sudirman Kav. 52-53, Jakarta Selatan',
        billingContactName: params.ownerName,
        billingContactEmail: params.ownerEmail,
      })
      .returning();

    await db.insert(tenantSettings).values({
      tenantId: tenant.id,
      timezone: params.timezone || 'Asia/Jakarta',
      operatingStart: params.operatingStart || '08:00',
      operatingEnd: params.operatingEnd || '18:00',
      workingDays: '1,2,3,4,5',
      maxBookingDurationMin: 240,
      maxAdvanceDays: 30,
      checkinWindowBeforeMin: 15,
      checkinWindowAfterMin: 15,
      autoNoshowEnabled: true,
      requireApprovalDefault: false,
      holdSlotWhilePending: true,
      defaultDisplayPrivacy: 'FULL',
      qrCheckinEnabled: true,
    });

    await db.insert(tenantUsers).values({
      tenantId: tenant.id,
      userId: params.ownerUserId,
      role: 'TENANT_ADMIN',
      department: 'IT & Workspace Operations',
      status: 'ACTIVE',
    });

    // Default categories
    const insertedCategories = await db
      .insert(roomCategories)
      .values([
        {
          tenantId: tenant.id,
          name: 'Executive Boardroom',
          description: 'Ruang rapat direksi dan presentasi eksekutif dengan persetujuan admin.',
          requiresApprovalDefault: true,
        },
        {
          tenantId: tenant.id,
          name: 'Collaboration Studio',
          description: 'Ruang rapat tim menengah untuk sprint planning, diskusi, dan hybrid meeting.',
          requiresApprovalDefault: false,
        },
        {
          tenantId: tenant.id,
          name: 'Huddle Pod',
          description: 'Ruang diskusi cepat 2-4 orang dengan privasi akustik.',
          requiresApprovalDefault: false,
        },
        {
          tenantId: tenant.id,
          name: 'Auditorium & Seminar',
          description: 'Ruang kapasitas besar untuk townhall, pelatihan, dan acara perusahaan.',
          requiresApprovalDefault: true,
        },
      ])
      .returning();

    // Default facilities
    const insertedFacilities = await db
      .insert(facilities)
      .values([
        { tenantId: tenant.id, name: '4K Display 85"', iconKey: 'monitor', conditionStatus: 'GOOD' },
        { tenantId: tenant.id, name: 'Video Conference Bar', iconKey: 'video', conditionStatus: 'GOOD' },
        { tenantId: tenant.id, name: 'Glass Whiteboard', iconKey: 'pen', conditionStatus: 'GOOD' },
        { tenantId: tenant.id, name: 'Wireless Presentation', iconKey: 'wifi', conditionStatus: 'GOOD' },
        { tenantId: tenant.id, name: 'Conference Audio System', iconKey: 'mic', conditionStatus: 'GOOD' },
        { tenantId: tenant.id, name: 'Laser Projector', iconKey: 'projector', conditionStatus: 'GOOD' },
        { tenantId: tenant.id, name: 'Coffee & Pantry Access', iconKey: 'coffee', conditionStatus: 'GOOD' },
      ])
      .returning();

    // Enterprise invoice baseline
    const now = new Date();
    const lastMonth = new Date(now.getTime() - 30 * 86400_000);
    const nextDue = new Date(now.getTime() + 14 * 86400_000);
    await db.insert(invoices).values([
      {
        tenantId: tenant.id,
        invoiceNumber: `INV-${tenant.id}-${now.getFullYear()}${String(now.getMonth()).padStart(2, '0')}-01`,
        billingPeriod: 'Periode Bulanan Sebelumnya',
        amountIdr: 4500000,
        status: 'PAID',
        paymentMethod: 'Virtual Account BCA Enterprise',
        notes: 'Layanan RuangSync Enterprise — Akses Penuh Tanpa Batasan Fitur',
        issuedAt: lastMonth,
        dueAt: now,
        paidAt: new Date(lastMonth.getTime() + 3 * 86400_000),
      },
      {
        tenantId: tenant.id,
        invoiceNumber: `INV-${tenant.id}-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}-02`,
        billingPeriod: 'Periode Bulanan Berjalan',
        amountIdr: 4500000,
        status: 'ISSUED',
        paymentMethod: 'Virtual Account Enterprise',
        notes: 'Layanan RuangSync Enterprise — Standar Tunggal Enterprise',
        issuedAt: now,
        dueAt: nextDue,
      },
    ]);

    if (params.seedSampleData) {
      const insertedRooms = await db
        .insert(rooms)
        .values([
          {
            tenantId: tenant.id,
            categoryId: insertedCategories[0].id,
            code: 'MR-01',
            name: 'Garuda Executive Boardroom',
            building: 'Menara Sudirman',
            floor: 'Lantai 18',
            capacity: 16,
            description:
              'Ruang rapat utama eksekutif dengan meja walnut 16 kursi, display 4K 85 inci, dan akustik peredam suara.',
            photoUrl: ROOM_PHOTOS.boardroom,
            status: 'ACTIVE',
            requiresApproval: true,
            displayPrivacy: 'FULL',
            operatingStart: '08:00',
            operatingEnd: '18:00',
            usageNotes: 'Wajib persetujuan Approver minimal 1 jam sebelum rapat dimulai.',
          },
          {
            tenantId: tenant.id,
            categoryId: insertedCategories[1].id,
            code: 'MR-02',
            name: 'Cendrawasih Collab Studio',
            building: 'Menara Sudirman',
            floor: 'Lantai 12',
            capacity: 8,
            description:
              'Ruang kolaborasi tim produk & engineering lengkap dengan video conference bar dan glass whiteboard.',
            photoUrl: ROOM_PHOTOS.collab,
            status: 'ACTIVE',
            requiresApproval: false,
            displayPrivacy: 'FULL',
            operatingStart: '08:00',
            operatingEnd: '18:00',
            usageNotes: 'Tersedia booking instan via aplikasi web maupun layar touchscreen depan ruang.',
          },
          {
            tenantId: tenant.id,
            categoryId: insertedCategories[2].id,
            code: 'MR-03',
            name: 'Bromo Huddle Pod',
            building: 'Menara Sudirman',
            floor: 'Lantai 12',
            capacity: 4,
            description: 'Ruang diskusi cepat 1-on-1 atau wawancara dengan mode privasi judul rapat di layar display.',
            photoUrl: ROOM_PHOTOS.huddle,
            status: 'ACTIVE',
            requiresApproval: false,
            displayPrivacy: 'MASK_TITLE',
            operatingStart: '08:00',
            operatingEnd: '18:00',
            usageNotes: 'Mode privasi layar aktif: judul rapat disamarkan pada layar koridor.',
          },
          {
            tenantId: tenant.id,
            categoryId: insertedCategories[3].id,
            code: 'MR-04',
            name: 'Nusantara Townhall Auditorium',
            building: 'Menara Sudirman',
            floor: 'Lantai 3',
            capacity: 40,
            description: 'Auditorium presentasi dan pelatihan dengan proyektor laser serta tata suara terintegrasi.',
            photoUrl: ROOM_PHOTOS.townhall,
            status: 'ACTIVE',
            requiresApproval: true,
            displayPrivacy: 'FULL',
            operatingStart: '08:00',
            operatingEnd: '18:00',
            usageNotes: 'Koordinasikan kebutuhan AV tambahan dengan tim Facility Admin.',
          },
        ])
        .returning();

      // Link facilities
      const rfLinks = [
        { roomId: insertedRooms[0].id, facIdxs: [0, 1, 3, 4, 6] },
        { roomId: insertedRooms[1].id, facIdxs: [0, 1, 2, 3] },
        { roomId: insertedRooms[2].id, facIdxs: [0, 3] },
        { roomId: insertedRooms[3].id, facIdxs: [1, 3, 4, 5, 6] },
      ];
      for (const link of rfLinks) {
        for (const idx of link.facIdxs) {
          await db.insert(roomFacilities).values({
            tenantId: tenant.id,
            roomId: link.roomId,
            facilityId: insertedFacilities[idx].id,
          });
        }
      }

      // Create realistic live-relative bookings so Occupied, Upcoming, Pending Approval, and History all work right now!
      const nowMs = Date.now();
      const roundTo15 = (ms: number) => Math.floor(ms / (15 * 60_000)) * (15 * 60_000);
      const baseSlot = roundTo15(nowMs);

      const b1Start = new Date(baseSlot - 15 * 60_000);
      const b1End = new Date(baseSlot + 45 * 60_000);
      const b2Start = new Date(baseSlot + 15 * 60_000);
      const b2End = new Date(baseSlot + 75 * 60_000);
      const b3Start = new Date(baseSlot + 120 * 60_000);
      const b3End = new Date(baseSlot + 180 * 60_000);
      const b4Start = new Date(baseSlot - 180 * 60_000);
      const b4End = new Date(baseSlot - 120 * 60_000);
      const b5Start = new Date(baseSlot + 24 * 60 * 60_000);
      const b5End = new Date(baseSlot + 25.5 * 60 * 60_000);

      const seededBookings = await db
        .insert(bookings)
        .values([
          {
            tenantId: tenant.id,
            roomId: insertedRooms[0].id,
            userId: params.ownerUserId,
            bookingCode: `BK-EX-${tenant.id}01`,
            title: 'Evaluasi Kinerja Kuartal IV & Anggaran 2027',
            description: 'Tinjauan pencapaian KPI bisnis bersama jajaran direksi.',
            organizerName: params.ownerName,
            organizerEmail: params.ownerEmail,
            department: 'Executive Office',
            startTime: b1Start,
            endTime: b1End,
            attendeeCount: 12,
            attendeesJson: JSON.stringify(['Budi Santoso', 'Ratna Wijaya', 'Hendra Kusuma']),
            status: 'CONFIRMED',
            source: 'WEB',
            checkinPin: '4821',
          },
          {
            tenantId: tenant.id,
            roomId: insertedRooms[1].id,
            userId: params.ownerUserId,
            bookingCode: `BK-PR-${tenant.id}02`,
            title: 'Sprint Review Modul Integrasi Pembayaran',
            description: 'Demo hasil sprint dan validasi kesiapan rilis produksi.',
            organizerName: params.ownerName,
            organizerEmail: params.ownerEmail,
            department: 'Product & Engineering',
            startTime: b2Start,
            endTime: b2End,
            attendeeCount: 6,
            attendeesJson: JSON.stringify(['Rina Marlina', 'Dimas Pratama']),
            status: 'CONFIRMED',
            source: 'WEB',
            checkinPin: '7319',
          },
          {
            tenantId: tenant.id,
            roomId: insertedRooms[0].id,
            userId: params.ownerUserId,
            bookingCode: `BK-AP-${tenant.id}03`,
            title: 'Presentasi Kemitraan Strategis Regional',
            description: 'Memerlukan persetujuan ruang boardroom eksekutif.',
            organizerName: 'Nadia Kartika',
            organizerEmail: 'nadia.kartika@nusantara.co.id',
            department: 'Business Development',
            startTime: b3Start,
            endTime: b3End,
            attendeeCount: 10,
            attendeesJson: JSON.stringify(['Nadia Kartika', 'Arif Rahman']),
            status: 'PENDING_APPROVAL',
            source: 'WEB',
            checkinPin: '5904',
          },
          {
            tenantId: tenant.id,
            roomId: insertedRooms[2].id,
            userId: params.ownerUserId,
            bookingCode: `BK-HR-${tenant.id}04`,
            title: 'Wawancara Final Lead Infrastructure Engineer',
            description: 'Sesi wawancara teknis kandidat senior.',
            organizerName: 'Siti Rahmawati',
            organizerEmail: 'siti.rahmawati@nusantara.co.id',
            department: 'People Operations',
            startTime: b4Start,
            endTime: b4End,
            attendeeCount: 3,
            attendeesJson: JSON.stringify(['Siti Rahmawati', 'Andi Saputra']),
            status: 'COMPLETED',
            source: 'WEB',
            checkinPin: '2048',
          },
          {
            tenantId: tenant.id,
            roomId: insertedRooms[3].id,
            userId: params.ownerUserId,
            bookingCode: `BK-TH-${tenant.id}05`,
            title: 'Townhall Perusahaan & Peluncuran Roadmap 2027',
            description: 'Sesi pemaparan target tahunan untuk seluruh karyawan.',
            organizerName: params.ownerName,
            organizerEmail: params.ownerEmail,
            department: 'Corporate Communications',
            startTime: b5Start,
            endTime: b5End,
            attendeeCount: 36,
            attendeesJson: JSON.stringify(['Seluruh Divisi Jakarta']),
            status: 'PENDING_APPROVAL',
            source: 'WEB',
            checkinPin: '8812',
          },
        ])
        .returning();

      // Mark completed booking checkin
      await db.insert(bookingCheckins).values({
        tenantId: tenant.id,
        bookingId: seededBookings[3].id,
        checkedInByUserId: params.ownerUserId,
        checkedInByName: 'Siti Rahmawati',
        method: 'TOUCHSCREEN',
        checkInAt: b4Start,
        checkOutAt: b4End,
      });

      // Scheduled maintenance for Auditorium tomorrow afternoon
      const maintStart = new Date(baseSlot + 28 * 60 * 60_000);
      const maintEnd = new Date(baseSlot + 30 * 60 * 60_000);
      await db.insert(roomMaintenance).values({
        tenantId: tenant.id,
        roomId: insertedRooms[3].id,
        reason: 'Kalibrasi proyektor laser & pengecekan mikrofon wireless',
        picName: 'Teguh Prasetyo (Facility Eng)',
        startTime: maintStart,
        endTime: maintEnd,
        status: 'SCHEDULED',
        createdByUserId: params.ownerUserId,
      });

      // Welcome & approval notification
      await db.insert(notifications).values([
        {
          tenantId: tenant.id,
          userId: params.ownerUserId,
          type: 'APPROVAL_REQUEST',
          title: 'Permintaan Persetujuan Booking Baru',
          message: 'Nadia Kartika mengajukan booking Garuda Executive Boardroom (BK-AP).',
          isRead: false,
          deliveryChannel: 'IN_APP',
          deliveryStatus: 'SENT',
          relatedEntityType: 'booking',
          relatedEntityId: String(seededBookings[2].id),
        },
        {
          tenantId: tenant.id,
          userId: params.ownerUserId,
          type: 'WORKSPACE_READY',
          title: 'Workspace Enterprise Aktif',
          message: `Workspace ${params.companyName} telah dikonfigurasi dengan 4 ruang rapat dan real-time sync.`,
          isRead: false,
          deliveryChannel: 'IN_APP',
          deliveryStatus: 'SENT',
          relatedEntityType: 'tenant',
          relatedEntityId: String(tenant.id),
        },
      ]);
    }

    await writeAuditLog({
      tenantId: tenant.id,
      actorUserId: params.ownerUserId,
      actorEmail: params.ownerEmail,
      action: 'TENANT_PROVISIONED',
      entityType: 'tenant',
      entityId: tenant.id,
      metadata: { companyName: params.companyName, slug: params.slug, serviceTier: 'ENTERPRISE' },
    });

    return tenant;
  } catch (error) {
    console.error('Failed to provision tenant workspace:', error);
    throw new Error('Gagal membuat workspace perusahaan. Pastikan slug perusahaan belum digunakan.', {
      cause: error,
    });
  }
}

export async function getTenantRoomsWithLiveState(tenantId: number): Promise<RoomDTO[]> {
  try {
    const [allRooms, allCats, allFacs, allRoomFacs, activeBookings, activeMaints] = await Promise.all([
      db.select().from(rooms).where(eq(rooms.tenantId, tenantId)).orderBy(asc(rooms.code)),
      db.select().from(roomCategories).where(eq(roomCategories.tenantId, tenantId)),
      db.select().from(facilities).where(eq(facilities.tenantId, tenantId)),
      db.select().from(roomFacilities).where(eq(roomFacilities.tenantId, tenantId)),
      db
        .select()
        .from(bookings)
        .where(
          and(
            eq(bookings.tenantId, tenantId),
            inArray(bookings.status, ['CONFIRMED', 'PENDING_APPROVAL']),
            gt(bookings.endTime, new Date(Date.now() - 5 * 60_000))
          )
        )
        .orderBy(asc(bookings.startTime)),
      db
        .select()
        .from(roomMaintenance)
        .where(
          and(
            eq(roomMaintenance.tenantId, tenantId),
            inArray(roomMaintenance.status, ['SCHEDULED', 'IN_PROGRESS']),
            gt(roomMaintenance.endTime, new Date())
          )
        ),
    ]);

    const catMap = new Map(allCats.map((c) => [c.id, c.name]));
    const facMap = new Map(allFacs.map((f) => [f.id, f]));
    const now = new Date();
    const upcomingThreshold = new Date(now.getTime() + 30 * 60_000);

    return allRooms.map((r) => {
      const rFacs = allRoomFacs
        .filter((rf) => rf.roomId === r.id)
        .map((rf) => facMap.get(rf.facilityId))
        .filter((f): f is NonNullable<typeof f> => Boolean(f))
        .map((f) => ({
          id: f.id,
          tenantId: f.tenantId,
          name: f.name,
          iconKey: f.iconKey,
          conditionStatus: f.conditionStatus as 'GOOD' | 'NEEDS_CHECK' | 'OUT_OF_ORDER',
        }));

      const roomBookings = activeBookings.filter((b) => b.roomId === r.id && b.status === 'CONFIRMED');
      const currentB = roomBookings.find((b) => b.startTime <= now && b.endTime > now) || null;
      const nextB = roomBookings.find((b) => b.startTime > now) || null;
      const currentMaint = activeMaints.find(
        (m) => m.roomId === r.id && m.startTime <= now && m.endTime > now
      );

      let liveState: RoomLiveState = 'AVAILABLE';
      if (r.status === 'INACTIVE') {
        liveState = 'INACTIVE';
      } else if (r.status === 'MAINTENANCE' || currentMaint) {
        liveState = 'MAINTENANCE';
      } else if (currentB) {
        liveState = 'OCCUPIED';
      } else if (nextB && nextB.startTime <= upcomingThreshold) {
        liveState = 'UPCOMING';
      }

      const mapSummary = (b: typeof currentB): BookingSummaryDTO | null => {
        if (!b) return null;
        return {
          id: b.id,
          bookingCode: b.bookingCode,
          roomId: b.roomId,
          roomCode: r.code,
          roomName: r.name,
          title: b.title,
          description: b.description,
          organizerName: b.organizerName,
          organizerEmail: b.organizerEmail,
          department: b.department,
          startTime: b.startTime.toISOString(),
          endTime: b.endTime.toISOString(),
          attendeeCount: b.attendeeCount,
          attendees: safeParseJsonArray(b.attendeesJson),
          status: b.status as BookingStatus,
          source: b.source as 'WEB' | 'DISPLAY',
          checkinPin: b.checkinPin,
          cancellationReason: b.cancellationReason,
          createdAt: b.createdAt.toISOString(),
        };
      };

      return {
        id: r.id,
        tenantId: r.tenantId,
        categoryId: r.categoryId,
        categoryName: r.categoryId ? catMap.get(r.categoryId) || 'Umum' : 'Umum',
        code: r.code,
        name: r.name,
        building: r.building,
        floor: r.floor,
        capacity: r.capacity,
        description: r.description,
        photoUrl: r.photoUrl,
        status: r.status as 'ACTIVE' | 'INACTIVE' | 'MAINTENANCE',
        requiresApproval: r.requiresApproval,
        displayPrivacy: r.displayPrivacy as DisplayPrivacy,
        operatingStart: r.operatingStart,
        operatingEnd: r.operatingEnd,
        usageNotes: r.usageNotes,
        facilities: rFacs,
        liveState,
        currentBooking: mapSummary(currentB),
        nextBooking: mapSummary(nextB),
      };
    });
  } catch (error) {
    console.error('Failed to query tenant rooms:', error);
    throw new Error('Gagal memuat daftar ruang rapat.', { cause: error });
  }
}

export function safeParseJsonArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export async function createBookingTransactional(params: {
  tenantId: number;
  roomId: number;
  userId: number | null;
  organizerName: string;
  organizerEmail: string;
  department: string;
  title: string;
  description: string;
  startTime: Date;
  endTime: Date;
  attendeeCount: number;
  attendees: string[];
  source: 'WEB' | 'DISPLAY';
}) {
  if (params.startTime >= params.endTime) {
    throw new Error('Waktu mulai rapat harus lebih awal daripada waktu selesai.');
  }

  const durationMin = Math.round((params.endTime.getTime() - params.startTime.getTime()) / 60_000);
  if (durationMin < 15) {
    throw new Error('Durasi rapat minimal 15 menit.');
  }

  try {
    const result = await db.transaction(async (tx) => {
      // Lock the room row for update to strictly prevent concurrent double-booking race conditions
      const [room] = await tx
        .select()
        .from(rooms)
        .where(and(eq(rooms.id, params.roomId), eq(rooms.tenantId, params.tenantId)))
        .for('update');

      if (!room) {
        throw new Error('Ruang rapat tidak ditemukan pada workspace ini.');
      }

      if (room.status !== 'ACTIVE') {
        throw new Error(
          room.status === 'MAINTENANCE'
            ? 'Ruang rapat sedang dalam status pemeliharaan (Maintenance) dan tidak dapat dipesan.'
            : 'Ruang rapat tidak aktif dan tidak dapat dipesan.'
        );
      }

      if (params.attendeeCount > room.capacity) {
        throw new Error(
          `Jumlah peserta (${params.attendeeCount}) melebihi kapasitas maksimal ruangan (${room.capacity} orang).`
        );
      }

      const [settings] = await tx
        .select()
        .from(tenantSettings)
        .where(eq(tenantSettings.tenantId, params.tenantId))
        .limit(1);

      const maxDuration = settings?.maxBookingDurationMin ?? 240;
      if (durationMin > maxDuration) {
        throw new Error(`Durasi booking melebihi batas kebijakan perusahaan (${maxDuration} menit).`);
      }

      // Check overlapping maintenance schedules
      const overlappingMaint = await tx
        .select()
        .from(roomMaintenance)
        .where(
          and(
            eq(roomMaintenance.tenantId, params.tenantId),
            eq(roomMaintenance.roomId, params.roomId),
            inArray(roomMaintenance.status, ['SCHEDULED', 'IN_PROGRESS']),
            lt(roomMaintenance.startTime, params.endTime),
            gt(roomMaintenance.endTime, params.startTime)
          )
        )
        .limit(1);

      if (overlappingMaint.length > 0) {
        throw new Error(
          `Slot waktu bertabrakan dengan jadwal pemeliharaan ruangan: "${overlappingMaint[0].reason}".`
        );
      }

      // Check overlapping blocking bookings
      const blockingStatuses =
        settings?.holdSlotWhilePending !== false
          ? ['CONFIRMED', 'PENDING_APPROVAL']
          : ['CONFIRMED'];

      const overlappingBookings = await tx
        .select()
        .from(bookings)
        .where(
          and(
            eq(bookings.tenantId, params.tenantId),
            eq(bookings.roomId, params.roomId),
            inArray(bookings.status, blockingStatuses),
            lt(bookings.startTime, params.endTime),
            gt(bookings.endTime, params.startTime)
          )
        )
        .limit(1);

      if (overlappingBookings.length > 0) {
        throw new Error(
          `Benturan jadwal terdeteksi pada ${room.name}. Slot sudah dipesan (${overlappingBookings[0].bookingCode}).`
        );
      }

      const needsApproval = room.requiresApproval || Boolean(settings?.requireApprovalDefault);
      const initialStatus: BookingStatus = needsApproval ? 'PENDING_APPROVAL' : 'CONFIRMED';

      const [created] = await tx
        .insert(bookings)
        .values({
          tenantId: params.tenantId,
          roomId: params.roomId,
          userId: params.userId,
          bookingCode: generateBookingCode(),
          title: params.title,
          description: params.description,
          organizerName: params.organizerName,
          organizerEmail: params.organizerEmail,
          department: params.department || 'General',
          startTime: params.startTime,
          endTime: params.endTime,
          attendeeCount: params.attendeeCount,
          attendeesJson: JSON.stringify(params.attendees),
          status: initialStatus,
          source: params.source,
          checkinPin: generatePin(),
        })
        .returning();

      return { booking: created, room, needsApproval };
    });

    await writeAuditLog({
      tenantId: params.tenantId,
      actorUserId: params.userId,
      actorEmail: params.organizerEmail,
      action: params.source === 'DISPLAY' ? 'DISPLAY_BOOKING_CREATED' : 'BOOKING_CREATED',
      entityType: 'booking',
      entityId: result.booking.id,
      metadata: {
        bookingCode: result.booking.bookingCode,
        roomCode: result.room.code,
        status: result.booking.status,
        source: params.source,
      },
    });

    await createNotification({
      tenantId: params.tenantId,
      userId: params.userId,
      type: result.needsApproval ? 'APPROVAL_PENDING' : 'BOOKING_CONFIRMED',
      title: result.needsApproval ? 'Booking Menunggu Persetujuan' : 'Booking Ruangan Terkonfirmasi',
      message: `${result.room.name} (${result.booking.bookingCode}) — ${params.title}.`,
      relatedEntityType: 'booking',
      relatedEntityId: result.booking.id,
    });

    broadcastTenantEvent(params.tenantId, {
      type: 'booking:changed',
      roomId: params.roomId,
      entityId: result.booking.id,
    });

    return result.booking;
  } catch (error: unknown) {
    if (error instanceof Error && !('code' in error)) {
      throw error;
    }
    console.error('Booking transaction failed:', error);
    throw new Error('Gagal menyimpan booking ruangan. Silakan coba lagi.', { cause: error });
  }
}

export async function buildDisplayPayload(tenantId: number, roomId: number): Promise<DisplayStatePayload> {
  try {
    const [[tenant], [settings], [room]] = await Promise.all([
      db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1),
      db.select().from(tenantSettings).where(eq(tenantSettings.tenantId, tenantId)).limit(1),
      db
        .select()
        .from(rooms)
        .where(and(eq(rooms.id, roomId), eq(rooms.tenantId, tenantId)))
        .limit(1),
    ]);

    if (!tenant || !room) {
      throw new Error('Ruang rapat untuk perangkat display tidak ditemukan.');
    }

    const now = new Date();
    const startOfDay = new Date(now);
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(now);
    endOfDay.setHours(23, 59, 59, 999);

    const [dayBookings, activeMaints] = await Promise.all([
      db
        .select({
          booking: bookings,
          checkin: bookingCheckins,
        })
        .from(bookings)
        .leftJoin(bookingCheckins, eq(bookingCheckins.bookingId, bookings.id))
        .where(
          and(
            eq(bookings.tenantId, tenantId),
            eq(bookings.roomId, roomId),
            inArray(bookings.status, ['CONFIRMED', 'PENDING_APPROVAL', 'COMPLETED']),
            gte(bookings.endTime, startOfDay),
            lte(bookings.startTime, endOfDay)
          )
        )
        .orderBy(asc(bookings.startTime)),
      db
        .select()
        .from(roomMaintenance)
        .where(
          and(
            eq(roomMaintenance.tenantId, tenantId),
            eq(roomMaintenance.roomId, roomId),
            inArray(roomMaintenance.status, ['SCHEDULED', 'IN_PROGRESS']),
            lte(roomMaintenance.startTime, now),
            gt(roomMaintenance.endTime, now)
          )
        )
        .limit(1),
    ]);

    const effectivePrivacy: 'FULL' | 'MASK_TITLE' | 'MASK_ALL' =
      room.displayPrivacy === 'INHERIT'
        ? ((settings?.defaultDisplayPrivacy as 'FULL' | 'MASK_TITLE' | 'MASK_ALL') || 'FULL')
        : (room.displayPrivacy as 'FULL' | 'MASK_TITLE' | 'MASK_ALL');

    const beforeMin = settings?.checkinWindowBeforeMin ?? 15;
    const afterMin = settings?.checkinWindowAfterMin ?? 15;

    const maskTitle = (title: string) => {
      if (effectivePrivacy === 'FULL') return title;
      if (effectivePrivacy === 'MASK_TITLE') return 'Rapat Terjadwal (Privat)';
      return 'Ruangan Dipesan';
    };

    const maskOrganizer = (name: string, department: string) => {
      if (effectivePrivacy === 'FULL') return name;
      if (effectivePrivacy === 'MASK_TITLE') return department || 'Internal';
      return 'Privat';
    };

    const canCheckInBooking = (b: typeof bookings.$inferSelect, checkedIn: boolean) => {
      if (checkedIn || b.status !== 'CONFIRMED') return false;
      const windowStart = new Date(b.startTime.getTime() - beforeMin * 60_000);
      const windowEnd = new Date(b.startTime.getTime() + afterMin * 60_000);
      return now >= windowStart && now <= new Date(Math.max(windowEnd.getTime(), b.endTime.getTime()));
    };

    const confirmedOnly = dayBookings.filter((row) => row.booking.status === 'CONFIRMED');
    const currentRow = confirmedOnly.find((row) => row.booking.startTime <= now && row.booking.endTime > now) || null;
    let nextRow = confirmedOnly.find((row) => row.booking.startTime > now) || null;

    // Jika tidak ada lagi rapat hari ini, cari jadwal terkonfirmasi terdekat berikutnya (besok/mendatang)
    if (!nextRow) {
      const futureRows = await db
        .select({
          booking: bookings,
          checkin: bookingCheckins,
        })
        .from(bookings)
        .leftJoin(bookingCheckins, eq(bookingCheckins.bookingId, bookings.id))
        .where(
          and(
            eq(bookings.tenantId, tenantId),
            eq(bookings.roomId, roomId),
            eq(bookings.status, 'CONFIRMED'),
            gt(bookings.startTime, now)
          )
        )
        .orderBy(asc(bookings.startTime))
        .limit(1);
      if (futureRows.length > 0) {
        nextRow = futureRows[0];
      }
    }

    const upcomingThreshold = new Date(now.getTime() + 30 * 60_000);
    const activeMaint = activeMaints[0] || null;

    let liveState: RoomLiveState = 'AVAILABLE';
    if (room.status === 'INACTIVE') {
      liveState = 'INACTIVE';
    } else if (room.status === 'MAINTENANCE' || activeMaint) {
      liveState = 'MAINTENANCE';
    } else if (currentRow) {
      liveState = 'OCCUPIED';
    } else if (nextRow && nextRow.booking.startTime <= upcomingThreshold) {
      liveState = 'UPCOMING';
    }

    const formatRow = (row: (typeof dayBookings)[number] | null) => {
      if (!row) return null;
      const checkedIn = Boolean(row.checkin);
      return {
        id: row.booking.id,
        bookingCode: row.booking.bookingCode,
        title: maskTitle(row.booking.title),
        organizerLabel: maskOrganizer(row.booking.organizerName, row.booking.department),
        startTime: row.booking.startTime.toISOString(),
        endTime: row.booking.endTime.toISOString(),
        status: row.booking.status as BookingStatus,
        checkedIn,
        canCheckIn: canCheckInBooking(row.booking, checkedIn),
      };
    };

    return {
      tenantName: tenant.name,
      timezone: settings?.timezone || 'Asia/Jakarta',
      serverTime: now.toISOString(),
      qrCheckinEnabled: settings?.qrCheckinEnabled ?? true,
      checkinWindowBeforeMin: beforeMin,
      checkinWindowAfterMin: afterMin,
      privacyMode: effectivePrivacy,
      room: {
        id: room.id,
        code: room.code,
        name: room.name,
        building: room.building,
        floor: room.floor,
        capacity: room.capacity,
        status: room.status as 'ACTIVE' | 'INACTIVE' | 'MAINTENANCE',
        requiresApproval: room.requiresApproval,
        operatingStart: room.operatingStart,
        operatingEnd: room.operatingEnd,
      },
      liveState,
      activeMaintenance: activeMaint
        ? {
            reason: activeMaint.reason,
            picName: activeMaint.picName,
            startTime: activeMaint.startTime.toISOString(),
            endTime: activeMaint.endTime.toISOString(),
          }
        : null,
      currentBooking: formatRow(currentRow),
      nextBooking: formatRow(nextRow),
      todaySchedule: dayBookings
        .filter((r) => r.booking.status === 'CONFIRMED' || r.booking.status === 'PENDING_APPROVAL')
        .map((r) => ({
          id: r.booking.id,
          bookingCode: r.booking.bookingCode,
          title:
            r.booking.status === 'PENDING_APPROVAL'
              ? `${maskTitle(r.booking.title)} (Menunggu Persetujuan)`
              : maskTitle(r.booking.title),
          organizerLabel: maskOrganizer(r.booking.organizerName, r.booking.department),
          startTime: r.booking.startTime.toISOString(),
          endTime: r.booking.endTime.toISOString(),
          status: r.booking.status as BookingStatus,
          checkedIn: Boolean(r.checkin),
        })),
    };
  } catch (error) {
    console.error('Failed to build display payload:', error);
    throw new Error('Gagal memuat informasi layar ruang rapat.', { cause: error });
  }
}

export async function listBookingsDetailed(tenantId: number, filters?: { roomId?: number; status?: string }) {
  try {
    const conditions = [eq(bookings.tenantId, tenantId)];
    if (filters?.roomId) {
      conditions.push(eq(bookings.roomId, filters.roomId));
    }
    if (filters?.status && filters.status !== 'ALL') {
      conditions.push(eq(bookings.status, filters.status));
    }

    const rows = await db
      .select({
        booking: bookings,
        roomCode: rooms.code,
        roomName: rooms.name,
        checkin: bookingCheckins,
      })
      .from(bookings)
      .innerJoin(rooms, eq(bookings.roomId, rooms.id))
      .leftJoin(bookingCheckins, eq(bookingCheckins.bookingId, bookings.id))
      .where(and(...conditions))
      .orderBy(desc(bookings.startTime))
      .limit(200);

    const bookingIds = rows.map((r) => r.booking.id);
    const approvals =
      bookingIds.length > 0
        ? await db
            .select()
            .from(bookingApprovals)
            .where(and(eq(bookingApprovals.tenantId, tenantId), inArray(bookingApprovals.bookingId, bookingIds)))
            .orderBy(desc(bookingApprovals.decidedAt))
        : [];

    const approvalMap = new Map<number, typeof approvals>();
    for (const a of approvals) {
      const list = approvalMap.get(a.bookingId) || [];
      list.push(a);
      approvalMap.set(a.bookingId, list);
    }

    return rows.map((r): BookingSummaryDTO => ({
      id: r.booking.id,
      bookingCode: r.booking.bookingCode,
      roomId: r.booking.roomId,
      roomCode: r.roomCode,
      roomName: r.roomName,
      title: r.booking.title,
      description: r.booking.description,
      organizerName: r.booking.organizerName,
      organizerEmail: r.booking.organizerEmail,
      department: r.booking.department,
      startTime: r.booking.startTime.toISOString(),
      endTime: r.booking.endTime.toISOString(),
      attendeeCount: r.booking.attendeeCount,
      attendees: safeParseJsonArray(r.booking.attendeesJson),
      status: r.booking.status as BookingStatus,
      source: r.booking.source as 'WEB' | 'DISPLAY',
      checkinPin: r.booking.checkinPin,
      cancellationReason: r.booking.cancellationReason,
      checkedInAt: r.checkin?.checkInAt ? r.checkin.checkInAt.toISOString() : null,
      checkedOutAt: r.checkin?.checkOutAt ? r.checkin.checkOutAt.toISOString() : null,
      checkinMethod: r.checkin?.method ?? null,
      approvalHistory: (approvalMap.get(r.booking.id) || []).map((a) => ({
        id: a.id,
        approverName: a.approverName,
        decision: a.decision as 'APPROVED' | 'REJECTED',
        reason: a.reason,
        decidedAt: a.decidedAt.toISOString(),
      })),
      createdAt: r.booking.createdAt.toISOString(),
    }));
  } catch (error) {
    console.error('Failed to list bookings:', error);
    throw new Error('Gagal memuat data booking.', { cause: error });
  }
}

export async function validateAndPerformCheckin(params: {
  tenantId: number;
  bookingId: number;
  actorUserId: number | null;
  actorName: string;
  actorEmail: string;
  method: 'WEB' | 'TOUCHSCREEN' | 'QR';
  expectedRoomId?: number;
  pin?: string;
}) {
  try {
    const [booking] = await db
      .select()
      .from(bookings)
      .where(and(eq(bookings.id, params.bookingId), eq(bookings.tenantId, params.tenantId)))
      .limit(1);

    if (!booking) {
      throw new Error('Booking tidak ditemukan pada workspace ini.');
    }

    if (params.expectedRoomId !== undefined && booking.roomId !== params.expectedRoomId) {
      throw new Error('Booking ini tidak terdaftar untuk ruang rapat pada layar ini.');
    }

    if (booking.status !== 'CONFIRMED') {
      throw new Error(`Check-in hanya berlaku untuk booking berstatus CONFIRMED (saat ini: ${booking.status}).`);
    }

    if (params.method === 'TOUCHSCREEN' && params.pin && params.pin.trim() !== booking.checkinPin) {
      throw new Error('PIN check-in tidak sesuai dengan kode booking.');
    }

    const [settings] = await db
      .select()
      .from(tenantSettings)
      .where(eq(tenantSettings.tenantId, params.tenantId))
      .limit(1);

    const beforeMin = settings?.checkinWindowBeforeMin ?? 15;
    const now = new Date();
    const earliest = new Date(booking.startTime.getTime() - beforeMin * 60_000);
    if (now < earliest) {
      throw new Error(
        `Jendela check-in belum dibuka. Check-in dibuka ${beforeMin} menit sebelum jadwal rapat.`
      );
    }
    if (now > booking.endTime) {
      throw new Error('Waktu rapat sudah berakhir.');
    }

    const existing = await db
      .select()
      .from(bookingCheckins)
      .where(eq(bookingCheckins.bookingId, booking.id))
      .limit(1);

    if (existing.length > 0) {
      return existing[0];
    }

    const [checkin] = await db
      .insert(bookingCheckins)
      .values({
        tenantId: params.tenantId,
        bookingId: booking.id,
        checkedInByUserId: params.actorUserId,
        checkedInByName: params.actorName,
        method: params.method,
        checkInAt: now,
      })
      .returning();

    await writeAuditLog({
      tenantId: params.tenantId,
      actorUserId: params.actorUserId,
      actorEmail: params.actorEmail,
      action: params.method === 'TOUCHSCREEN' ? 'DISPLAY_CHECKIN' : 'BOOKING_CHECKIN',
      entityType: 'booking',
      entityId: booking.id,
      metadata: { bookingCode: booking.bookingCode, method: params.method },
    });

    broadcastTenantEvent(params.tenantId, {
      type: 'booking:changed',
      roomId: booking.roomId,
      entityId: booking.id,
    });

    return checkin;
  } catch (error: unknown) {
    if (error instanceof Error && !('code' in error)) {
      throw error;
    }
    console.error('Check-in failed:', error);
    throw new Error('Gagal memproses check-in.', { cause: error });
  }
}

export async function runAutoNoShowSweep(tenantId: number) {
  try {
    const [settings] = await db
      .select()
      .from(tenantSettings)
      .where(eq(tenantSettings.tenantId, tenantId))
      .limit(1);
    if (!settings?.autoNoshowEnabled) return 0;

    const cutoff = new Date(Date.now() - settings.checkinWindowAfterMin * 60_000);
    const candidates = await db
      .select({ booking: bookings, checkinId: bookingCheckins.id })
      .from(bookings)
      .leftJoin(bookingCheckins, eq(bookingCheckins.bookingId, bookings.id))
      .where(
        and(
          eq(bookings.tenantId, tenantId),
          eq(bookings.status, 'CONFIRMED'),
          lt(bookings.startTime, cutoff),
          gt(bookings.endTime, new Date(Date.now() - 24 * 60 * 60_000))
        )
      );

    let updatedCount = 0;
    for (const c of candidates) {
      if (c.checkinId) continue;
      // Only mark no-show if it's not currently seeded within the past 20 minutes unless clearly past cutoff
      if (c.booking.endTime < new Date()) {
        await db
          .update(bookings)
          .set({ status: 'NO_SHOW', updatedAt: new Date() })
          .where(and(eq(bookings.id, c.booking.id), ne(bookings.status, 'NO_SHOW')));
        updatedCount += 1;
      }
    }
    return updatedCount;
  } catch {
    return 0;
  }
}
