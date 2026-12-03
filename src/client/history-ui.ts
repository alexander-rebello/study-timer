import { GRANULARITIES, type Granularity, type HistoryResponse } from '../shared/api.ts';
import { fetchHistory } from './api.ts';
import { collapseSubjects } from './breakdown.ts';
import { renderHistoryChart, renderHistoryTable } from './chart.ts';
import { byId, el, initSegmented, show } from './dom.ts';
import { formatDuration } from './format.ts';
import type { Session } from './session.ts';
import type { SubjectsModel } from './subjects.ts';
import type { Panels } from './panels.ts';

const SUMMARY_LABEL: Record<Granularity, string> = {
  day: '14 days',
  week: '12 weeks',
  month: '12 months',
  year: '5 years',
};

/** The most subject rows the screen can hold without scrolling. */
const BREAKDOWN_ROWS = 3;

/** Personal study history with a day/week/month/year overview. */
export function initHistory(session: Session, subjects: SubjectsModel, panels: Panels): void {
  const tabs = byId('historyTabs', HTMLDivElement);
  const summary = byId('historySummary', HTMLParagraphElement);
  const chart = byId('historyChart', HTMLDivElement);
  const table = byId('historyTable', HTMLDivElement);
  const viewToggle = byId('historyViewToggle', HTMLButtonElement);
  const subjectFilter = byId('historySubject', HTMLSelectElement);
  const breakdown = byId('historyBreakdown', HTMLUListElement);
  const error = byId('historyError', HTMLParagraphElement);

  let granularity: Granularity = 'day';
  let showTable = false;
  let latest: HistoryResponse | null = null;
  let requestId = 0;

  const renderView = (): void => {
    show(chart, !showTable);
    show(table, showTable);
    viewToggle.textContent = showTable ? 'Chart' : 'Table';
    if (!latest) return;
    if (showTable) renderHistoryTable(table, latest);
    else renderHistoryChart(chart, latest);
  };

  const renderBreakdown = (data: HistoryResponse): void => {
    const total = data.subjects.reduce((sum, s) => sum + s.ms, 0);
    breakdown.replaceChildren(
      ...collapseSubjects(data.subjects, BREAKDOWN_ROWS).map((subject) => {
        const share = total === 0 ? 0 : Math.round((subject.ms / total) * 100);
        const row = el('li', 'breakdown-row');
        const bar = el('span', 'breakdown-bar');
        bar.style.width = `${String(share)}%`;
        row.append(
          el('span', 'breakdown-name', subject.name),
          el('span', 'breakdown-time', `${formatDuration(subject.ms)} · ${String(share)}%`),
          bar,
        );
        return row;
      }),
    );
  };

  /** Rebuilds the filter, keeping the current choice if that subject still exists. */
  const renderFilter = (): void => {
    const previous = subjectFilter.value;
    subjectFilter.replaceChildren(
      new Option('All subjects', ''),
      new Option('No subject', 'none'),
      ...subjects.subjects.map((s) => new Option(s.name, String(s.id))),
    );
    subjectFilter.value = [...subjectFilter.options].some((o) => o.value === previous)
      ? previous
      : '';
  };
  subjects.onChange(renderFilter);
  renderFilter();
  subjectFilter.addEventListener('change', load);

  function load(): void {
    const id = ++requestId;
    error.textContent = '';
    fetchHistory(granularity, subjectFilter.value === '' ? null : subjectFilter.value)
      .then((data) => {
        if (id !== requestId) return;
        latest = data;
        summary.textContent = `${formatDuration(data.totalMs)} · ${SUMMARY_LABEL[data.granularity]}`;
        renderView();
        renderBreakdown(data);
      })
      .catch((err: unknown) => {
        if (id === requestId) error.textContent = err instanceof Error ? err.message : String(err);
      });
  }

  const refresh = (): void => {
    if (panels.isOpen('left') && session.user !== null) load();
  };
  session.onChange(refresh);

  initSegmented(tabs, 'granularity', GRANULARITIES, (value) => {
    granularity = value;
    load();
  });

  viewToggle.addEventListener('click', () => {
    showTable = !showTable;
    renderView();
  });
  window.addEventListener('resize', () => {
    if (panels.isOpen('left')) renderView();
  });

  panels.onOpen('left', refresh);
}
