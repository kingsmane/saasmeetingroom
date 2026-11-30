import { useEffect, useRef, useState } from 'react';
import { getFreshIdToken } from './api';

export type ConnectionState = 'connected' | 'reconnecting' | 'offline';

interface UseRealtimeOptions {
  mode: 'tenant' | 'display';
  tenantId?: number | null;
  deviceToken?: string | null;
  enabled: boolean;
  onEvent: (event: { type: string; roomId?: number; entityId?: number | string }) => void;
  fallbackIntervalMs?: number;
}

export function useRealtime({
  mode,
  tenantId,
  deviceToken,
  enabled,
  onEvent,
  fallbackIntervalMs = 20_000,
}: UseRealtimeOptions) {
  const [status, setStatus] = useState<ConnectionState>('reconnecting');
  const [lastSyncedAt, setLastSyncedAt] = useState<Date>(() => new Date());
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    if (!enabled) return;
    if (mode === 'tenant' && !tenantId) return;
    if (mode === 'display' && !deviceToken) return;

    let disposed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;
    let fallbackTimer: ReturnType<typeof setInterval> | null = null;
    let attempt = 0;

    const connect = async () => {
      if (disposed) return;
      try {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${protocol}//${window.location.host}/ws`;
        ws = new WebSocket(wsUrl);

        ws.onopen = async () => {
          if (disposed || !ws) return;
          attempt = 0;
          if (mode === 'tenant' && tenantId) {
            try {
              const token = await getFreshIdToken();
              ws.send(JSON.stringify({ type: 'subscribe:tenant', token, tenantId }));
            } catch {
              ws.close();
            }
          } else if (mode === 'display' && deviceToken) {
            ws.send(JSON.stringify({ type: 'subscribe:display', deviceToken }));
          }
          setStatus('connected');
          setLastSyncedAt(new Date());

          pingTimer = setInterval(() => {
            if (ws && ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'ping' }));
            }
          }, 25_000);
        };

        ws.onmessage = (evt) => {
          try {
            const msg = JSON.parse(evt.data);
            if (msg.type === 'pong' || msg.type === 'subscribed') {
              setLastSyncedAt(new Date());
              return;
            }
            setLastSyncedAt(new Date());
            onEventRef.current(msg);
          } catch {
            // ignore
          }
        };

        ws.onclose = () => {
          if (pingTimer) clearInterval(pingTimer);
          if (disposed) return;
          setStatus(navigator.onLine ? 'reconnecting' : 'offline');
          attempt += 1;
          const delay = Math.min(15_000, 1200 * Math.pow(1.6, attempt));
          reconnectTimer = setTimeout(connect, delay);
        };

        ws.onerror = () => {
          ws?.close();
        };
      } catch {
        setStatus('offline');
      }
    };

    connect();

    // Fallback refresh polling when WebSocket is not connected (PRD MRD-10)
    fallbackTimer = setInterval(() => {
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        onEventRef.current({ type: 'fallback:refresh' });
      }
    }, fallbackIntervalMs);

    const handleOnline = () => {
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        setStatus('reconnecting');
        connect();
      }
    };
    const handleOffline = () => setStatus('offline');
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pingTimer) clearInterval(pingTimer);
      if (fallbackTimer) clearInterval(fallbackTimer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      ws?.close();
    };
  }, [mode, tenantId, deviceToken, enabled, fallbackIntervalMs]);

  return { status, lastSyncedAt };
}
