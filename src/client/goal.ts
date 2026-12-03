import { formatDuration } from './format.ts';

export interface GoalProgress {
  /** 0-100, capped. */
  percent: number;
  reached: boolean;
  label: string;
}

export function goalProgress(todayMs: number, goalMinutes: number | null): GoalProgress {
  if (goalMinutes === null) {
    return { percent: 0, reached: false, label: `${formatDuration(todayMs)} today` };
  }
  const goalMs = goalMinutes * 60_000;
  return {
    percent: Math.min(100, Math.round((todayMs / goalMs) * 100)),
    reached: todayMs >= goalMs,
    label: `${formatDuration(todayMs)} of ${formatDuration(goalMs)}`,
  };
}

export function streakLabel(days: number): string {
  return days === 1 ? '1 day streak' : `${String(days)} day streak`;
}
