export const RELOAD_COOLDOWN_MS = 30_000;
const PLACEHOLDER = '__BUILD_VERSION__';

/**
 * Decides whether this page is running a stale build. `lastReloadAt` guards against a reload loop
 * when the mismatch outlives a reload (for example behind a proxy that serves an old shell).
 */
export function shouldReload(
  loaded: string,
  served: string,
  lastReloadAt: number | null,
  now: number,
): boolean {
  // An empty `served` means the server could not be asked, which is not evidence of a new build.
  if (loaded === '' || loaded === PLACEHOLDER || served === '' || loaded === served) return false;
  return lastReloadAt === null || now - lastReloadAt >= RELOAD_COOLDOWN_MS;
}
