/** Budget values with one meaning for screens, session and API clients. Imports nothing. */
export const currencies = ['BRL', 'USD'] as const;
export type Currency = (typeof currencies)[number];

/** Exact integer minor units; zero means no spending allowed, never "unlimited". */
export interface BudgetPreference {
  readonly currency: Currency;
  readonly limitMinor: number;
}

/** Representation bound from the contract (signed 32-bit), not a recommended limit. */
export const MAX_BUDGET_MINOR = 2_147_483_647;
