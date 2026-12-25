import { describe, expect, it } from 'vitest';
import { formatBudget, formatLimitInput, MAX_BUDGET_MINOR, parseLimit } from './money';

describe('budget amounts', () => {
  it.each([
    ['0', 0], ['0,00', 0], ['0,1', 10], ['0,29', 29], ['1.250,50', 125_050], ['1250,5', 125_050],
    [' 19,99 ', 1999], ['1.000', 100_000], ['0010', 1000], ['21.474.836,47', MAX_BUDGET_MINOR],
  ])('parses %s exactly', (input, limitMinor) => {
    expect(parseLimit(input)).toEqual({ ok: true, limitMinor });
  });

  it.each([
    ['', 'empty'], ['   ', 'empty'], ['-1', 'format'], ['10.50', 'format'], ['1,234', 'format'], ['1e3', 'format'],
    ['R$ 10', 'format'], ['Infinity', 'format'], ['1.00.000', 'format'], [',50', 'format'], ['١٢', 'format'],
    ['21.474.836,48', 'too-large'], ['9'.repeat(400), 'too-large'],
  ])('rejects %j as %s', (input, reason) => {
    expect(parseLimit(input)).toEqual({ ok: false, reason });
  });

  it('formats both currencies and round-trips the editable value', () => {
    expect(formatBudget({ currency: 'BRL', limitMinor: 125_050 })).toMatch(/^R\$\s1\.250,50$/);
    expect(formatBudget({ currency: 'USD', limitMinor: 5 })).toMatch(/^US\$\s0,05$/);
    for (const limitMinor of [0, 5, 29, 100_000, MAX_BUDGET_MINOR]) {
      expect(parseLimit(formatLimitInput(limitMinor))).toEqual({ ok: true, limitMinor });
    }
  });
});
