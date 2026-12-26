import { act, fireEvent, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createHttpSpaceReader } from '../../api/http-space-reader';
import type { SpaceApiConfig } from '../../api/space';
import { ConnectedApp } from '../../app/ConnectedApp';
import { API, contextFor, fakePort, jsonResponse, problemResponse, SPACE_A, SPACE_B, spaceBody, TOKEN_A } from '../../test/space-fixtures';
import { MAX_REJECTED_SESSIONS } from './rejected-sessions';
import type { SessionPort, SpaceContext } from './session-port';
import { createSpaceSession as createSession, SPACE_TIMEOUT_MS } from './space-session';

/** Same composition as `ConnectedApp`: this suite covers the controller together with real HTTP parsing. */
const createSpaceSession = (port: SessionPort, config: SpaceApiConfig) => createSession(port, createHttpSpaceReader(config));

interface PendingCall {
  readonly url: string;
  readonly authorization: string | null;
  readonly signal: AbortSignal;
  readonly respond: (response: Response) => void;
}

/** Each call stays open, even when aborted, so tests control arrival order and late answers. */
let calls: PendingCall[];
beforeEach(() => {
  calls = [];
  vi.stubGlobal('fetch', vi.fn((input: URL, init: RequestInit) => new Promise<Response>((respond) => {
    if (!init.signal) throw new Error('signal required');
    calls.push({ url: input.href, authorization: new Headers(init.headers).get('Authorization'), signal: init.signal, respond });
  })));
});

function call(index: number): PendingCall {
  const found = calls.at(index);
  if (!found) throw new Error(`missing request ${String(index)}`);
  return found;
}

const flush = () => new Promise<void>((resolve) => { setTimeout(resolve, 0); });
async function respond(index: number, response: Response) {
  call(index).respond(response);
  await flush();
}

function start(initial: SpaceContext | null) {
  const fake = fakePort(initial);
  const session = createSpaceSession(fake.port, { baseUrl: API });
  const kinds: string[] = [];
  const unsubscribe = session.subscribe(() => { kinds.push(session.getState().kind); });
  return { ...fake, session, kinds, unsubscribe };
}

