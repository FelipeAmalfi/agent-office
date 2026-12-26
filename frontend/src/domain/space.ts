import { parseBudget } from './budget';
import type { BudgetPreference } from './budget';

/** What may be shown of one Space. Carries no identity, credential or permission. */
export interface SpaceDetails {
  readonly displayName: string;
  readonly budget: BudgetPreference;
}

/** Copies valid details and drops any other field. Null means the value is not a Space. */
export function parseSpaceDetails(value: unknown): SpaceDetails | null {
  if (typeof value !== 'object' || value === null || !('displayName' in value) || !('budget' in value)) return null;
  const { displayName } = value;
  if (typeof displayName !== 'string') return null;
  // JSON Schema counts code points, not UTF-16 units.
  const nameLength = Array.from(displayName).length;
  const budget = parseBudget(value.budget);
  return budget && nameLength >= 1 && nameLength <= 120 ? { displayName, budget } : null;
}
