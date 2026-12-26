import { StrictMode } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { App } from './App';

// Characterizes the liveness indicator through the real App and HTTP client; only `fetch` is replaced.
const API_A = 'https://a.example.test';
const API_B = 'https://b.example.test';
const RETRY = '<button aria-label="Tentar verificar API novamente" type="button" class="ao-ui-button ao-ui-button--text">Tentar novamente</button>';

const healthy = () => new Response(JSON.stringify({ status: 'ok' }));

function markup(state: string, label: string, detail: string, retry: string) {
  const tone = state === "online" ? "good" : state === "checking" ? "accent" : state === "local" ? "neutral" : "bad";
  return '<div class="connection"><div class="connection__status" role="status" aria-live="polite" aria-atomic="true">'
    + `<span class="ao-ui-badge ao-ui-badge--${tone} connection__label connection__label--${state}"><span class="ao-ui-status-dot ao-ui-status-dot--${tone}" aria-hidden="true"></span>${label}</span>`
    + `<p class="connection__detail">${detail}</p></div>${retry}</div>`;
}

interface Call {
  readonly url: string;
  readonly init: RequestInit;
  readonly signal: AbortSignal;
  readonly resolve: (response: Response) => void;
  readonly reject: (error: Error) => void;
}

/** Every request stays pending until the test answers it, even when aborted: the worst late answer. */
function pendingFetch() {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', (url: URL, init: RequestInit) => new Promise<Response>((resolve, reject) => {
    if (!init.signal) throw new Error('expected a signal');
    calls.push({ url: url.href, init, signal: init.signal, resolve, reject });
  }));
  return calls;
}

function at(calls: readonly Call[], index: number): Call {
  const call = calls.at(index);
  if (!call) throw new Error(`expected request ${String(index)}`);
  return call;
}

const app = (apiBaseUrl?: string) => <MemoryRouter><App apiBaseUrl={apiBaseUrl} /></MemoryRouter>;
const shown = () => document.querySelector('.connection')?.outerHTML;
const label = () => document.querySelector('.connection__label')?.textContent;
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const answer = (action: () => void) => act(async () => { action(); await vi.advanceTimersByTimeAsync(0); });

let consoleSpies: MockInstance[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  consoleSpies = (['debug', 'error', 'info', 'log', 'warn'] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => undefined));
});

afterEach(() => {
  for (const spy of consoleSpies) expect(spy).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});