describe('Space session controller', () => {
  it('sends nothing before being observed or while signed out', () => {
    const { port } = fakePort(contextFor());
    expect(createSpaceSession(port, { baseUrl: API }).getState()).toEqual({ kind: 'authorization-pending' });
    expect(start(null).session.getState()).toEqual({ kind: 'unauthenticated' });
    expect(calls).toHaveLength(0);
  });

  it('goes from pending to the authorized Space', async () => {
    const { session } = start(contextFor());
    expect(session.getState()).toEqual({ kind: 'authorization-pending' });
    expect(call(0)).toMatchObject({ url: `${API}/api/v1/spaces/${SPACE_A}`, authorization: `Bearer ${TOKEN_A}` });
    await respond(0, jsonResponse(spaceBody()));
    expect(session.getState()).toMatchObject({ kind: 'authorized', space: { displayName: 'Space sintético', budget: { currency: 'BRL', limitMinor: 15_000 } } });
    expect(JSON.stringify(session.getState())).not.toContain(TOKEN_A);
  });

  it.each([[401, 'unauthenticated'], [404, 'authorization-denied'], [400, 'error'], [503, 'error']])(
    'maps %i to %s once, with no retry for the same session', async (status, kind) => {
      const { session, set } = start(contextFor());
      await respond(0, problemResponse(status));
      expect(session.getState()).toEqual({ kind });
      set(contextFor({ accessToken: () => 'rotated.token.a' }));
      await flush();
      expect(calls).toHaveLength(1);
    },
  );

  it('purges data and aborts on logout', async () => {
    const { session, set } = start(contextFor());
    await respond(0, jsonResponse(spaceBody()));
    set(null);
    expect(session.getState()).toEqual({ kind: 'unauthenticated' });
    set(contextFor({ sessionKey: 'session-b' }));
    set(null);
    expect(call(1).signal.aborted).toBe(true);
    await respond(1, jsonResponse(spaceBody()));
    expect(session.getState()).toEqual({ kind: 'unauthenticated' });
  });

  it.each<[string, Partial<SpaceContext>]>([
    ['principal', { principalKey: 'principal-b' }], ['session', { sessionKey: 'session-b' }], ['Space', { spaceId: SPACE_B }],
  ])('purges data at once and reads again when the %s changes', async (_label, change) => {
    const { session, set } = start(contextFor());
    await respond(0, jsonResponse(spaceBody()));
    const before = session.getState();
    set(contextFor({ ...change, accessToken: () => 'synthetic.token.b' }));
    expect(session.getState()).toEqual({ kind: 'authorization-pending' });
    expect(call(1).authorization).toBe('Bearer synthetic.token.b');
    await respond(1, jsonResponse(spaceBody(change.spaceId)));
    const after = session.getState();
    if (before.kind !== 'authorized' || after.kind !== 'authorized') throw new Error('expected authorized');
    expect(after.space.spaceKey).not.toBe(before.space.spaceKey);
  });

  it('ignores a late answer from the previous Space, in either order', async () => {
    const { session, set } = start(contextFor());
    set(contextFor({ spaceId: SPACE_B }));
    expect(call(0).signal.aborted).toBe(true);
    await respond(0, jsonResponse(spaceBody(SPACE_A, { displayName: 'Atrasado' })));
    expect(session.getState()).toEqual({ kind: 'authorization-pending' });
    await respond(1, jsonResponse(spaceBody(SPACE_B, { displayName: 'Atual' })));
    expect(session.getState()).toMatchObject({ space: { displayName: 'Atual' } });

    set(contextFor());
    set(contextFor({ spaceId: SPACE_B }));
    await respond(3, jsonResponse(spaceBody(SPACE_B, { displayName: 'Atual' })));
    await respond(2, problemResponse(401));
    expect(session.getState()).toMatchObject({ space: { displayName: 'Atual' } });
  });

  it('discards an answer when the adapter changed context without notifying', async () => {
    const { session, setSilently } = start(contextFor());
    setSilently(null);
    await respond(0, jsonResponse(spaceBody()));
    expect(session.getState()).toEqual({ kind: 'unauthenticated' });
  });

  it('rejects a forged answer for another Space', async () => {
    const { session } = start(contextFor());
    await respond(0, jsonResponse(spaceBody(SPACE_B)));
    expect(session.getState()).toEqual({ kind: 'error' });
  });

  it('times out to a generic error and ignores the late answer', async () => {
    vi.useFakeTimers();
    const { session } = start(contextFor());
    await vi.advanceTimersByTimeAsync(SPACE_TIMEOUT_MS);
    expect(session.getState()).toEqual({ kind: 'error' });
    expect(call(0).signal.aborted).toBe(true);
    call(0).respond(jsonResponse(spaceBody()));
    await vi.advanceTimersByTimeAsync(1);
    expect(session.getState()).toEqual({ kind: 'error' });
  });

  it('keeps nothing and leaves the port once unobserved', async () => {
    const { session, unsubscribe, listeners } = start(contextFor());
    await respond(0, jsonResponse(spaceBody()));
    unsubscribe();
    expect(session.getState()).toEqual({ kind: 'authorization-pending' });
    expect(listeners.size).toBe(0);
    session.subscribe(() => undefined)();
    expect(call(1).signal.aborted).toBe(true);
  });
});

const badTokens: [string, () => string | null][] = [
  ['null', () => null],
  ['malformed', () => 'opaque'],
  ['throwing', () => { throw new Error(TOKEN_A); }],
];

describe('token loss under the same keys', () => {
  it.each(badTokens)('purges an authorized Space when the token becomes %s', async (_label, accessToken) => {
    const { session, set } = start(contextFor());
    await respond(0, jsonResponse(spaceBody()));
    expect(() => { set(contextFor({ accessToken })); }).not.toThrow();
    expect(session.getState()).toEqual({ kind: 'unauthenticated' });
    set(contextFor({ accessToken: () => 'rotated.token.a' }));
    expect(session.getState()).toEqual({ kind: 'authorization-pending' });
    expect(call(1).authorization).toBe('Bearer rotated.token.a');
  });

  it.each(badTokens)('aborts and ignores a read in flight when the token becomes %s', async (_label, accessToken) => {
    const { session, set } = start(contextFor());
    set(contextFor({ accessToken }));
    expect(call(0).signal.aborted).toBe(true);
    expect(session.getState()).toEqual({ kind: 'unauthenticated' });
    await respond(0, jsonResponse(spaceBody()));
    expect(session.getState()).toEqual({ kind: 'unauthenticated' });
  });

  it.each(badTokens)('discards an answer when the token silently became %s', async (_label, accessToken) => {
    const { session, setSilently } = start(contextFor());
    setSilently(contextFor({ accessToken }));
    await respond(0, jsonResponse(spaceBody()));
    expect(session.getState()).toEqual({ kind: 'unauthenticated' });
  });

  it('keeps data and the read in flight across a valid rotation', async () => {
    const { session, set } = start(contextFor());
    set(contextFor({ accessToken: () => 'rotated.token.a' }));
    expect(call(0).signal.aborted).toBe(false);
    await respond(0, jsonResponse(spaceBody()));
    const before = session.getState();
    set(contextFor({ accessToken: () => 'rotated.token.b' }));
    expect(session.getState()).toBe(before);
    expect(calls).toHaveLength(1);
  });
});

