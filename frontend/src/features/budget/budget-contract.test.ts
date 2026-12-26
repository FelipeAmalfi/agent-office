import { describe, expect, it, vi } from 'vitest';
import { createHttpSpaceReader } from '../../api/http-space-reader';
import { MAX_LIMIT_MINOR, parseSpace } from '../../api/space';
import { API, jsonResponse, SPACE_A, spaceBody, TOKEN_A } from '../../test/space-fixtures';
import { currencies, formatBudget, formatLimitInput, MAX_BUDGET_MINOR, parseLimit } from './money';

// Literal contract values on purpose: comparing a constant with itself would not notice a change.
const MAX = 2_147_483_647;
const wire = (currency: unknown, limitMinor: unknown) => ({ ...spaceBody(), budget: { currency, limitMinor } });

describe('budget values shared by the screens and the wire', () => {
  it('are BRL and USD, up to a signed 32-bit integer of minor units', () => {
    expect(currencies).toEqual(['BRL', 'USD']);
    expect([MAX_BUDGET_MINOR, MAX_LIMIT_MINOR]).toEqual([MAX, MAX]);
  });

  it.each(['BRL', 'USD'] as const)('accept %s from zero to the exact maximum on both sides', (currency) => {
    for (const limitMinor of [0, 1, MAX - 1, MAX]) {
      expect(parseSpace(wire(currency, limitMinor))?.budget).toEqual({ currency, limitMinor });
      expect(parseLimit(formatLimitInput(limitMinor))).toEqual({ ok: true, limitMinor });
    }
  });

  it('reject one minor unit above the maximum on both sides', () => {
    expect(parseSpace(wire('BRL', MAX + 1))).toBeNull();
    expect(parseLimit('21.474.836,48')).toEqual({ ok: false, reason: 'too-large' });
  });

  it.each(['EUR', 'brl', 'BRL ', '', null, 0, ['BRL']])('reject the wire currency %j', (currency) => {
    expect(parseSpace(wire(currency, 1))).toBeNull();
  });

  it('format in pt-BR at the bounds', () => {
    expect(formatBudget({ currency: 'BRL', limitMinor: 0 })).toMatch(/^R\$\s0,00$/);
    expect(formatBudget({ currency: 'BRL', limitMinor: MAX })).toMatch(/^R\$\s21\.474\.836,47$/);
    expect(formatBudget({ currency: 'USD', limitMinor: MAX })).toMatch(/^US\$\s21\.474\.836,47$/);
    expect(formatLimitInput(MAX)).toBe('21.474.836,47');
  });

  it.each([
    '', '{', 'null', '[]', '{"id":1}',
    JSON.stringify(wire('BRL', 1)).replace('"limitMinor":1', '"limitMinor":1e400'),
    JSON.stringify(wire('BRL', 1)).replace('"limitMinor":1', '"limitMinor":NaN'),
    JSON.stringify(wire('BRL', 1)).slice(0, -1),
  ])('turn the malformed body %j into a plain failure', async (body) => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(jsonResponse(body))));
    const outcome = await createHttpSpaceReader({ baseUrl: API })
      .read({ spaceId: SPACE_A, accessToken: TOKEN_A, signal: new AbortController().signal });
    expect(outcome).toEqual({ kind: 'failed' });
  });
});
