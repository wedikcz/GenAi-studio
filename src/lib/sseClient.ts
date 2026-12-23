// Full-Duplex SSE / EventSource stream client with offline cache fallback

export interface SseEventMessage {
  type: string;
  payload: Record<string, unknown>;
  timestamp: string;
}

export type SseMessageListener = (msg: SseEventMessage) => void;

class FullDuplexSseClient {
  private eventSource: EventSource | null = null;
  private listeners: Set<SseMessageListener> = new Set();
  private connected = false;
  private reconnectTimer: number | null = null;
  private cacheKey = 'nexus-v10-offline-sse-cache-v1';

  start(): void {
    if (this.eventSource || typeof window === 'undefined') return;
    try {
      this.eventSource = new EventSource('/api/v10/stream');
      this.eventSource.onopen = () => {
        this.connected = true;
      };
      this.eventSource.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data) as SseEventMessage;
          this.broadcast(parsed);
          this.cacheLatest(parsed);
        } catch {
          // ignore malformed frame
        }
      };
      this.eventSource.onerror = () => {
        this.connected = false;
        this.scheduleReconnect();
      };
    } catch {
      this.connected = false;
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null) return;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.eventSource) {
        this.eventSource.close();
        this.eventSource = null;
      }
      this.start();
    }, 4000);
  }

  private broadcast(msg: SseEventMessage): void {
    for (const listener of this.listeners) {
      try {
        listener(msg);
      } catch {
        // listener error ignored
      }
    }
  }

  private cacheLatest(msg: SseEventMessage): void {
    try {
      const raw = window.localStorage.getItem(this.cacheKey);
      const arr = raw ? (JSON.parse(raw) as SseEventMessage[]) : [];
      arr.unshift(msg);
      window.localStorage.setItem(this.cacheKey, JSON.stringify(arr.slice(0, 50)));
    } catch {
      // storage blocked
    }
  }

  subscribe(listener: SseMessageListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  isConnected(): boolean {
    return this.connected;
  }

  getOfflineCache(): SseEventMessage[] {
    if (typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem(this.cacheKey);
      return raw ? (JSON.parse(raw) as SseEventMessage[]) : [];
    } catch {
      return [];
    }
  }

  async sendCommand(action: string, payload: Record<string, unknown>): Promise<boolean> {
    try {
      const resp = await fetch('/api/v10/stream/command', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        credentials: 'include',
        body: JSON.stringify({ action, payload }),
      });
      return resp.ok;
    } catch {
      return false;
    }
  }

  stop(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
    this.connected = false;
  }
}

export const sseClient = new FullDuplexSseClient();