describe('rejected session', () => {
  it('stays rejected across Spaces, token rotation and remounts of the same port', async () => {
    const { session, port, set, unsubscribe } = start(contextFor());
    await respond(0, problemResponse(401));
    set(contextFor({ spaceId: SPACE_B }));
    set(contextFor({ spaceId: SPACE_B, accessToken: () => 'rotated.token.a' }));
    set(null);
    set(contextFor());
    unsubscribe();
    session.subscribe(() => undefined);
    const remounted = createSpaceSession(port, { baseUrl: API });
    expect(remounted.getState()).toEqual({ kind: 'unauthenticated' });
    remounted.subscribe(() => undefined);
    expect(remounted.getState()).toEqual({ kind: 'unauthenticated' });
    expect(calls).toHaveLength(1);
  });

  it.each<[string, Partial<SpaceContext>]>([
    ['session', { sessionKey: 'session-b' }], ['principal', { principalKey: 'principal-b' }],
  ])('is released only for a new %s, and the old one stays rejected', async (_label, change) => {
    const { session, set } = start(contextFor());
    await respond(0, problemResponse(401));
    set(contextFor(change));
    await respond(1, jsonResponse(spaceBody()));
    expect(session.getState().kind).toBe('authorized');
    set(contextFor());
    expect(session.getState()).toEqual({ kind: 'unauthenticated' });
    expect(calls).toHaveLength(2);
  });

  it('is also rejected by a non-conformant 401, shown as a generic error', async () => {
    const { session, set } = start(contextFor());
    await respond(0, problemResponse(401, { 'WWW-Authenticate': '' }));
    expect(session.getState()).toEqual({ kind: 'error' });
    set(contextFor({ spaceId: SPACE_B }));
    expect(session.getState()).toEqual({ kind: 'error' });
    expect(calls).toHaveLength(1);
  });

  it.each([404, 503])('is not caused by %i, so another Space can still be read', async (status) => {
    const { session, set } = start(contextFor());
    await respond(0, problemResponse(status));
    set(contextFor({ spaceId: SPACE_B }));
    await respond(1, jsonResponse(spaceBody(SPACE_B)));
    expect(session.getState().kind).toBe('authorized');
  });

  it('is not caused by a late 401 from a superseded session', async () => {
    const { session, set } = start(contextFor());
    set(contextFor({ sessionKey: 'session-b' }));
    await respond(0, problemResponse(401));
    await respond(1, jsonResponse(spaceBody()));
    expect(session.getState().kind).toBe('authorized');
    set(contextFor({ sessionKey: 'session-b', spaceId: SPACE_B }));
    expect(calls).toHaveLength(3);
  });

  it('does not share the rejection with another adapter', async () => {
    start(contextFor());
    await respond(0, problemResponse(401));
    start(contextFor());
    expect(calls).toHaveLength(2);
  });

  it('blocks every session once the bounded memory is full', async () => {
    const { session, set } = start(null);
    for (let index = 0; index < MAX_REJECTED_SESSIONS; index++) {
      set(contextFor({ sessionKey: `session-${String(index)}` }));
      await respond(index, problemResponse(401));
    }
    set(contextFor({ sessionKey: 'one-more' }));
    expect(session.getState()).toEqual({ kind: 'error' });
    expect(calls).toHaveLength(MAX_REJECTED_SESSIONS);
  });
});

