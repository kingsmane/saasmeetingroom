import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// 10.1 SaaS & Tenant
export const tenants = pgTable('tenants', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  status: text('status').notNull().default('ACTIVE'), // ACTIVE | GRACE_PERIOD | SUSPENDED
  serviceTier: text('service_tier').notNull().default('ENTERPRISE'),
  address: text('address').notNull().default(''),
  billingContactName: text('billing_contact_name').notNull().default(''),
  billingContactEmail: text('billing_contact_email').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const tenantSettings = pgTable('tenant_settings', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => tenants.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  timezone: text('timezone').notNull().default('Asia/Jakarta'),
  operatingStart: text('operating_start').notNull().default('08:00'),
  operatingEnd: text('operating_end').notNull().default('18:00'),
  workingDays: text('working_days').notNull().default('1,2,3,4,5'),
  holidaysJson: text('holidays_json').notNull().default('[]'),
  maxBookingDurationMin: integer('max_booking_duration_min').notNull().default(240),
  maxAdvanceDays: integer('max_advance_days').notNull().default(30),
  checkinWindowBeforeMin: integer('checkin_window_before_min').notNull().default(15),
  checkinWindowAfterMin: integer('checkin_window_after_min').notNull().default(15),
  autoNoshowEnabled: boolean('auto_noshow_enabled').notNull().default(true),
  requireApprovalDefault: boolean('require_approval_default').notNull().default(false),
  holdSlotWhilePending: boolean('hold_slot_while_pending').notNull().default(true),
  defaultDisplayPrivacy: text('default_display_privacy').notNull().default('FULL'), // FULL | MASK_TITLE | MASK_ALL
  qrCheckinEnabled: boolean('qr_checkin_enabled').notNull().default(true),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// 10.2 Identity & RBAC
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull().default(''),
  fullName: text('full_name').notNull(),
  avatarUrl: text('avatar_url').notNull().default(''),
  isPlatformSuperAdmin: boolean('is_platform_super_admin').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const sessions = pgTable(
  'sessions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    userAgent: text('user_agent').notNull().default(''),
    ipAddress: text('ip_address').notNull().default(''),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('sessions_user_idx').on(table.userId)]
);

export const tenantUsers = pgTable(
  'tenant_users',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull().default('EMPLOYEE'), // TENANT_ADMIN | FACILITY_ADMIN | APPROVER | EMPLOYEE | REPORT_VIEWER
    department: text('department').notNull().default('General'),
    status: text('status').notNull().default('ACTIVE'), // ACTIVE | INACTIVE
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('tenant_users_tenant_user_idx').on(table.tenantId, table.userId),
    index('tenant_users_tenant_idx').on(table.tenantId),
  ]
);

export const tenantInvitations = pgTable(
  'tenant_invitations',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    email: text('email').notNull(),
    role: text('role').notNull().default('EMPLOYEE'),
    department: text('department').notNull().default('General'),
    status: text('status').notNull().default('PENDING'), // PENDING | ACCEPTED | REVOKED
    invitedByUserId: integer('invited_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('tenant_invitations_tenant_idx').on(table.tenantId)]
);

// 10.4 Meeting Room Business
export const roomCategories = pgTable(
  'room_categories',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    requiresApprovalDefault: boolean('requires_approval_default').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('room_categories_tenant_idx').on(table.tenantId)]
);

export const facilities = pgTable(
  'facilities',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    iconKey: text('icon_key').notNull().default('monitor'),
    conditionStatus: text('condition_status').notNull().default('GOOD'), // GOOD | NEEDS_CHECK | OUT_OF_ORDER
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('facilities_tenant_idx').on(table.tenantId)]
);

