export interface Page<T> {
  items: T[];
  /** Zero-based page actually shown, clamped into range. */
  page: number;
  pages: number;
}

/** Splits a list into fixed-size pages so nothing needs to scroll. */
export function paginate<T>(items: readonly T[], pageSize: number, page: number): Page<T> {
  const size = Math.max(1, Math.floor(pageSize));
  const pages = Math.max(1, Math.ceil(items.length / size));
  const shown = Math.min(Math.max(0, page), pages - 1);
  return { items: items.slice(shown * size, (shown + 1) * size), page: shown, pages };
}