describe('failing adapter callbacks', () => {
  it('treats a throwing getContext as signed out and purges', async () => {
    const { session, port, listeners } = start(contextFor());
    await respond(0, jsonResponse(spaceBody()));
    vi.spyOn(port, 'getContext').mockImplementation(() => { throw new Error(TOKEN_A); });
    for (const listener of listeners) listener();
    expect(session.getState()).toEqual({ kind: 'unauthenticated' });
  });

  it('reads nothing when subscribe fails, even if the adapter calls back later', () => {
    let notify: () => void = () => undefined;
    const port: SessionPort = {
      getContext: () => contextFor(),
      subscribe: (listener) => { notify = listener; throw new Error(TOKEN_A); },
    };
    const session = createSpaceSession(port, { baseUrl: API });
    session.subscribe(() => undefined);
    notify();
    expect(session.getState()).toEqual({ kind: 'error' });
    expect(calls).toHaveLength(0);
  });

  it('purges and stays idle when unsubscribe fails', async () => {
    let notify: () => void = () => undefined;
    const port: SessionPort = {
      getContext: () => contextFor(),
      subscribe: (listener) => { notify = listener; return () => { throw new Error(TOKEN_A); }; },
    };
    const session = createSpaceSession(port, { baseUrl: API });
    const unsubscribe = session.subscribe(() => undefined);
    await respond(0, jsonResponse(spaceBody()));
    expect(unsubscribe).not.toThrow();
    notify();
    expect(session.getState()).toEqual({ kind: 'authorization-pending' });
    expect(calls).toHaveLength(1);
  });
});

describe('connected app with an injected synthetic port', () => {
  function renderConnected(initial: SpaceContext | null) {
    const fake = fakePort(initial);
    const view = render(
      <StrictMode><MemoryRouter initialEntries={['/orcamento']}><ConnectedApp apiBaseUrl={API} sessionPort={fake.port} /></MemoryRouter></StrictMode>,
    );
    return { ...fake, view };
  }
  const spaceCalls = () => calls.filter(({ url }) => url.includes('/spaces/'));
  async function answerLatest(response: Response) {
    await act(async () => {
      spaceCalls().at(-1)?.respond(response);
      await flush();
    });
  }

  it('loads the budget, isolates the draft per principal and clears it on logout', async () => {
    const storageWrite = vi.spyOn(Storage.prototype, 'setItem');
    try {
      const { set } = renderConnected(contextFor());
      expect(screen.getByRole('region', { name: 'Autorização pendente' })).toBeVisible();
      await answerLatest(jsonResponse(spaceBody()));
      fireEvent.change(screen.getByLabelText('Limite'), { target: { value: '99' } });

      act(() => { set(contextFor({ principalKey: 'principal-b' })); });
      expect(screen.queryByLabelText('Limite')).not.toBeInTheDocument();
      await answerLatest(jsonResponse(spaceBody()));
      expect(screen.getByLabelText('Limite')).toHaveValue('150,00');

      act(() => { set(null); });
      expect(screen.getByRole('region', { name: 'Você não está autenticado' })).toBeVisible();
      expect(screen.queryByText(/150,00/)).not.toBeInTheDocument();
      expect(document.documentElement.outerHTML).not.toContain(TOKEN_A);
      expect(document.cookie).toBe('');
      expect(storageWrite).not.toHaveBeenCalled();
    } finally {
      storageWrite.mockRestore();
    }
  });

  it.each(badTokens)('clears the DOM and the draft without logging when the token becomes %s', async (_label, accessToken) => {
    const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => vi.spyOn(console, level));
    try {
      const { set } = renderConnected(contextFor());
      await answerLatest(jsonResponse(spaceBody()));
      fireEvent.change(screen.getByLabelText('Limite'), { target: { value: '99' } });
      act(() => { set(contextFor({ accessToken })); });
      expect(screen.getByRole('region', { name: 'Você não está autenticado' })).toBeVisible();
      expect(screen.queryByLabelText('Limite')).not.toBeInTheDocument();
      act(() => { set(contextFor()); });
      await answerLatest(jsonResponse(spaceBody()));
      expect(screen.getByLabelText('Limite')).toHaveValue('150,00');
      for (const log of logs) expect(log).not.toHaveBeenCalled();
    } finally {
      for (const log of logs) log.mockRestore();
    }
  });

  it('never shows the server error text', async () => {
    renderConnected(contextFor());
    await answerLatest(problemResponse(503));
    expect(screen.getByRole('region', { name: 'Não foi possível verificar a sessão' })).toBeVisible();
    expect(screen.queryByText(/server detail/)).not.toBeInTheDocument();
  });

  it('aborts on unmount', () => {
    const { view, listeners } = renderConnected(contextFor());
    view.unmount();
    expect(spaceCalls().every(({ signal }) => signal.aborted)).toBe(true);
    expect(listeners.size).toBe(0);
  });
});
