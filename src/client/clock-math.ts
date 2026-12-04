/** Clamps a share of progress into 0..1, treating anything not finite as 0. */
export function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}
