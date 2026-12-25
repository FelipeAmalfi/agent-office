import { act, fireEvent, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConnectedApp } from '../../app/ConnectedApp';
import { API, contextFor, fakePort, jsonResponse, SPACE_A, SPACE_B, spaceBody, TOKEN_A } from '../../test/space-fixtures';
import type { SpaceContext } from './session-port';
import { createSpaceSession, SPACE_TIMEOUT_MS } from './space-session';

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
      await respond(0, jsonResponse({}, { status }));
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
    await respond(2, jsonResponse({}, { status: 401 }));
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

  it('never shows the server error text', async () => {
    renderConnected(contextFor());
    await answerLatest(jsonResponse({ title: 'server detail' }, { status: 503 }));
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
