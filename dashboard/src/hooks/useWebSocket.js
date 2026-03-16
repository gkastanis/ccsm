import { useEffect, useRef, useState, useCallback } from "react";

const INITIAL_RETRY_MS = 1000;
const MAX_RETRY_MS = 30000;

/**
 * WebSocket hook with exponential backoff reconnect.
 * @param {string} url - WebSocket URL.
 * @param {(msg: object) => void} onMessage - Message handler.
 * @returns {{ connected: boolean, send: (type: string, payload: any) => void }}
 */
export function useWebSocket(url, onMessage) {
  const [connected, setConnected] = useState(false);
  const wsRef = useRef(null);
  const retryMs = useRef(INITIAL_RETRY_MS);
  const retryTimer = useRef(null);
  const onMessageRef = useRef(onMessage);
  onMessageRef.current = onMessage;

  const connect = useCallback(() => {
    if (wsRef.current) return;

    const ws = new WebSocket(url);
    wsRef.current = ws;

    ws.onopen = () => {
      setConnected(true);
      retryMs.current = INITIAL_RETRY_MS;
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        onMessageRef.current(msg);
      } catch {
        // Ignore malformed messages.
      }
    };

    ws.onclose = () => {
      wsRef.current = null;
      setConnected(false);
      retryTimer.current = setTimeout(() => {
        retryMs.current = Math.min(retryMs.current * 2, MAX_RETRY_MS);
        connect();
      }, retryMs.current);
    };

    ws.onerror = () => {
      ws.close();
    };
  }, [url]);

  const send = useCallback((type, payload) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type, payload }));
    }
  }, []);

  useEffect(() => {
    connect();
    return () => {
      clearTimeout(retryTimer.current);
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [connect]);

  return { connected, send };
}
