import type { ServerResponse } from 'node:http';

/** Tracks open SSE connections per room and fans out messages to them. */
export class SseHub {
  readonly #rooms = new Map<string, Set<ServerResponse>>();
  readonly #keepaliveMs: number;

  constructor(keepaliveMs: number) {
    this.#keepaliveMs = keepaliveMs;
  }

  subscribe(slug: string, res: ServerResponse): void {
    let subs = this.#rooms.get(slug);
    if (!subs) {
      subs = new Set();
      this.#rooms.set(slug, subs);
    }
    subs.add(res);

    // Comment frames keep reverse proxies and NAT gateways from dropping idle streams.
    const ping = setInterval(() => res.write(': ping\n\n'), this.#keepaliveMs);
    res.on('close', () => {
      clearInterval(ping);
      subs.delete(res);
      if (subs.size === 0) this.#rooms.delete(slug);
    });
  }

  publish(slug: string, data: unknown): void {
    const subs = this.#rooms.get(slug);
    if (!subs) return;
    const frame = `data: ${JSON.stringify(data)}\n\n`;
    for (const res of subs) res.write(frame);
  }

  closeAll(): void {
    for (const subs of this.#rooms.values()) {
      for (const res of subs) res.end();
    }
  }
}
