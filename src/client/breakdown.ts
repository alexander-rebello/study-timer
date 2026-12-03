import type { SubjectTotal } from '../shared/api.ts';

/** Keeps the largest subjects and folds the rest into "Other" so the list has a fixed height. */
export function collapseSubjects(subjects: readonly SubjectTotal[], max: number): SubjectTotal[] {
  const sorted = [...subjects].sort((a, b) => b.ms - a.ms);
  if (sorted.length <= max) return sorted;
  const rest = sorted.slice(max - 1);
  const other: SubjectTotal = {
    id: null,
    name: 'Other',
    ms: rest.reduce((sum, s) => sum + s.ms, 0),
  };
  return [...sorted.slice(0, max - 1), other];
}
