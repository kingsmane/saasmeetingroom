export type TenantStatus = 'ACTIVE' | 'GRACE_PERIOD' | 'SUSPENDED';

export type TenantRole =
  | 'TENANT_ADMIN'
  | 'FACILITY_ADMIN'
  | 'APPROVER'
  | 'EMPLOYEE'
  | 'REPORT_VIEWER';

export type RoomStatus = 'ACTIVE' | 'INACTIVE' | 'MAINTENANCE';

export type DisplayPrivacy = 'INHERIT' | 'FULL' | 'MASK_TITLE' | 'MASK_ALL';

export type BookingStatus =
  | 'PENDING_APPROVAL'
  | 'CONFIRMED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'COMPLETED'
  | 'NO_SHOW';

export type RoomLiveState = 'AVAILABLE' | 'UPCOMING' | 'OCCUPIED' | 'MAINTENANCE' | 'INACTIVE';

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  avatarUrl: string;
  isPlatformSuperAdmin: boolean;
}

export interface TenantMembership {
  tenantId: number;
  tenantName: string;
  tenantSlug: string;
  tenantStatus: TenantStatus;
  serviceTier: string;
  role: TenantRole;
  department: string;
  memberStatus: string;
}

export interface TenantSettingsDTO {
  id: number;
  tenantId: number;
  timezone: string;
  operatingStart: string;
  operatingEnd: string;
  workingDays: string;
  holidaysJson: string;
  maxBookingDurationMin: number;
  maxAdvanceDays: number;
  checkinWindowBeforeMin: number;
  checkinWindowAfterMin: number;
  autoNoshowEnabled: boolean;
  requireApprovalDefault: boolean;
  holdSlotWhilePending: boolean;
  defaultDisplayPrivacy: 'FULL' | 'MASK_TITLE' | 'MASK_ALL';
  qrCheckinEnabled: boolean;
}

export interface FacilityDTO {
  id: number;
  tenantId: number;
  name: string;
  iconKey: string;
  conditionStatus: 'GOOD' | 'NEEDS_CHECK' | 'OUT_OF_ORDER';
}

export interface RoomCategoryDTO {
  id: number;
  tenantId: number;
  name: string;
  description: string;
  requiresApprovalDefault: boolean;
}

export interface RoomDTO {
  id: number;
  tenantId: number;
  categoryId: number | null;
  categoryName: string;
  code: string;
  name: string;
  building: string;
  floor: string;
  capacity: number;
  description: string;
  photoUrl: string;
  status: RoomStatus;
  requiresApproval: boolean;
  displayPrivacy: DisplayPrivacy;
  operatingStart: string;
  operatingEnd: string;
  usageNotes: string;
  facilities: FacilityDTO[];
  liveState: RoomLiveState;
  currentBooking?: BookingSummaryDTO | null;
  nextBooking?: BookingSummaryDTO | null;
}

export interface BookingSummaryDTO {
  id: number;
  bookingCode: string;
  roomId: number;
  roomCode: string;
  roomName: string;
  title: string;
  description: string;
  organizerName: string;
  organizerEmail: string;
  department: string;
  startTime: string;
  endTime: string;
  attendeeCount: number;
  attendees: string[];
  status: BookingStatus;
  source: 'WEB' | 'DISPLAY';
  checkinPin?: string;
  cancellationReason: string;
  checkedInAt?: string | null;
  checkedOutAt?: string | null;
  checkinMethod?: string | null;
  approvalHistory?: Array<{
    id: number;
    approverName: string;
    decision: 'APPROVED' | 'REJECTED';
    reason: string;
    decidedAt: string;
  }>;
  createdAt: string;
}

export interface MaintenanceDTO {
  id: number;
  tenantId: number;
  roomId: number;
  roomCode: string;
  roomName: string;
  reason: string;
  picName: string;
  startTime: string;
  endTime: string;
  status: 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
  createdAt: string;
}

export interface DisplayDeviceDTO {
  id: number;
  tenantId: number;
  roomId: number;
  roomCode: string;
  roomName: string;
  deviceName: string;
  tokenPrefix: string;
  status: 'ACTIVE' | 'REVOKED';
  lastSeenAt: string | null;
  createdAt: string;
}

export interface NotificationDTO {
  id: number;
  type: string;
  title: string;
  message: string;
  isRead: boolean;
  deliveryChannel: string;
  deliveryStatus: string;
  relatedEntityType: string;
  relatedEntityId: string;
  createdAt: string;
}

export interface InvoiceDTO {
  id: number;
  tenantId: number;
  tenantName?: string;
  invoiceNumber: string;
  billingPeriod: string;
  amountIdr: number;
  status: 'DRAFT' | 'ISSUED' | 'PAID' | 'OVERDUE' | 'VOID';
  paymentMethod: string;
  notes: string;
  issuedAt: string;
  dueAt: string;
  paidAt: string | null;
}

export interface AuditLogDTO {
  id: number;
  tenantId: number | null;
  actorEmail: string;
  action: string;
  entityType: string;
  entityId: string;
  metadataJson: string;
  createdAt: string;
}

export interface DisplayStatePayload {
  tenantName: string;
  timezone: string;
  serverTime: string;
  qrCheckinEnabled: boolean;
  checkinWindowBeforeMin: number;
  checkinWindowAfterMin: number;
  privacyMode: 'FULL' | 'MASK_TITLE' | 'MASK_ALL';
  room: {
    id: number;
    code: string;
    name: string;
    building: string;
    floor: string;
    capacity: number;
    status: RoomStatus;
    requiresApproval: boolean;
    operatingStart: string;
    operatingEnd: string;
  };
  liveState: RoomLiveState;
  activeMaintenance: {
    reason: string;
    picName: string;
    startTime: string;
    endTime: string;
  } | null;
  currentBooking: {
    id: number;
    bookingCode: string;
    title: string;
    organizerLabel: string;
    startTime: string;
    endTime: string;
    status: BookingStatus;
    checkedIn: boolean;
    canCheckIn: boolean;
  } | null;
  nextBooking: {
    id: number;
    bookingCode: string;
    title: string;
    organizerLabel: string;
    startTime: string;
    endTime: string;
    status: BookingStatus;
    checkedIn: boolean;
    canCheckIn: boolean;
  } | null;
  todaySchedule: Array<{
    id: number;
    bookingCode: string;
    title: string;
    organizerLabel: string;
    startTime: string;
    endTime: string;
    status: BookingStatus;
    checkedIn: boolean;
  }>;
}
