const HISTORY_KEY = 'study_timer_custom_history';
const HISTORY_LIMIT = 5;

/** Recently used custom durations (in minutes), most recent first. Per-browser only. */
export function getHistory(): number[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? '[]');
    return Array.isArray(parsed)
      ? parsed.filter((m): m is number => Number.isInteger(m) && m > 0).slice(0, HISTORY_LIMIT)
      : [];
  } catch {
    return [];
  }
}

export function recordHistory(mins: number): void {
  const next = [mins, ...getHistory().filter((m) => m !== mins)].slice(0, HISTORY_LIMIT);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  } catch {
    // Storage can be unavailable (private mode, quota); history is a convenience only.
  }
}
