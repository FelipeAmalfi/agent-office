import { MAX_LIMIT_MINOR, spaceCurrencies } from '../../api/space';

export const currencies = spaceCurrencies;
export type Currency = (typeof currencies)[number];

/** Exact integer minor units; zero means no spending allowed, never "unlimited". */
export interface BudgetPreference {
  readonly currency: Currency;
  readonly limitMinor: number;
}

/** Representation bound from the contract (signed 32-bit), not a recommended limit. */
export const MAX_BUDGET_MINOR = MAX_LIMIT_MINOR;

export type ParsedLimit =
  | { readonly ok: true; readonly limitMinor: number }
  | { readonly ok: false; readonly reason: 'empty' | 'format' | 'too-large' };

const amountPattern = /^(\d+|\d{1,3}(?:\.\d{3})+)(?:,(\d{1,2}))?$/;

/** Parses a pt-BR amount without float arithmetic. Ambiguous input is rejected, not guessed. */
export function parseLimit(input: string): ParsedLimit {
  const text = input.trim();
  if (!text) return { ok: false, reason: 'empty' };
  const match = amountPattern.exec(text);
  if (!match) return { ok: false, reason: 'format' };
  const [, whole = '', cents = ''] = match;
  // Overlong digits lose precision only far above the bound, so the comparison stays correct.
  const limitMinor = Number(whole.replaceAll('.', '') + cents.padEnd(2, '0'));
  return limitMinor > MAX_BUDGET_MINOR ? { ok: false, reason: 'too-large' } : { ok: true, limitMinor };
}

export function formatBudget({ currency, limitMinor }: BudgetPreference): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency }).format(limitMinor / 100);
}

/** Same amount without the symbol, in the format `parseLimit` accepts. */
export function formatLimitInput(limitMinor: number): string {
  return new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2 }).format(limitMinor / 100);
}
