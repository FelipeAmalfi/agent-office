import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { contextFor, fakePort, SPACE_A, SPACE_B } from '../../test/space-fixtures';
import type { SpaceReader, SpaceReadOutcome } from './space-reader';
import { createSpaceSession } from './space-session';

// Types do not exist at run time: an adapter bug can resolve with anything. Corrupt data, not hostile objects.
const SENTINEL = 'synthetic-sentinel';
const levels = ['log', 'info', 'warn', 'error', 'debug'] as const;

let answers: ((value: unknown) => Promise<void>)[];
let logs: { readonly mock: { readonly calls: unknown[][] } }[];
beforeEach(() => {
  answers = [];
  logs = levels.map((level) => vi.spyOn(console, level));
});
afterEach(() => { vi.restoreAllMocks(); });

const reader: SpaceReader = {
  acceptsToken: (token): token is string => typeof token === 'string',
  read: () => new Promise((resolve) => {
    answers.push(async (value) => {
      resolve(value as SpaceReadOutcome);
      await new Promise<void>((done) => { setTimeout(done, 0); });
    });
  }),
};

async function answer(index: number, value: unknown) {
  const send = answers.at(index);
  if (!send) throw new Error(`missing read ${String(index)}`);
  await send(value);
}

function start() {
  const fake = fakePort(contextFor());
  const session = createSpaceSession(fake.port, reader);
  const snapshots: unknown[] = [];
  session.subscribe(() => { snapshots.push(structuredClone(session.getState())); });
  return { ...fake, session, snapshots };
}

const budget = { currency: 'BRL', limitMinor: 15_000 };
const space = { displayName: 'Space sintético', budget };
const available = (changes: object = {}) => ({ kind: 'available', space: { ...space, ...changes } });
const withBudget = (changes: object) => available({ budget: { ...budget, ...changes } });

describe('data resolved by a faulty Space reader', () => {
  it.each<[string, unknown]>([
    ['undefined', undefined], ['null', null], ['text', SENTINEL], ['an empty object', {}],
    ['a missing kind', { space }], ['an unknown kind', { kind: SENTINEL, space }], ['a null kind', { kind: null, space }],
    ['a missing Space', { kind: 'available' }], ['a null Space', { kind: 'available', space: null }],
    ['a missing name', { kind: 'available', space: { budget } }], ['a numeric name', available({ displayName: 1 })],
    ['an empty name', available({ displayName: '' })], ['a long name', available({ displayName: 'a'.repeat(121) })],
    ['a missing budget', { kind: 'available', space: { displayName: SENTINEL } }], ['a null budget', available({ budget: null })],
    ['a missing currency', available({ budget: { limitMinor: 1 } })], ['another currency', withBudget({ currency: 'EUR' })],
    ['a missing limit', available({ budget: { currency: 'BRL' } })], ['a text limit', withBudget({ limitMinor: '1' })],
    ['a fractional limit', withBudget({ limitMinor: 1.5 })], ['a negative limit', withBudget({ limitMinor: -1 })],
    ['a NaN limit', withBudget({ limitMinor: NaN })], ['an infinite limit', withBudget({ limitMinor: Infinity })],
    ['an overflowing limit', withBudget({ limitMinor: 2_147_483_648 })],
    ['a rejection without its flag', { kind: 'session-rejected' }],
    ['a rejection with a text flag', { kind: 'session-rejected', confirmed: SENTINEL }],
  ])('shows %s as a generic error, without blocking the session', async (_label, value) => {
    const { session, set, snapshots } = start();
    await answer(0, value);
    expect(session.getState()).toEqual({ kind: 'error' });
    expect(snapshots).toEqual([{ kind: 'error' }]);
    for (const log of logs) expect(log.mock.calls).toEqual([]);

    // The same session may still read another Space.
    set(contextFor({ spaceId: SPACE_B }));
    expect(session.getState()).toEqual({ kind: 'authorization-pending' });
    await answer(1, available());
    expect(session.getState().kind).toBe('authorized');
  });

  it('does not keep the previous Space after a corrupt answer', async () => {
    const { session, set } = start();
    await answer(0, available());
    expect(session.getState().kind).toBe('authorized');
    set(contextFor({ spaceId: SPACE_B }));
    await answer(1, null);
    expect(session.getState()).toEqual({ kind: 'error' });
  });

  it('ignores a corrupt answer from a superseded read', async () => {
    const { session, set } = start();
    set(contextFor({ spaceId: SPACE_B }));
    await answer(1, available());
    const current = session.getState();
    await answer(0, null);
    expect(session.getState()).toBe(current);
  });

  it('publishes its own copy with only the allowed fields', async () => {
    const source = {
      kind: 'available', accessToken: SENTINEL,
      space: { ...space, spaceKey: SENTINEL, accessToken: SENTINEL, budget: { ...budget, accessToken: SENTINEL } },
    };
    const { session } = start();
    await answer(0, source);
    const expected = { kind: 'authorized', space: { spaceKey: `1:${SPACE_A}`, displayName: 'Space sintético', budget: { currency: 'BRL', limitMinor: 15_000 } } };
    expect(session.getState()).toStrictEqual(expected);
    source.space.displayName = SENTINEL;
    source.space.budget.currency = SENTINEL;
    source.space.budget.limitMinor = -1;
    expect(session.getState()).toStrictEqual(expected);
  });
});
