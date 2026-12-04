import { shouldReload } from './build.ts';
import { safeGet, safeSet } from './storage.ts';

const RELOAD_KEY = 'study_timer_reloaded_at';

/** The build the server stamped into this page shell. */
export const loadedBuild = (): string =>
  document.querySelector<HTMLMetaElement>('meta[name="build"]')?.content ?? '';

/** A deploy replaces the files under an open tab; reload so the old client never talks to the new server. */
export function reloadIfStale(served: string): boolean {
  const lastRaw = safeGet(sessionStorage, RELOAD_KEY);
  const last = lastRaw === null ? null : Number(lastRaw);
  const now = Date.now();
  if (!shouldReload(loadedBuild(), served, Number.isFinite(last) ? last : null, now)) {
    return false;
  }
  safeSet(sessionStorage, RELOAD_KEY, String(now));
  location.reload();
  return true;
}
