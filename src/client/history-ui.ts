import { GRANULARITIES, type Granularity } from '../shared/api.ts';
import { fetchHistory } from './api.ts';
import { renderHistoryChart } from './chart.ts';
import { byId } from './dom.ts';
import { formatDuration } from './format.ts';
import type { Panels } from './panels.ts';
import type { Session } from './session.ts';

const SUMMARY_LABEL: Record<Granularity, string> = {
  day: '14 days',
  week: '12 weeks',
  month: '12 months',
  year: '5 years',
};

/** Personal study history with a day/week/month/year overview. */
export function initHistory(session: Session, panels: Panels): void {
  const range = byId('historyRange', HTMLSelectElement);
  const summary = byId('historySummary', HTMLParagraphElement);
  const chart = byId('historyChart', HTMLDivElement);
  const error = byId('historyError', HTMLParagraphElement);

  let granularity: Granularity = 'day';
  let latest: Awaited<ReturnType<typeof fetchHistory>> | null = null;
  let requestId = 0;

  function load(): void {
    const id = ++requestId;
    error.textContent = '';
    fetchHistory(granularity)
      .then((data) => {
        if (id !== requestId) return;
        latest = data;
        summary.textContent = `${formatDuration(data.totalMs)} · ${SUMMARY_LABEL[data.granularity]}`;
        renderHistoryChart(chart, data);
      })
      .catch((err: unknown) => {
        if (id === requestId) error.textContent = err instanceof Error ? err.message : String(err);
      });
  }

  const refresh = (): void => {
    if (panels.isOpen('left') && session.user !== null) load();
  };
  session.onChange(refresh);

  range.addEventListener('change', () => {
    const value = GRANULARITIES.find((g) => g === range.value);
    if (value === undefined) return;
    granularity = value;
    load();
  });
  window.addEventListener('resize', () => {
    if (panels.isOpen('left') && latest) renderHistoryChart(chart, latest);
  });

  panels.onOpen('left', refresh);
}
