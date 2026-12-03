import type { IncomingMessage, ServerResponse } from 'node:http';

export interface Ctx {
  req: IncomingMessage;
  res: ServerResponse;
  /** Regex capture groups of the matched path. */
  params: string[];
  query: URLSearchParams;
  now: number;
}

export type Handler = (ctx: Ctx) => Promise<void>;

export interface Route {
  method: string;
  pattern: RegExp;
  handle: Handler;
}

export function route(method: string, pattern: RegExp, handle: Handler): Route {
  return { method, pattern, handle };
}

/** Resolves the handler for a request: undefined means 404, 'method' means 405. */
export function match(
  routes: readonly Route[],
  method: string,
  pathname: string,
): { route: Route; params: string[] } | 'method' | undefined {
  const matching = routes.flatMap((candidate) => {
    const m = candidate.pattern.exec(pathname);
    return m
      ? [{ route: candidate, params: m.slice(1).map((p: string | undefined) => p ?? '') }]
      : [];
  });
  if (matching.length === 0) return undefined;
  return matching.find(({ route: r }) => r.method === method) ?? 'method';
}
