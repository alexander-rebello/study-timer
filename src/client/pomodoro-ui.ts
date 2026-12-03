import type { RoomSnapshot } from '../shared/room.ts';
import type { PomodoroPreset } from '../shared/settings.ts';
import { byId } from './dom.ts';
import { suggestionChip } from './suggestions.ts';

const MS_PER_MIN = 60_000;

/** Pomodoro suggestions and a custom focus/break form. `render` highlights the active configuration. */
export function initPomodoro(handlers: {
  start: (focusMin: number, breakMin: number) => void;
  /** Called when a custom pair is submitted, so it can join the user's suggestions. */
  remember: (preset: PomodoroPreset) => void;
  forget: (preset: PomodoroPreset) => void;
}): { render: (room: RoomSnapshot, presets: readonly PomodoroPreset[]) => void } {
  const pills = byId('pomodoroPills', HTMLDivElement);
  const form = byId('pomodoroForm', HTMLFormElement);
  const focusInput = byId('focusInput', HTMLInputElement);
  const breakInput = byId('breakInput', HTMLInputElement);

  const presetOf = (node: Element | null): PomodoroPreset | null => {
    const holder = node?.closest<HTMLElement>('[data-focus]');
    return holder
      ? { focusMin: Number(holder.dataset.focus), breakMin: Number(holder.dataset.break) }
      : null;
  };

  pills.addEventListener('click', (e) => {
    const source = e.target instanceof Element ? e.target : null;
    const preset = presetOf(source);
    if (!preset) return;
    if (source?.closest('[data-forget]')) handlers.forget(preset);
    else handlers.start(preset.focusMin, preset.breakMin);
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const focusMin = Number.parseInt(focusInput.value, 10);
    const breakMin = Number.parseInt(breakInput.value, 10);
    if (!Number.isInteger(focusMin) || !Number.isInteger(breakMin)) return;
    handlers.remember({ focusMin, breakMin });
    handlers.start(focusMin, breakMin);
    focusInput.value = '';
    breakInput.value = '';
  });

  return {
    render: (room, presets): void => {
      pills.replaceChildren(
        ...presets.map(({ focusMin, breakMin }) => {
          const active =
            room.mode === 'pomodoro' &&
            room.focusMs === focusMin * MS_PER_MIN &&
            room.breakMs === breakMin * MS_PER_MIN;
          const chip = suggestionChip(`${String(focusMin)} / ${String(breakMin)}`, active, {
            title: `${String(focusMin)} minutes focus, ${String(breakMin)} minutes break`,
            forgetLabel: `Remove ${String(focusMin)} / ${String(breakMin)}`,
          });
          chip.dataset.focus = String(focusMin);
          chip.dataset.break = String(breakMin);
          return chip;
        }),
      );
    },
  };
}
