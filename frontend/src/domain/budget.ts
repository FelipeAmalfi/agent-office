import { isDataRecord, ownData } from './data-record';

/** Budget values with one meaning for screens, session and API clients. */
export const currencies = ['BRL', 'USD'] as const;
export type Currency = (typeof currencies)[number];

/** Exact integer minor units; zero means no spending allowed, never "unlimited". */
export interface BudgetPreference {
  readonly currency: Currency;
  readonly limitMinor: number;
}

/** Representation bound from the contract (signed 32-bit), not a recommended limit. */
export const MAX_BUDGET_MINOR = 2_147_483_647;

/** Copies a valid budget and drops any other field. Null means the value is not a budget. */
export function parseBudget(value: unknown): BudgetPreference | null {
  if (!isDataRecord(value)) return null;
  const limitMinor = ownData(value, 'limitMinor');
  const rawCurrency = ownData(value, 'currency');
  const currency = currencies.find((code) => code === rawCurrency);
  if (!currency || typeof limitMinor !== 'number' || !Number.isInteger(limitMinor)) return null;
  return limitMinor < 0 || limitMinor > MAX_BUDGET_MINOR ? null : { currency, limitMinor };
}
