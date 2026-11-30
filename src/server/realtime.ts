import type { Server as HttpServer } from 'http';
import { WebSocket, WebSocketServer } from 'ws';
import { and, eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { roomDisplayDevices, tenantUsers, users } from '../db/schema.ts';
import { hashDeviceToken } from '../middleware/auth.ts';

interface ClientMeta {
  kind: 'tenant' | 'display';
  tenantId: number;
  roomId?: number;
  deviceId?: number;
}

const clients = new Map<WebSocket, ClientMeta>();

export function attachRealtimeServer(server: HttpServer) {
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString());

        if (msg.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong', ts: new Date().toISOString() }));
          return;
        }

        if (msg.type === 'subscribe:tenant' && typeof msg.token === 'string' && typeof msg.tenantId === 'number') {
          try {
            const decoded = await adminAuth.verifyIdToken(msg.token);
            const [user] = await db.select().from(users).where(eq(users.uid, decoded.uid)).limit(1);
            if (!user) return;

            let allowed = user.isPlatformSuperAdmin;
            if (!allowed) {
              const member = await db
                .select({ id: tenantUsers.id })
                .from(tenantUsers)
                .where(
                  and(
                    eq(tenantUsers.tenantId, msg.tenantId),
                    eq(tenantUsers.userId, user.id),
                    eq(tenantUsers.status, 'ACTIVE')
                  )
                )
                .limit(1);
              allowed = member.length > 0;
            }

            if (allowed) {
              clients.set(ws, { kind: 'tenant', tenantId: msg.tenantId });
              ws.send(JSON.stringify({ type: 'subscribed', channel: 'tenant', tenantId: msg.tenantId }));
            }
          } catch {
            ws.send(JSON.stringify({ type: 'error', message: 'Unauthorized WebSocket subscription' }));
          }
          return;
        }

        if (msg.type === 'subscribe:display' && typeof msg.deviceToken === 'string') {
          const tokenHash = hashDeviceToken(msg.deviceToken);
          const [device] = await db
            .select()
            .from(roomDisplayDevices)
            .where(and(eq(roomDisplayDevices.tokenHash, tokenHash), eq(roomDisplayDevices.status, 'ACTIVE')))
            .limit(1);

          if (device) {
            clients.set(ws, {
              kind: 'display',
              tenantId: device.tenantId,
              roomId: device.roomId,
              deviceId: device.id,
            });
            ws.send(
              JSON.stringify({
                type: 'subscribed',
                channel: 'display',
                roomId: device.roomId,
              })
            );
          } else {
            ws.send(JSON.stringify({ type: 'display:revoked' }));
          }
        }
      } catch {
        // Ignore malformed messages
      }
    });

    ws.on('close', () => {
      clients.delete(ws);
    });

    ws.on('error', () => {
      clients.delete(ws);
    });
  });

  return wss;
}

export function broadcastTenantEvent(
  tenantId: number,
  event: { type: string; roomId?: number; entityId?: number | string }
) {
  const payload = JSON.stringify({
    ...event,
    ts: new Date().toISOString(),
  });

  for (const [ws, meta] of clients.entries()) {
    if (ws.readyState !== WebSocket.OPEN) continue;
    if (meta.tenantId !== tenantId) continue;
    if (meta.kind === 'display') {
      if (event.roomId !== undefined && meta.roomId !== event.roomId) continue;
    }
    try {
      ws.send(payload);
    } catch {
      clients.delete(ws);
    }
  }
}

export function notifyDisplayRevoked(deviceId: number) {
  const payload = JSON.stringify({ type: 'display:revoked', ts: new Date().toISOString() });
  for (const [ws, meta] of clients.entries()) {
    if (meta.kind === 'display' && meta.deviceId === deviceId && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(payload);
      } catch {
        // ignore
      }
    }
  }
}
