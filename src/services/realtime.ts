import type { RealtimeEventPayload } from '../shared/types.ts';

interface RealtimeHandlers {
  onEvent: (event: RealtimeEventPayload) => void;
  onStatusChange?: (connected: boolean) => void;
  onReconnect?: () => void;
}

export function connectMallRealtime(token: string, handlers: RealtimeHandlers): () => void {
  let disposed = false;
  let socket: WebSocket | null = null;
  let reconnectTimer: number | null = null;
  let reconnectAttempts = 0;
  let hasConnectedOnce = false;

  const clearTimer = () => {
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };

  const connect = () => {
    if (disposed || !token) return;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws?token=${encodeURIComponent(token)}`;

    try {
      socket = new WebSocket(url);
    } catch {
      scheduleReconnect();
      return;
    }

    socket.onopen = () => {
      const wasReconnect = hasConnectedOnce;
      hasConnectedOnce = true;
      reconnectAttempts = 0;
      handlers.onStatusChange?.(true);
      if (wasReconnect) {
        handlers.onReconnect?.();
      }
    };

    socket.onmessage = (msg) => {
      try {
        const parsed = JSON.parse(String(msg.data)) as RealtimeEventPayload;
        if (parsed && typeof parsed.type === 'string') {
          handlers.onEvent(parsed);
        }
      } catch {
        // Ignore malformed WebSocket payloads
      }
    };

    socket.onclose = () => {
      handlers.onStatusChange?.(false);
      if (!disposed) {
        scheduleReconnect();
      }
    };

    socket.onerror = () => {
      // onclose handles cleanup and reconnect backoff
    };
  };

  const scheduleReconnect = () => {
    if (disposed) return;
    clearTimer();
    const delayMs = Math.min(5000, 500 * Math.pow(2, reconnectAttempts));
    reconnectAttempts += 1;
    reconnectTimer = window.setTimeout(() => {
      connect();
    }, delayMs);
  };

  connect();

  return () => {
    disposed = true;
    clearTimer();
    if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
      socket.close();
    }
    socket = null;
  };
}
