import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { contextFor, fakePort, SPACE_A, SPACE_B } from '../../test/space-fixtures';
import type { SpaceReader, SpaceReadOutcome } from './space-reader';
import { createSpaceSession, SPACE_TIMEOUT_MS } from './space-session';

// Types do not exist at run time: an adapter bug can resolve with anything. Corrupt data, not hostile objects.
const SENTINEL = 'synthetic-sentinel';
const levels = ['log', 'info', 'warn', 'error', 'debug'] as const;

let answers: ((value: unknown) => Promise<void>)[];
let logs: { readonly mock: { readonly calls: unknown[][] } }[];
beforeEach(() => {
  answers = [];
  logs = levels.map((level) => vi.spyOn(console, level));
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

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
  const unsubscribe = session.subscribe(() => { snapshots.push(structuredClone(session.getState())); });
  return { ...fake, session, snapshots, unsubscribe };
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

describe('SpaceReader own-data boundary (AO-208)', () => {
  const plain = () => ({ kind: 'available', space: { displayName: 'Space sintético', budget: { ...budget } } });
  const rejected = () => ({ kind: 'session-rejected', confirmed: true });
  function decoratedArray(fields: object, withoutPrototype = false) {
    const value = Object.assign([], fields);
    if (withoutPrototype) Object.setPrototypeOf(value, null);
    return value;
  }
  const nested = (value: unknown) => ({ kind: 'available', space: value });
  const nestedBudget = (value: unknown) => nested({ displayName: space.displayName, budget: value });
  class CustomRecord {
    constructor(fields: object) { Object.assign(this, fields); }
    marker() { return true; }
  }
  const throwingPrototype = (value: object) => new Proxy(value, { getPrototypeOf() { throw new Error(SENTINEL); } });
  const throwingDescriptor = (value: object) => new Proxy(value, { getOwnPropertyDescriptor() { throw new Error(SENTINEL); } });

  async function failsAndRecovers(value: unknown, getter?: ReturnType<typeof vi.fn>) {
    const { session, set, snapshots } = start();
    await answer(0, value);
    if (getter) expect(getter).not.toHaveBeenCalled();
    expect(session.getState()).toStrictEqual({ kind: 'error' });
    expect(snapshots).toStrictEqual([{ kind: 'error' }]);
    set(contextFor({ spaceId: SPACE_B }));
    expect(session.getState().kind).toBe('authorization-pending');
    await answer(1, plain());
    expect(session.getState().kind).toBe('authorized');
    expect(answers).toHaveLength(2);
    for (const log of logs) expect(log.mock.calls).toEqual([]);
  }

  it.each<[string, () => unknown]>([
    ['decorated outcome array', () => decoratedArray(plain())],
    ['null-prototype outcome array', () => decoratedArray(plain(), true)],
    ['inherited outcome', () => Object.create(plain()) as unknown],
    ['class outcome', () => new CustomRecord(plain())],
    ['outcome prototype trap', () => throwingPrototype(plain())],
    ['outcome descriptor trap', () => throwingDescriptor(plain())],
    ['rejection with inherited kind', () => Object.assign(Object.create({ kind: 'session-rejected' }) as object, { confirmed: true })],
    ['rejection with inherited confirmation', () => Object.assign(Object.create({ confirmed: true }) as object, { kind: 'session-rejected' })],
    ['decorated Space array', () => nested(decoratedArray(space))],
    ['null-prototype Space array', () => nested(decoratedArray(space, true))],
    ['inherited Space', () => nested(Object.create(space) as unknown)],
    ['class Space', () => nested(new CustomRecord(space))],
    ['Space prototype trap', () => nested(throwingPrototype(space))],
    ['Space descriptor trap', () => nested(throwingDescriptor(space))],
    ['decorated budget array', () => nestedBudget(decoratedArray(budget))],
    ['null-prototype budget array', () => nestedBudget(decoratedArray(budget, true))],
    ['inherited budget', () => nestedBudget(Object.create(budget) as unknown)],
    ['class budget', () => nestedBudget(new CustomRecord(budget))],
    ['budget prototype trap', () => nestedBudget(throwingPrototype(budget))],
    ['budget descriptor trap', () => nestedBudget(throwingDescriptor(budget))],
  ])('rejects %s without latching a session', async (_label, make) => {
    await failsAndRecovers(make());
  });

  it.each(['kind', 'space', 'displayName', 'budget', 'currency', 'limitMinor', 'confirmed'] as const)(
    'does not invoke a required %s getter', async (key) => {
      const value = plain();
      const denial = rejected();
      const target = key === 'confirmed' ? denial
        : key === 'kind' || key === 'space' ? value
        : key === 'displayName' || key === 'budget' ? value.space : value.space.budget;
      const original = Object.getOwnPropertyDescriptor(target, key)?.value as unknown;
      const getter = vi.fn(() => original);
      Object.defineProperty(target, key, { get: getter });
      await failsAndRecovers(key === 'confirmed' ? denial : value, getter);
    },
  );

  it('does not invoke a kind getter that purports to reject the session', async () => {
    const getter = vi.fn(() => 'session-rejected');
    await failsAndRecovers(Object.defineProperty(rejected(), 'kind', { get: getter }), getter);
  });

  it.each([false, true])('copies valid own values, ignoring extras, with null prototype=%s', async (nullProto) => {
    const value = plain();
    const extra = vi.fn(() => { throw new Error(SENTINEL); });
    for (const record of [value, value.space, value.space.budget]) {
      if (nullProto) Object.setPrototypeOf(record, null);
      Object.defineProperty(record, 'extra', { get: extra, enumerable: true });
    }
    const { session } = start();
    await answer(0, value);
    expect(extra).not.toHaveBeenCalled();
    expect(session.getState()).toStrictEqual({
      kind: 'authorized', space: { spaceKey: `1:${SPACE_A}`, displayName: 'Space sintético', budget: { ...budget } },
    });
    value.space.budget.limitMinor = 0;
    expect(session.getState()).toStrictEqual({
      kind: 'authorized', space: { spaceKey: `1:${SPACE_A}`, displayName: 'Space sintético', budget: { ...budget } },
    });
  });

  it.each(['timed out', 'unobserved'] as const)('ignores malformed rejection from a %s read', async (reason) => {
    vi.useFakeTimers();
    const { session, unsubscribe, set } = start();
    if (reason === 'timed out') await vi.advanceTimersByTimeAsync(SPACE_TIMEOUT_MS);
    else unsubscribe();
    const current = session.getState();
    const getter = vi.fn(() => true);
    const completion = answer(0, Object.defineProperty(rejected(), 'confirmed', { get: getter }));
    await vi.advanceTimersByTimeAsync(1);
    await completion;
    expect(session.getState()).toBe(current);
    expect(getter).not.toHaveBeenCalled();
    if (reason === 'unobserved') session.subscribe(() => undefined);
    set(contextFor({ spaceId: SPACE_B }));
    const latest = answer(answers.length - 1, plain());
    await vi.advanceTimersByTimeAsync(1);
    await latest;
    expect(session.getState().kind).toBe('authorized');
    for (const log of logs) expect(log.mock.calls).toEqual([]);
  });

  it('ignores malformed rejection after superseding a read', async () => {
    const { session, set } = start();
    set(contextFor({ spaceId: SPACE_B }));
    await answer(1, plain());
    const current = session.getState();
    const getter = vi.fn(() => true);
    await answer(0, Object.defineProperty(rejected(), 'confirmed', { get: getter }));
    expect(session.getState()).toBe(current);
    // Even an obsolete answer must not execute a required field accessor.
    expect(getter).not.toHaveBeenCalled();
    for (const log of logs) expect(log.mock.calls).toEqual([]);
  });
});
