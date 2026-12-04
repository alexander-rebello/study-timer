import { HISTORY_RANGES, type HistoryRange } from '../shared/api.ts';
import { fetchHistory } from './api.ts';
import { renderHistoryChart } from './chart.ts';
import { byId } from './dom.ts';
import { formatDuration } from './format.ts';
import type { Panels } from './panels.ts';
import type { Session } from './session.ts';

const SUMMARY_LABEL: Readonly<Record<HistoryRange, string>> = {
  week: '7 days',
  month: '30 days',
  halfyear: '6 months',
  year: '12 months',
  all: 'all time',
};

/** Personal study history over the last week, month, half year, year, or everything. */
export function initHistory(session: Session, panels: Panels): void {
  const rangeSelect = byId('historyRange', HTMLSelectElement);
  const summary = byId('historySummary', HTMLParagraphElement);
  const chart = byId('historyChart', HTMLDivElement);
  const error = byId('historyError', HTMLParagraphElement);

  let range: HistoryRange = 'week';
  let latest: Awaited<ReturnType<typeof fetchHistory>> | null = null;
  let requestId = 0;

  function load(): void {
    const id = ++requestId;
    error.textContent = '';
    fetchHistory(range)
      .then((data) => {
        if (id !== requestId) return;
        latest = data;
        summary.textContent = `${formatDuration(data.totalMs)} · ${SUMMARY_LABEL[data.range]}`;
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

  rangeSelect.addEventListener('change', () => {
    const value = HISTORY_RANGES.find((r) => r === rangeSelect.value);
    if (value === undefined) return;
    range = value;
    load();
  });
  window.addEventListener('resize', () => {
    if (panels.isOpen('left') && latest) renderHistoryChart(chart, latest);
  });

  panels.onOpen('left', refresh);
}