export const rooms = pgTable(
  'rooms',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    categoryId: integer('category_id').references(() => roomCategories.id, { onDelete: 'set null' }),
    code: text('code').notNull(),
    name: text('name').notNull(),
    building: text('building').notNull().default('Gedung Utama'),
    floor: text('floor').notNull().default('Lantai 1'),
    capacity: integer('capacity').notNull().default(8),
    description: text('description').notNull().default(''),
    photoUrl: text('photo_url').notNull().default(''),
    status: text('status').notNull().default('ACTIVE'), // ACTIVE | INACTIVE | MAINTENANCE
    requiresApproval: boolean('requires_approval').notNull().default(false),
    displayPrivacy: text('display_privacy').notNull().default('INHERIT'), // INHERIT | FULL | MASK_TITLE | MASK_ALL
    operatingStart: text('operating_start').notNull().default('08:00'),
    operatingEnd: text('operating_end').notNull().default('18:00'),
    usageNotes: text('usage_notes').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('rooms_tenant_code_idx').on(table.tenantId, table.code),
    index('rooms_tenant_idx').on(table.tenantId),
  ]
);

export const roomFacilities = pgTable(
  'room_facilities',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    roomId: integer('room_id')
      .references(() => rooms.id, { onDelete: 'cascade' })
      .notNull(),
    facilityId: integer('facility_id')
      .references(() => facilities.id, { onDelete: 'cascade' })
      .notNull(),
  },
  (table) => [
    uniqueIndex('room_facilities_room_fac_idx').on(table.roomId, table.facilityId),
    index('room_facilities_tenant_idx').on(table.tenantId),
  ]
);

