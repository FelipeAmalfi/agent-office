import { beforeEach, describe, expect, it, vi } from 'vitest';
import { contextFor, fakePort, SPACE_A, SPACE_B, TOKEN_A } from '../../test/space-fixtures';
import type { SpaceContext } from './session-port';
import type { SpaceReader, SpaceReadOutcome, SpaceReadRequest } from './space-reader';
import { createSpaceSession, SPACE_TIMEOUT_MS } from './space-session';

// Application behavior through the port alone: no HTTP, DTO, header or React here.
interface PendingRead {
  readonly request: SpaceReadRequest;
  readonly answer: (outcome: SpaceReadOutcome) => Promise<void>;
}

let reads: PendingRead[];
beforeEach(() => { reads = []; });

const flush = () => new Promise<void>((resolve) => { setTimeout(resolve, 0); });

/** Reads stay open, even when aborted, so tests control arrival order and late answers. */
const reader: SpaceReader = {
  acceptsToken: (token): token is string => typeof token === 'string' && token !== 'refused',
  read: (request) => new Promise((resolve) => {
    reads.push({ request, answer: async (outcome) => { resolve(outcome); await flush(); } });
  }),
};

function pending(index: number): PendingRead {
  const found = reads.at(index);
  if (!found) throw new Error(`missing read ${String(index)}`);
  return found;
}

const available = (displayName = 'Space sintético'): SpaceReadOutcome => (
  { kind: 'available', space: { displayName, budget: { currency: 'BRL', limitMinor: 15_000 } } }
);
const refused: SpaceReadOutcome = { kind: 'session-rejected', confirmed: true };

function start(initial: SpaceContext | null, using = reader) {
  const fake = fakePort(initial);
  const session = createSpaceSession(fake.port, using);
  const snapshots: string[] = [];
  const unsubscribe = session.subscribe(() => { snapshots.push(JSON.stringify(session.getState())); });
  return { ...fake, session, snapshots, unsubscribe };
}

