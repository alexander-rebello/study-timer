import type { RoomSnapshot } from '../shared/room.ts';

/** Heading shown above the countdown, or null in plain timer mode. */
export function phaseLabel(room: Pick<RoomSnapshot, 'mode' | 'phase' | 'cycle'>): string | null {
  if (room.mode !== 'pomodoro') return null;
  return room.phase === 'focus' ? `Focus ${String(room.cycle + 1)}` : 'Break';
}

/** True when a running Pomodoro rolled into its next phase, which is when to chime. */
export function phaseChanged(
  previous: Pick<RoomSnapshot, 'mode' | 'status' | 'phase'>,
  next: Pick<RoomSnapshot, 'mode' | 'status' | 'phase'>,
): boolean {
  return (
    previous.mode === 'pomodoro' &&
    next.mode === 'pomodoro' &&
    previous.status === 'running' &&
    next.status === 'running' &&
    previous.phase !== next.phase
  );
}

export const POMODORO_PRESETS: readonly { focusMin: number; breakMin: number }[] = [
  { focusMin: 25, breakMin: 5 },
  { focusMin: 50, breakMin: 10 },
];
