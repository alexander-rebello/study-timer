import type { RoomSnapshot } from '../shared/room.ts';
import { byId, el } from './dom.ts';
import { POMODORO_PRESETS } from './pomodoro.ts';

const MS_PER_MIN = 60_000;

/** Pomodoro presets and a custom focus/break form. `render` highlights the active configuration. */
export function initPomodoro(start: (focusMin: number, breakMin: number) => void): {
  render: (room: RoomSnapshot) => void;
} {
  const pills = byId('pomodoroPills', HTMLDivElement);
  const form = byId('pomodoroForm', HTMLFormElement);
  const focusInput = byId('focusInput', HTMLInputElement);
  const breakInput = byId('breakInput', HTMLInputElement);

  pills.addEventListener('click', (e) => {
    const target =
      e.target instanceof Element ? e.target.closest<HTMLElement>('[data-focus]') : null;
    if (!target) return;
    start(Number(target.dataset.focus), Number(target.dataset.break));
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const focus = Number.parseInt(focusInput.value, 10);
    const rest = Number.parseInt(breakInput.value, 10);
    if (!Number.isInteger(focus) || !Number.isInteger(rest)) return;
    start(focus, rest);
    focusInput.value = '';
    breakInput.value = '';
  });

  return {
    render: (room: RoomSnapshot): void => {
      pills.replaceChildren(
        ...POMODORO_PRESETS.map(({ focusMin, breakMin }) => {
          const active =
            room.mode === 'pomodoro' &&
            room.focusMs === focusMin * MS_PER_MIN &&
            room.breakMs === breakMin * MS_PER_MIN;
          const pill = el(
            'button',
            active ? 'chip active' : 'chip',
            `${String(focusMin)} / ${String(breakMin)}`,
          );
          pill.type = 'button';
          pill.dataset.focus = String(focusMin);
          pill.dataset.break = String(breakMin);
          pill.title = `${String(focusMin)} minutes focus, ${String(breakMin)} minutes break`;
          return pill;
        }),
      );
    },
  };
}
