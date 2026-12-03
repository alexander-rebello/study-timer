import { GRANULARITIES, type Granularity, type HistoryResponse } from '../shared/api.ts';
import { fetchHistory } from './api.ts';
import { renderHistoryChart, renderHistoryTable } from './chart.ts';
import { byId, initDialog, show } from './dom.ts';
import { formatDuration } from './format.ts';
import type { Session } from './session.ts';

const SUMMARY_LABEL: Record<Granularity, string> = {
  day: 'last 14 days',
  week: 'last 12 weeks',
  month: 'last 12 months',
  year: 'last 5 years',
};

/** Personal study history with a day/week/month/year overview. */
export function initHistory(session: Session, openAccount: () => void): { open: () => void } {
  const dialog = byId('historyDialog', HTMLDialogElement);
  const signedOut = byId('historySignedOut', HTMLDivElement);
  const content = byId('historyContent', HTMLDivElement);
  const tabs = byId('historyTabs', HTMLDivElement);
  const summary = byId('historySummary', HTMLParagraphElement);
  const chart = byId('historyChart', HTMLDivElement);
  const table = byId('historyTable', HTMLDivElement);
  const viewToggle = byId('historyViewToggle', HTMLButtonElement);
  const error = byId('historyError', HTMLParagraphElement);
  const signIn = byId('historySignInBtn', HTMLButtonElement);
  initDialog(dialog);

  let granularity: Granularity = 'day';
  let showTable = false;
  let latest: HistoryResponse | null = null;
  let requestId = 0;

  const renderView = (): void => {
    show(chart, !showTable);
    show(table, showTable);
    viewToggle.textContent = showTable ? 'Show chart' : 'Show table';
    if (!latest) return;
    if (showTable) renderHistoryTable(table, latest);
    else renderHistoryChart(chart, latest);
  };

  const load = (): void => {
    const id = ++requestId;
    error.textContent = '';
    fetchHistory(granularity)
      .then((data) => {
        if (id !== requestId) return;
        latest = data;
        summary.textContent = `${formatDuration(data.totalMs)} studied in the ${SUMMARY_LABEL[data.granularity]}`;
        renderView();
      })
      .catch((err: unknown) => {
        if (id === requestId) error.textContent = err instanceof Error ? err.message : String(err);
      });
  };

  const syncAuth = (): void => {
    const signedInNow = session.user !== null;
    show(signedOut, !signedInNow);
    show(content, signedInNow);
    if (dialog.open && signedInNow) load();
  };
  session.onChange(syncAuth);

  tabs.addEventListener('click', (e) => {
    const button =
      e.target instanceof Element
        ? e.target.closest<HTMLButtonElement>('[data-granularity]')
        : null;
    const value = GRANULARITIES.find((g) => g === button?.dataset.granularity);
    if (!value) return;
    granularity = value;
    tabs.querySelectorAll<HTMLButtonElement>('[data-granularity]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.granularity === value));
    });
    load();
  });

  viewToggle.addEventListener('click', () => {
    showTable = !showTable;
    renderView();
  });

  signIn.addEventListener('click', () => {
    dialog.close();
    openAccount();
  });

  return {
    open: (): void => {
      syncAuth();
      dialog.showModal();
      if (session.user) load();
    },
  };
}