export const roomMaintenance = pgTable(
  'room_maintenance',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    roomId: integer('room_id')
      .references(() => rooms.id, { onDelete: 'cascade' })
      .notNull(),
    reason: text('reason').notNull(),
    picName: text('pic_name').notNull(),
    startTime: timestamp('start_time', { withTimezone: true }).notNull(),
    endTime: timestamp('end_time', { withTimezone: true }).notNull(),
    status: text('status').notNull().default('SCHEDULED'), // SCHEDULED | IN_PROGRESS | COMPLETED | CANCELLED
    createdByUserId: integer('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('room_maintenance_tenant_room_idx').on(table.tenantId, table.roomId)]
);

export const bookings = pgTable(
  'bookings',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    roomId: integer('room_id')
      .references(() => rooms.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    bookingCode: text('booking_code').notNull().unique(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    organizerName: text('organizer_name').notNull(),
    organizerEmail: text('organizer_email').notNull(),
    department: text('department').notNull().default('General'),
    startTime: timestamp('start_time', { withTimezone: true }).notNull(),
    endTime: timestamp('end_time', { withTimezone: true }).notNull(),
    attendeeCount: integer('attendee_count').notNull().default(2),
    attendeesJson: text('attendees_json').notNull().default('[]'),
    status: text('status').notNull().default('CONFIRMED'), // PENDING_APPROVAL | CONFIRMED | REJECTED | CANCELLED | COMPLETED | NO_SHOW
    source: text('source').notNull().default('WEB'), // WEB | DISPLAY
    checkinPin: text('checkin_pin').notNull().default('1234'),
    cancellationReason: text('cancellation_reason').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('bookings_tenant_room_time_idx').on(table.tenantId, table.roomId, table.startTime, table.endTime),
    index('bookings_tenant_status_idx').on(table.tenantId, table.status),
  ]
);

export const bookingApprovals = pgTable(
  'booking_approvals',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    bookingId: integer('booking_id')
      .references(() => bookings.id, { onDelete: 'cascade' })
      .notNull(),
    approverUserId: integer('approver_user_id').references(() => users.id, { onDelete: 'set null' }),
    approverName: text('approver_name').notNull(),
    decision: text('decision').notNull(), // APPROVED | REJECTED
    reason: text('reason').notNull().default(''),
    decidedAt: timestamp('decided_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('booking_approvals_tenant_booking_idx').on(table.tenantId, table.bookingId)]
);

export const bookingCheckins = pgTable(
  'booking_checkins',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    bookingId: integer('booking_id')
      .references(() => bookings.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    checkedInByUserId: integer('checked_in_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    checkedInByName: text('checked_in_by_name').notNull(),
    method: text('method').notNull().default('WEB'), // WEB | TOUCHSCREEN | QR
    checkInAt: timestamp('check_in_at', { withTimezone: true }).defaultNow().notNull(),
    checkOutAt: timestamp('check_out_at', { withTimezone: true }),
  },
  (table) => [index('booking_checkins_tenant_idx').on(table.tenantId)]
);

export const roomDisplayDevices = pgTable(
  'room_display_devices',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    roomId: integer('room_id')
      .references(() => rooms.id, { onDelete: 'cascade' })
      .notNull(),
    deviceName: text('device_name').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    tokenPrefix: text('token_prefix').notNull(),
    status: text('status').notNull().default('ACTIVE'), // ACTIVE | REVOKED
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
    pairedByUserId: integer('paired_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('room_display_devices_tenant_room_idx').on(table.tenantId, table.roomId)]
);

export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    isRead: boolean('is_read').notNull().default(false),
    deliveryChannel: text('delivery_channel').notNull().default('IN_APP'), // IN_APP | EMAIL
    deliveryStatus: text('delivery_status').notNull().default('SENT'), // SENT | FAILED | RETRIED
    relatedEntityType: text('related_entity_type').notNull().default(''),
    relatedEntityId: text('related_entity_id').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('notifications_tenant_user_idx').on(table.tenantId, table.userId)]
);

// 10.3 Enterprise Billing
export const invoices = pgTable(
  'invoices',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    invoiceNumber: text('invoice_number').notNull().unique(),
    billingPeriod: text('billing_period').notNull(),
    amountIdr: integer('amount_idr').notNull(),
    status: text('status').notNull().default('ISSUED'), // DRAFT | ISSUED | PAID | OVERDUE | VOID
    paymentMethod: text('payment_method').notNull().default('Virtual Account Enterprise'),
    notes: text('notes').notNull().default('Langganan RuangSync Enterprise'),
    issuedAt: timestamp('issued_at', { withTimezone: true }).defaultNow().notNull(),
    dueAt: timestamp('due_at', { withTimezone: true }).notNull(),
    paidAt: timestamp('paid_at', { withTimezone: true }),
  },
  (table) => [index('invoices_tenant_idx').on(table.tenantId)]
);

export const paymentWebhookEvents = pgTable('payment_webhook_events', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id').references(() => tenants.id, { onDelete: 'set null' }),
  invoiceId: integer('invoice_id').references(() => invoices.id, { onDelete: 'set null' }),
  eventId: text('event_id').notNull().unique(),
  eventType: text('event_type').notNull(),
  payloadJson: text('payload_json').notNull(),
  verified: boolean('verified').notNull().default(true),
  processedAt: timestamp('processed_at', { withTimezone: true }).defaultNow().notNull(),
});

// 10.4 Audit Log
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id').references(() => tenants.id, { onDelete: 'set null' }),
    actorUserId: integer('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    actorEmail: text('actor_email').notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull().default(''),
    metadataJson: text('metadata_json').notNull().default('{}'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('audit_logs_tenant_time_idx').on(table.tenantId, table.createdAt)]
);

// Relations
export const tenantsRelations = relations(tenants, ({ one, many }) => ({
  settings: one(tenantSettings, {
    fields: [tenants.id],
    references: [tenantSettings.tenantId],
  }),
  members: many(tenantUsers),
  rooms: many(rooms),
  bookings: many(bookings),
  invoices: many(invoices),
}));

export const roomsRelations = relations(rooms, ({ one, many }) => ({
  tenant: one(tenants, { fields: [rooms.tenantId], references: [tenants.id] }),
  category: one(roomCategories, { fields: [rooms.categoryId], references: [roomCategories.id] }),
  roomFacilities: many(roomFacilities),
  bookings: many(bookings),
  maintenances: many(roomMaintenance),
  displayDevices: many(roomDisplayDevices),
}));

export const bookingsRelations = relations(bookings, ({ one, many }) => ({
  tenant: one(tenants, { fields: [bookings.tenantId], references: [tenants.id] }),
  room: one(rooms, { fields: [bookings.roomId], references: [rooms.id] }),
  user: one(users, { fields: [bookings.userId], references: [users.id] }),
  approvals: many(bookingApprovals),
  checkin: one(bookingCheckins, {
    fields: [bookings.id],
    references: [bookingCheckins.bookingId],
  }),
}));
