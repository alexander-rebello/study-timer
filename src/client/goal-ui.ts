import { fetchGoal } from './api.ts';
import { byId, show } from './dom.ts';
import { goalProgress, streakLabel } from './goal.ts';
import type { Session } from './session.ts';

/** Today's progress against the daily goal, plus the current streak. */
export function initGoal(session: Session): { refresh: () => void } {
  const panel = byId('goalPanel', HTMLElement);
  const label = byId('goalLabel', HTMLSpanElement);
  const streak = byId('streakLabel', HTMLSpanElement);
  const fill = byId('goalFill', HTMLSpanElement);
  const hint = byId('goalHint', HTMLParagraphElement);
  let requestId = 0;

  const refresh = (): void => {
    show(panel, session.user !== null);
    if (session.user === null) return;
    const id = ++requestId;
    fetchGoal()
      .then((goal) => {
        if (id !== requestId) return;
        const progress = goalProgress(goal.todayMs, goal.goalMinutes);
        label.textContent = progress.label;
        streak.textContent = streakLabel(goal.currentStreak);
        fill.style.width = `${String(progress.percent)}%`;
        fill.classList.toggle('reached', progress.reached);
        panel.classList.toggle('has-goal', goal.goalMinutes !== null);
        show(hint, goal.goalMinutes === null);
      })
      .catch(() => {
        // The panel is informational; leave the previous numbers in place if a refresh fails.
      });
  };
  session.onChange(refresh);
  return { refresh };
}