describe('App liveness indicator', () => {
  it.each([['missing', undefined], ['empty', ''], ['blank', ' \t ']])('stays local without any request when the URL is %s', async (_, url) => {
    const calls = pendingFetch();
    render(app(url));
    await advance(6000);
    expect(shown()).toBe(markup('local', 'Modo local', 'A URL da API não foi configurada.', ''));
    expect(calls).toHaveLength(0);
  });

  it.each([
    ['checking', API_A, undefined, 'Verificando API', 'Aguardando a resposta de saúde.', ''],
    ['online', API_A, healthy, 'API respondeu', 'Liveness não comprova prontidão, autenticação ou disponibilidade dos recursos do escritório.', ''],
    ['unavailable', API_A, () => new Response('{}', { status: 503 }), 'API indisponível', 'Não foi possível verificar a API. Confirme a URL e tente novamente.', RETRY],
    ['response', API_A, () => new Response('{}'), 'Resposta inválida', 'A API respondeu fora do contrato de saúde esperado.', RETRY],
    ['configuration', 'file:///tmp/a', undefined, 'URL de API inválida', 'A URL configurada deve usar HTTP ou HTTPS, sem credenciais.', RETRY],
  ])('keeps the exact markup of the %s state', async (state, url, respond, text, detail, retry) => {
    const calls = pendingFetch();
    render(app(url));
    await answer(() => { if (respond) at(calls, 0).resolve(respond()); });
    expect(shown()).toBe(markup(state, text, detail, retry));
  });

  it('treats a network failure as unavailable, without showing its cause', async () => {
    const calls = pendingFetch();
    render(app(API_A));
    await answer(() => { at(calls, 0).reject(new TypeError('private-cause')); });
    expect(label()).toBe('API indisponível');
    expect(document.body.innerHTML).not.toContain('private-cause');
  });

  it('sends the same anonymous request', () => {
    const calls = pendingFetch();
    render(app(' https://a.example.test/gateway/ '));
    expect(calls).toHaveLength(1);
    const { url, init, signal } = at(calls, 0);
    expect(url).toBe('https://a.example.test/gateway/health');
    expect(init).toEqual({ method: 'GET', headers: { Accept: 'application/json' }, credentials: 'omit', cache: 'no-store', redirect: 'error', signal });
  });

  it('does not ask again while navigating', async () => {
    const calls = pendingFetch();
    render(app(API_A));
    fireEvent.click(screen.getByRole('link', { name: 'Escritório' }));
    await answer(() => { at(calls, 0).resolve(healthy()); });
    fireEvent.click(screen.getByRole('link', { name: 'Agentes' }));
    await advance(6000);
    expect(screen.getByRole('heading', { level: 1, name: 'Agentes' })).toBeVisible();
    expect(label()).toBe('API respondeu');
    expect(calls).toHaveLength(1);
  });

  it.each([
    ['success', (call: Call) => { call.resolve(healthy()); }],
    ['malformed body', (call: Call) => { call.resolve(new Response('{}')); }],
    ['failure', (call: Call) => { call.reject(new Error('late')); }],
  ])('aborts at five seconds and ignores a late %s', async (_, respond) => {
    const calls = pendingFetch();
    render(app(API_A));
    await advance(4999);
    expect(label()).toBe('Verificando API');
    expect(at(calls, 0).signal.aborted).toBe(false);
    await advance(1);
    const timeout = markup('timeout', 'Tempo limite da API', 'Não houve resposta dentro de cinco segundos.', RETRY);
    expect(shown()).toBe(timeout);
    expect(at(calls, 0).signal.aborted).toBe(true);
    await answer(() => { respond(at(calls, 0)); });
    expect(shown()).toBe(timeout);
    expect(calls).toHaveLength(1);
  });

  it('gives a retry its own deadline and ignores the superseded answer', async () => {
    const calls = pendingFetch();
    render(app(API_A));
    await advance(5000);
    fireEvent.click(screen.getByRole('button', { name: 'Tentar verificar API novamente' }));
    expect(label()).toBe('Verificando API');
    expect(calls).toHaveLength(2);
    await answer(() => { at(calls, 0).resolve(healthy()); });
    expect(label()).toBe('Verificando API');
    await advance(4999);
    expect(label()).toBe('Verificando API');
    expect(at(calls, 1).signal.aborted).toBe(false);
    await answer(() => { at(calls, 1).resolve(healthy()); });
    expect(label()).toBe('API respondeu');
    await advance(6000);
    expect(label()).toBe('API respondeu');
  });

  it('aborts and leaves nothing behind on unmount', async () => {
    const calls = pendingFetch();
    const view = render(app(API_A));
    view.unmount();
    expect(at(calls, 0).signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    await answer(() => { at(calls, 0).resolve(healthy()); });
    expect(calls).toHaveLength(1);
  });

  it('cleans up the discarded StrictMode read', async () => {
    const calls = pendingFetch();
    const view = render(<StrictMode>{app(API_A)}</StrictMode>);
    expect(calls.map((call) => call.signal.aborted)).toEqual([true, false]);
    await answer(() => { at(calls, 0).resolve(new Response('{}')); });
    expect(label()).toBe('Verificando API');
    await answer(() => { at(calls, 1).resolve(healthy()); });
    expect(label()).toBe('API respondeu');
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('starts afresh from A to B', async () => {
    const calls = pendingFetch();
    const view = render(app(API_A));
    view.rerender(app(API_B));
    expect(calls.map((call) => [call.url, call.signal.aborted])).toEqual([[`${API_A}/health`, true], [`${API_B}/health`, false]]);
    await answer(() => { at(calls, 0).resolve(healthy()); });
    expect(label()).toBe('Verificando API');
    await answer(() => { at(calls, 1).resolve(new Response('{}')); });
    expect(label()).toBe('Resposta inválida');
  });

  it('starts afresh from A to empty to A', async () => {
    const calls = pendingFetch();
    const view = render(app(API_A));
    await answer(() => { at(calls, 0).resolve(healthy()); });
    view.rerender(app(API_A));
    expect(calls).toHaveLength(1);
    view.rerender(app(''));
    expect(label()).toBe('Modo local');
    view.rerender(app(API_A));
    expect(label()).toBe('Verificando API');
    expect(calls).toHaveLength(2);
    await answer(() => { at(calls, 1).reject(new Error('down')); });
    expect(label()).toBe('API indisponível');
  });
});