describe('Space session through its reading port', () => {
  it('reads once with the scope, the transient token and a live signal', async () => {
    const { session, snapshots } = start(contextFor());
    expect(session.getState()).toEqual({ kind: 'authorization-pending' });
    const { request, answer } = pending(0);
    expect(request).toMatchObject({ spaceId: SPACE_A, accessToken: TOKEN_A });
    expect(request.signal.aborted).toBe(false);
    await answer(available());
    expect(session.getState()).toMatchObject({ kind: 'authorized', space: { displayName: 'Space sintético' } });
    expect(snapshots.join()).not.toContain(TOKEN_A);
    expect(reads).toHaveLength(1);
  });

  it.each<[string, string, SpaceReadOutcome]>([
    ['a confirmed rejection', 'unauthenticated', refused],
    ['an unconfirmed rejection', 'error', { kind: 'session-rejected', confirmed: false }],
    ['an unavailable Space', 'authorization-denied', { kind: 'not-available' }],
    ['a failure', 'error', { kind: 'failed' }],
  ])('shows %s as %s, without a retry', async (_label, kind, outcome) => {
    const { session, set } = start(contextFor());
    await pending(0).answer(outcome);
    expect(session.getState()).toEqual({ kind });
    set(contextFor({ accessToken: () => 'rotated.token.a' }));
    expect(session.getState()).toEqual({ kind });
    expect(reads).toHaveLength(1);
  });

  it.each<[string, 'before' | 'after', SpaceReadOutcome]>([
    ['Space', 'before', available('Atrasado')], ['Space', 'after', available('Atrasado')],
    ['rejection', 'before', refused], ['rejection', 'after', refused],
  ])('ignores a superseded %s that arrives %s the current answer', async (_label, order, late) => {
    const { session, set, snapshots } = start(contextFor());
    set(contextFor({ spaceId: SPACE_B }));
    expect(pending(0).request.signal.aborted).toBe(true);
    if (order === 'before') await pending(0).answer(late);
    await pending(1).answer(available('Atual'));
    if (order === 'after') await pending(0).answer(late);
    expect(session.getState()).toMatchObject({ kind: 'authorized', space: { displayName: 'Atual' } });
    expect(snapshots.join()).not.toContain('Atrasado');
    // Not latched either: the same session can still read another Space.
    set(contextFor());
    expect(reads).toHaveLength(3);
  });

  it.each<[string, () => string | null]>([
    ['null', () => null], ['refused by the port', () => 'refused'], ['throwing', () => { throw new Error(TOKEN_A); }],
  ])('purges and reads nothing when the token becomes %s', async (_label, accessToken) => {
    const { session, set } = start(contextFor());
    await pending(0).answer(available());
    set(contextFor({ accessToken }));
    expect(session.getState()).toEqual({ kind: 'unauthenticated' });
    set(contextFor());
    set(contextFor({ accessToken }));
    expect(pending(1).request.signal.aborted).toBe(true);
    await pending(1).answer(available());
    expect(session.getState()).toEqual({ kind: 'unauthenticated' });
    expect(reads).toHaveLength(2);
  });

  it('keeps the read in flight across a rotation and uses the new token next', async () => {
    const { session, set } = start(contextFor());
    set(contextFor({ accessToken: () => 'rotated.token.a' }));
    expect(pending(0).request.signal.aborted).toBe(false);
    await pending(0).answer(available());
    expect(session.getState().kind).toBe('authorized');
    set(contextFor({ spaceId: SPACE_B, accessToken: () => 'rotated.token.a' }));
    expect(session.getState()).toEqual({ kind: 'authorization-pending' });
    expect(pending(1).request).toMatchObject({ spaceId: SPACE_B, accessToken: 'rotated.token.a' });
  });

  it('latches a rejected session until a new one', async () => {
    const { session, port, set, unsubscribe } = start(contextFor());
    await pending(0).answer(refused);
    set(contextFor({ spaceId: SPACE_B, accessToken: () => 'rotated.token.a' }));
    unsubscribe();
    const remounted = createSpaceSession(port, reader);
    remounted.subscribe(() => undefined);
    session.subscribe(() => undefined);
    expect([session.getState(), remounted.getState()]).toEqual([{ kind: 'unauthenticated' }, { kind: 'unauthenticated' }]);
    expect(reads).toHaveLength(1);
    set(contextFor({ sessionKey: 'session-b' }));
    expect(session.getState()).toEqual({ kind: 'authorization-pending' });
  });

  it('gives each load its own identity, so a draft cannot cross sessions on the same Space', async () => {
    const { session, set } = start(contextFor());
    await pending(0).answer(available());
    const first = session.getState();
    set(contextFor({ sessionKey: 'session-b' }));
    await pending(1).answer(available());
    const second = session.getState();
    if (first.kind !== 'authorized' || second.kind !== 'authorized') throw new Error('expected authorized');
    expect([first.space.spaceKey, second.space.spaceKey]).toEqual([`1:${SPACE_A}`, `2:${SPACE_A}`]);
  });

  it('aborts at the deadline and ignores the late answer', async () => {
    vi.useFakeTimers();
    const { session } = start(contextFor());
    await vi.advanceTimersByTimeAsync(SPACE_TIMEOUT_MS);
    expect(session.getState()).toEqual({ kind: 'error' });
    expect(pending(0).request.signal.aborted).toBe(true);
    void pending(0).answer(available());
    await vi.advanceTimersByTimeAsync(1);
    expect(session.getState()).toEqual({ kind: 'error' });
  });

  it('aborts, purges and leaves the port once unobserved', async () => {
    const { session, unsubscribe, listeners } = start(contextFor());
    expect(listeners.size).toBe(1);
    unsubscribe();
    expect(listeners.size).toBe(0);
    expect(pending(0).request.signal.aborted).toBe(true);
    await pending(0).answer(available());
    expect(session.getState()).toEqual({ kind: 'authorization-pending' });
  });

  it.each<[string, SpaceReader['read']]>([
    ['throws', () => { throw new Error(TOKEN_A); }],
    ['rejects', () => Promise.reject(new Error(TOKEN_A))],
  ])('turns a reader that %s into a generic error', async (_label, read) => {
    const { session } = start(contextFor(), { ...reader, read });
    await flush();
    expect(session.getState()).toEqual({ kind: 'error' });
  });
});
