import type { RoomAction, RoomSnapshot } from '../shared/room.ts';

export async function sendAction(slug: string, action: RoomAction): Promise<void> {
  const res = await fetch(`/api/room/${encodeURIComponent(slug)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(action),
  });
  if (!res.ok) throw new Error((await res.text()) || `Request failed (${res.status})`);
}

export interface RoomStreamHandlers {
  onSnapshot: (snapshot: RoomSnapshot) => void;
  onConnectionChange: (connected: boolean) => void;
}

/** Subscribes to room updates. EventSource reconnects automatically after drops. */
export function subscribe(slug: string, handlers: RoomStreamHandlers): EventSource {
  const source = new EventSource(`/api/events/${encodeURIComponent(slug)}`);
  source.onopen = (): void => {
    handlers.onConnectionChange(true);
  };
  source.onerror = (): void => {
    handlers.onConnectionChange(false);
  };
  source.onmessage = (e: MessageEvent<string>): void => {
    handlers.onSnapshot(JSON.parse(e.data) as RoomSnapshot);
  };
  return source;
}
