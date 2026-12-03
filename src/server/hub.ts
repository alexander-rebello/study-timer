import type { ServerResponse } from 'node:http';

export interface RoomMembers {
  /** One entry per signed-in connection; a person with two tabs appears twice. */
  userIds: number[];
  anonymous: number;
}

/** Tracks open SSE connections per room and fans out messages to them. */
export class SseHub {
  readonly #rooms = new Map<string, Map<ServerResponse, number | null>>();
  readonly #keepaliveMs: number;

  constructor(keepaliveMs: number) {
    this.#keepaliveMs = keepaliveMs;
  }

  /** `userId` is null for visitors who are not signed in. */
  subscribe(key: string, res: ServerResponse, userId: number | null): void {
    let subs = this.#rooms.get(key);
    if (!subs) {
      subs = new Map();
      this.#rooms.set(key, subs);
    }
    subs.set(res, userId);

    // Comment frames keep reverse proxies and NAT gateways from dropping idle streams.
    const ping = setInterval(() => res.write(': ping\n\n'), this.#keepaliveMs);
    res.on('close', () => {
      clearInterval(ping);
      subs.delete(res);
      if (subs.size === 0) this.#rooms.delete(key);
    });
  }

  count(key: string): number {
    return this.#rooms.get(key)?.size ?? 0;
  }

  members(key: string): RoomMembers {
    const members: RoomMembers = { userIds: [], anonymous: 0 };
    for (const userId of this.#rooms.get(key)?.values() ?? []) {
      if (userId === null) members.anonymous += 1;
      else members.userIds.push(userId);
    }
    return members;
  }

  /** Sends a default `message` event to everyone in the room. */
  publish(key: string, data: unknown): void {
    this.publishEvent(key, null, data);
  }

  publishEvent(key: string, event: string | null, data: unknown): void {
    for (const res of this.#rooms.get(key)?.keys() ?? []) writeFrame(res, event, data);
  }

  closeAll(): void {
    for (const subs of this.#rooms.values()) {
      for (const res of subs.keys()) res.end();
    }
  }
}

export function writeFrame(res: ServerResponse, event: string | null, data: unknown): void {
  // A stream can already be ending (shutdown, or a peer that just left) while others are notified.
  if (res.writableEnded || res.destroyed) return;
  const name = event === null ? '' : `event: ${event}\n`;
  res.write(`${name}data: ${JSON.stringify(data)}\n\n`);
}
