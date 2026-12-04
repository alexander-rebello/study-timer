import type { HistoryResponse } from '../shared/api.ts';
import { el } from './dom.ts';
import { bucketLabel, bucketTitle, formatDuration, labelStride, niceCeilingMs } from './format.ts';

const GRID_LINES = 3;

/**
 * Bar chart of studied time per bucket. One series, so no legend. Each column is a full-height
 * hover/focus target that names its bucket and value, which also serves screen readers.
 */
export function renderHistoryChart(
  container: HTMLElement,
  data: HistoryResponse,
  locale?: string,
): void {
  const max = niceCeilingMs(Math.max(0, ...data.buckets.map((b) => b.ms)));
  const chart = el('div', 'chart');
  const plot = el('div', 'chart-plot');

  for (let i = GRID_LINES; i >= 0; i--) {
    const line = el('div', 'chart-grid');
    line.style.bottom = `${String((i / GRID_LINES) * 100)}%`;
    line.append(el('span', 'chart-axis-label', formatDuration((max * i) / GRID_LINES)));
    plot.append(line);
  }

  const tooltip = el('div', 'chart-tooltip hidden');
  tooltip.setAttribute('role', 'status');
  const columns = el('ol', 'chart-bars');
  columns.style.setProperty('--columns', String(data.buckets.length));
  const labelEvery = labelStride(data.granularity, data.buckets.length);

  data.buckets.forEach((bucket, i) => {
    const title = bucketTitle(bucket.key, data.granularity, locale);
    const text = `${title}: ${formatDuration(bucket.ms)}`;
    const column = el('li', 'chart-col');
    column.tabIndex = 0;
    column.setAttribute('aria-label', text);
    const bar = el('span', 'chart-bar');
    bar.style.height = `${String(Math.max(bucket.ms > 0 ? 1 : 0, (bucket.ms / max) * 100))}%`;
    column.append(bar);
    const label = el(
      'span',
      'chart-label',
      (data.buckets.length - 1 - i) % labelEvery === 0
        ? bucketLabel(bucket.key, data.granularity, locale)
        : '',
    );
    column.append(label);

    const showTip = (): void => {
      tooltip.textContent = text;
      tooltip.classList.remove('hidden');
      const center = column.offsetLeft + column.offsetWidth / 2;
      const half = tooltip.offsetWidth / 2;
      const limit = columns.offsetWidth - half;
      tooltip.style.left = `${String(Math.min(Math.max(center, half), limit))}px`;
    };
    const hideTip = (): void => {
      tooltip.classList.add('hidden');
    };
    column.addEventListener('pointerenter', showTip);
    column.addEventListener('focus', showTip);
    column.addEventListener('pointerleave', hideTip);
    column.addEventListener('blur', hideTip);
    columns.append(column);
  });

  plot.append(columns, tooltip);
  chart.append(plot);
  container.replaceChildren(chart);
}
