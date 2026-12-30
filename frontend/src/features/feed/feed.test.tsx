import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../app/App';
import { demoSessions } from '../../demo/fixtures';
import { demoReadyA, demoReadyB } from '../../demo/run-fixtures';
import { resolveRuns, type RunView, type RunsState } from '../mission-control/model';
import type { SessionState } from '../session/session';

vi.mock('../mission-control/model', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../mission-control/model')>();
  return { ...actual, resolveRuns: vi.fn(actual.resolveRuns) };
});
const spaceA = demoSessions.authorized.session;
const spaceB = demoSessions['authorized-second'].session;
const blocked = [
  ['unavailable', 'Sessão ainda indisponível'], ['unauthenticated', 'Você não está autenticado'],
  ['authorization-pending', 'Autorização pendente'], ['authorization-denied', 'Acesso não autorizado'],
  ['error', 'Não foi possível verificar a sessão'],
] as const;
const tree = (session?: SessionState, runs?: RunsState) => (
  <MemoryRouter initialEntries={['/feed']}><App session={session} runs={runs} /></MemoryRouter>
);
const main = () => within(screen.getByRole('main'));
const feed = () => main().getByRole('region', { name: 'Resultados de execuções' });
const cards = () => within(feed()).getAllByRole('article');
const completed = (name: string, key: string, suffix: string): RunView => ({
  runKey: key, name, workflow: 'synthetic-two-specialists@1', status: 'completed',
  steps: [{ task: 'research', evidence: `Pesquisa ${suffix}` }, { task: 'analysis', evidence: `Análise ${suffix}` }],
});
const readOnlyEffects = ['fetch', 'EventSource', 'WebSocket', 'XMLHttpRequest', 'sendBeacon'] as const;
const effects = Object.fromEntries(readOnlyEffects.map((name) => [name, vi.fn()]));
const storageWrites = vi.spyOn(Storage.prototype, 'setItem');
const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) => vi.spyOn(console, name));

