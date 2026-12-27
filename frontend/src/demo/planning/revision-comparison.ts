export type RevisionComparisonResult =
  | { readonly kind: 'available'; readonly lines: readonly string[] }
  | { readonly kind: 'unavailable' };

/** Test-first baseline: comparison behavior is intentionally not implemented. */
export const comparePlanningRevisions: (previous: unknown, next: unknown) => RevisionComparisonResult =
  () => Object.freeze({ kind: 'unavailable' });
