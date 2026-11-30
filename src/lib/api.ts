import { auth } from './firebase';

let activeTenantIdMemory: number | null = null;

export function setActiveTenantId(id: number | null) {
  activeTenantIdMemory = id;
}

export function getActiveTenantId(): number | null {
  return activeTenantIdMemory;
}

export async function getFreshIdToken(): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Pengguna belum masuk.');
  }
  return user.getIdToken();
}

export async function apiFetch<T>(
  url: string,
  options: RequestInit & { tenantId?: number | null } = {}
): Promise<T> {
  const token = await getFreshIdToken();
  const headers = new Headers(options.headers || {});
  headers.set('Authorization', `Bearer ${token}`);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const tid = options.tenantId !== undefined ? options.tenantId : activeTenantIdMemory;
  if (tid !== null) {
    headers.set('X-Tenant-Id', String(tid));
  }

  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Permintaan gagal (${res.status})`);
  }
  return data as T;
}

export async function displayFetch<T>(
  url: string,
  deviceToken: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('X-Display-Token', deviceToken);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Permintaan layar gagal (${res.status})`);
  }
  return data as T;
}

export function formatTimeID(iso: string, timeZone = 'Asia/Jakarta'): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone,
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toTimeString().slice(0, 5);
  }
}

export function formatDateID(iso: string, timeZone = 'Asia/Jakarta'): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone,
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleDateString('id-ID');
  }
}

export function formatDateTimeID(iso: string, timeZone = 'Asia/Jakarta'): string {
  return `${formatDateID(iso, timeZone)}, ${formatTimeID(iso, timeZone)}`;
}

export function formatIdr(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const escapeCell = (val: string | number) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csvContent = [
    headers.map(escapeCell).join(','),
    ...rows.map((r) => r.map(escapeCell).join(',')),
  ].join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