beforeEach(() => {
  vi.mocked(resolveRuns).mockClear();
  storageWrites.mockClear();
  for (const log of logs) log.mockClear();
  for (const [name, effect] of Object.entries(effects)) {
    effect.mockReset();
    if (name !== 'sendBeacon') vi.stubGlobal(name, effect);
  }
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator) as Navigator, { sendBeacon: effects.sendBeacon }));
});
afterEach(() => {
  expect(storageWrites).not.toHaveBeenCalled();
  expect([localStorage.length, sessionStorage.length, document.cookie]).toEqual([0, 0, '']);
  for (const log of logs) expect(log).not.toHaveBeenCalled();
  for (const effect of Object.values(effects)) expect(effect).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

function noResults() {
  expect(main().queryByRole('article')).not.toBeInTheDocument();
  expect(main().queryByText(/Evidência fictícia|synthetic-two-specialists/)).not.toBeInTheDocument();
  expect(main().queryByRole('button')).not.toBeInTheDocument();
}

describe('AO-210 F1–F6 read-only Feed', () => {
  it.each(blocked)('F1 Given session %s and untrusted runs, when /feed opens, then only session notice and no resolver read', (kind, title) => {
    const getter = vi.fn(() => { throw Error('synthetic secret'); });
    const malicious = Object.defineProperty({ scopeKey: 'demo-a' }, 'runs', { get: getter }) as unknown as RunsState;
    render(tree({ kind }, malicious));
    expect(main().getByRole('region', { name: title })).toBeVisible();
    expect(main().getAllByRole('region')).toHaveLength(1);
    expect(main().queryByRole('link')).not.toBeInTheDocument();
    expect(resolveRuns).not.toHaveBeenCalled();
    expect(getter).not.toHaveBeenCalled();
    noResults();
  });

  it('F1 Given the real default app, when /feed opens then no simulated news or result', () => {
    render(tree());
    expect(main().getByRole('heading', { level: 1, name: 'Feed' })).toBeVisible();
    expect(main().getByRole('region', { name: 'Sessão ainda indisponível' })).toBeVisible();
    expect(main().queryByText(/Feed em preparação/)).not.toBeInTheDocument();
    noResults();
  });

  it.each([
    ['unavailable', { kind: 'unavailable' }, 'Resultados indisponíveis'],
    ['empty', { kind: 'empty', scopeKey: 'demo-a' }, 'Nenhuma execução neste Space'],
    ['ready empty', { ...demoReadyA, runs: [] }, 'Nenhuma execução neste Space'],
    ['error', { kind: 'error', scopeKey: 'demo-a' }, 'Não foi possível carregar os resultados'],
    ['mismatch ready', demoReadyB, 'Resultados indisponíveis'],
    ['mismatch empty', { kind: 'empty', scopeKey: 'demo-b' }, 'Resultados indisponíveis'],
    ['mismatch error', { kind: 'error', scopeKey: 'demo-b' }, 'Resultados indisponíveis'],
    ['no completed', { ...demoReadyA, runs: demoReadyA.runs.slice(1) }, 'Nenhum resultado concluído nesta lista'],
  ] as const)('F2 Given %s, when loading results, then distinct truthful state (mismatch generic)', (_label, runs, title) => {
    render(tree(spaceA, runs));
    expect(main().getByRole('region', { name: title })).toBeVisible();
    expect(feed()).toHaveTextContent(/Nenhuma fonte de notícias está conectada/i);
    expect(resolveRuns).toHaveBeenCalledExactlyOnceWith(runs, 'demo-a');
    noResults();
  });

  it('F3 Given a mixed list, when Feed opens, then only completed cards in input order with both validated evidence steps', () => {
    const mixed = { ...demoReadyA, runs: [completed('Zeta', 'opaque-z', 'Z'), ...demoReadyA.runs, completed('Alfa', 'opaque-a', 'A')] };
    const { container } = render(tree(spaceA, mixed));
    expect(cards().map((card) => within(card).getByRole('heading', { level: 3 }).textContent)).toEqual(['Zeta', 'Execução fictícia 1', 'Alfa']);
    for (const card of cards()) {
      expect(card).toHaveTextContent('Concluída');
      expect(card).toHaveTextContent('synthetic-two-specialists@1');
      const steps = within(card).getAllByRole('listitem');
      expect(steps).toHaveLength(2);
      expect(steps[0]).toHaveTextContent('Pesquisa');
      expect(steps[1]).toHaveTextContent('Análise');
    }
    expect(cards()[0]).toHaveTextContent('Pesquisa Z');
    expect(cards()[0]).toHaveTextContent('Análise Z');
    expect(main().queryByText(/Evidência fictícia A parcial|antes da falha|Execução fictícia [2-5]/)).not.toBeInTheDocument();
    expect(container.querySelector('main')?.innerHTML).not.toMatch(/opaque-z|opaque-a|demo-a|demo-run-1/);
    expect(main().getAllByRole('link')).toEqual([main().getByRole('link', { name: 'Ver Mission Control' })]);
    expect(main().getByRole('link', { name: 'Ver Mission Control' })).toHaveAttribute('href', '/execucoes');
    expect(main().queryByRole('button')).not.toBeInTheDocument();
    expect(resolveRuns).toHaveBeenCalledExactlyOnceWith(mixed, 'demo-a');
  });

  it('F4 Given new scope, blocked or unavailable state, when rerendered, then prior results disappear synchronously', () => {
    const runA = completed('Mesmo nome', 'same-key', 'OLD-CANARY');
    const runB = completed('Mesmo nome', 'same-key', 'NEW-CANARY');
    const view = render(tree(spaceA, { ...demoReadyA, runs: [runA] }));
    expect(feed()).toHaveTextContent('OLD-CANARY');
    view.rerender(tree(spaceB, { ...demoReadyA, runs: [runA] }));
    noResults();
    expect(main().queryByText(/OLD-CANARY/)).not.toBeInTheDocument();
    view.rerender(tree(spaceB, { ...demoReadyB, runs: [runB] }));
    expect(feed()).toHaveTextContent('NEW-CANARY');
    expect(main().queryByText(/OLD-CANARY/)).not.toBeInTheDocument();
    for (const [kind] of blocked) {
      view.rerender(tree({ kind }, { ...demoReadyB, runs: [runB] }));
      expect(main().queryByText(/NEW-CANARY|OLD-CANARY/)).not.toBeInTheDocument();
    }
  });

  it('F4 Given mismatched scope with accessor payload, when Feed opens, then do not touch any run data', () => {
    const getter = vi.fn(() => { throw Error('synthetic'); });
    const runs = Object.defineProperty({ kind: 'ready', scopeKey: 'demo-b' }, 'runs', { get: getter }) as unknown as RunsState;
    render(tree(spaceA, runs));
    expect(main().getByRole('region', { name: 'Resultados indisponíveis' })).toBeVisible();
    expect(getter).not.toHaveBeenCalled();
    noResults();
  });

  it.each(['duplicate', 'sparse', 'wrong steps', 'accessor', 'inherited', 'proxy', 'wrong workflow', 'invalid status', 'missing evidence'] as const)('F5 Given malformed %s data, then reject the whole list and never render the valid prefix', (kind) => {
    const valid = completed('SAFE-PREFIX', 'run-a', 'CANARY');
    const invalid = completed('BAD', 'run-b', 'SECRET');
    const accessor = vi.fn(() => 'BAD');
    let items: unknown[] = [valid, invalid];
    switch (kind) {
      case 'duplicate': items = [valid, { ...invalid, runKey: valid.runKey }]; break;
      case 'sparse': items = Array<unknown>(2); items[0] = valid; break;
      case 'wrong steps': items = [valid, { ...invalid, steps: [invalid.steps[1], invalid.steps[0]] }]; break;
      case 'accessor': items = [valid, Object.defineProperty({ ...invalid }, 'name', { get: accessor })]; break;
      case 'inherited': items = [valid, Object.create(invalid) as unknown]; break;
      case 'proxy': items = [valid, new Proxy(invalid, { getOwnPropertyDescriptor() { throw Error('synthetic secret'); } })]; break;
      case 'wrong workflow': items = [valid, { ...invalid, workflow: 'bad' }]; break;
      case 'invalid status': items = [valid, { ...invalid, status: 'unknown' }]; break;
      case 'missing evidence': items = [valid, { ...invalid, steps: [{ task: 'research', evidence: 'OK' }, { task: 'analysis', evidence: '' }] }]; break;
    }
    const view = render(tree(spaceA, { ...demoReadyA, runs: items } as unknown as RunsState));
    expect(main().getByRole('region', { name: 'Não foi possível carregar os resultados' })).toBeVisible();
    expect(main().queryByText(/SAFE-PREFIX|CANARY|SECRET|synthetic secret/)).not.toBeInTheDocument();
    expect(accessor).not.toHaveBeenCalled();
    noResults();
    view.rerender(tree(spaceA, { ...demoReadyA, runs: [valid] }));
    expect(cards()).toHaveLength(1);
    expect(cards()[0]).toHaveTextContent('SAFE-PREFIX');
  });

  it('F6 Given markup and URL-looking strings in a valid result, then React displays text only and safe internal navigation', () => {
    const marker = '<img src=x onerror=alert(1)>';
    const run = completed(marker, 'private-key', 'https://example.invalid/path');
    const { container } = render(tree(spaceA, { ...demoReadyA, runs: [run] }));
    expect(cards()[0]).toHaveTextContent(marker);
    expect(cards()[0]).toHaveTextContent('https://example.invalid/path');
    expect(container.querySelector('main img')).toBeNull();
    expect(container.querySelector('main a[href^="http"]')).toBeNull();
    expect(container.querySelector('main')?.innerHTML).not.toContain('private-key');
    fireEvent.click(main().getByRole('link', { name: 'Ver Mission Control' }));
    expect(main().getByRole('heading', { level: 1, name: 'Mission Control' })).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Resultados de execuções' })).not.toBeInTheDocument();
  });
});
