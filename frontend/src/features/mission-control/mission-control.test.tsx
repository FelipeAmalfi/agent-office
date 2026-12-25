import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../app/App';
import { demoSessions } from '../../demo/fixtures';
import { demoReadyA, demoReadyB, parseDemoRunsKey } from '../../demo/run-fixtures';
import type { SessionState } from '../session/session';
import { resolveRuns, type RunsState } from './runs';

const spaceA = demoSessions.authorized.session;
const spaceB = demoSessions['authorized-second'].session;
const runOne = /^Execução fictícia 1/;

const tree = (session?: SessionState, runs?: RunsState) => (
  <MemoryRouter initialEntries={['/execucoes']}><App session={session} runs={runs} /></MemoryRouter>
);
const detail = () => screen.getByRole('region', { name: 'Detalhe da execução' });
const list = () => screen.getByRole('region', { name: 'Lista de execuções' });
const row = (name: RegExp) => screen.getByRole('button', { name });

function expectNoRunData() {
  expect(screen.queryByText(/fictícia/)).not.toBeInTheDocument();
  expect(screen.queryByText(/synthetic-two-specialists/)).not.toBeInTheDocument();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
}

function expectNothingSelected() {
  expect(detail()).toHaveTextContent('Nenhuma execução selecionada');
  expect(detail()).not.toHaveTextContent(/Evidência fictícia/);
  for (const button of screen.getAllByRole('button')) expect(button).toHaveAttribute('aria-pressed', 'false');
}

const fetchMock = vi.fn();
const eventSource = vi.fn();
const storageWrite = vi.spyOn(Storage.prototype, 'setItem');

beforeEach(() => {
  fetchMock.mockClear();
  eventSource.mockClear();
  storageWrite.mockClear();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('EventSource', eventSource);
});

// Every scenario below is read-only: no request, stream or browser storage.
afterEach(() => {
  expect(fetchMock).not.toHaveBeenCalled();
  expect(eventSource).not.toHaveBeenCalled();
  expect(storageWrite).not.toHaveBeenCalled();
});

describe('Mission Control availability', () => {
  it('keeps the real app on an unavailable session', () => {
    render(tree());
    expect(screen.getByRole('heading', { level: 1, name: 'Mission Control' })).toBeVisible();
    expect(screen.getByRole('region', { name: 'Sessão ainda indisponível' })).toBeVisible();
    expectNoRunData();
  });

  it('reports runs as unavailable, never as empty, for an authorized Space without a source', () => {
    render(tree(spaceA));
    expect(screen.getByRole('region', { name: 'Execuções indisponíveis' })).toBeVisible();
    expect(screen.queryByText(/Nenhuma execução/)).not.toBeInTheDocument();
    expectNoRunData();
  });

  it.each([
    ['unavailable', { kind: 'unavailable' }, 'Execuções indisponíveis'],
    ['empty', { kind: 'empty', scopeKey: 'demo-a' }, 'Nenhuma execução neste Space'],
    ['a ready list without rows', { ...demoReadyA, runs: [] }, 'Nenhuma execução neste Space'],
    ['error', { kind: 'error', scopeKey: 'demo-a' }, 'Não foi possível carregar as execuções'],
  ] as const)('shows %s as its own state and exposes no run', (_label, runs, title) => {
    render(tree(spaceA, runs));
    const titles = ['Execuções indisponíveis', 'Nenhuma execução neste Space', 'Não foi possível carregar as execuções'];
    expect(titles.filter((name) => screen.queryByRole('region', { name }) !== null)).toEqual([title]);
    expectNoRunData();
  });

  it.each([
    ['unavailable', 'Sessão ainda indisponível'],
    ['unauthenticated', 'Você não está autenticado'],
    ['authorization-pending', 'Autorização pendente'],
    ['authorization-denied', 'Acesso não autorizado'],
    ['error', 'Não foi possível verificar a sessão'],
  ] as const)('denies supplied runs while the session is %s', (kind, title) => {
    render(tree({ kind }, demoReadyA));
    expect(screen.getByRole('region', { name: title })).toBeVisible();
    expectNoRunData();
  });

  it.each([
    ['ready', demoReadyB],
    ['empty', { kind: 'empty', scopeKey: 'demo-b' }],
    ['error', { kind: 'error', scopeKey: 'demo-b' }],
  ] as const)('treats runs (%s) from another scope as unavailable', (_kind, runs) => {
    render(tree(spaceA, runs));
    expect(screen.getByRole('region', { name: 'Execuções indisponíveis' })).toBeVisible();
    expectNoRunData();
  });
});

describe('Mission Control list and detail', () => {
  it('lists every status as text with nothing selected and counts only the visible list', () => {
    const view = render(tree(spaceA, demoReadyA));
    expect(within(list()).getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Execução fictícia 1Concluída',
      'Execução fictícia 2Em execução',
      'Execução fictícia 3Na fila',
      'Execução fictícia 4Falhou',
      'Execução fictícia 5Cancelada',
    ]);
    expectNothingSelected();
    const summary = () => within(screen.getByRole('region', { name: 'Resumo da lista' })).getAllByRole('definition').map((item) => item.textContent);
    expect(summary()).toEqual(['1', '1', '1', '1', '1']);
    view.rerender(tree(spaceA, { ...demoReadyA, runs: demoReadyA.runs.slice(0, 1) }));
    // Queued, running, completed, failed, canceled.
    expect(summary()).toEqual(['0', '0', '1', '0', '0']);
  });

  it('shows ordered evidence and unmeasured time and cost for the selected run', () => {
    render(tree(spaceA, demoReadyA));
    fireEvent.click(row(runOne));
    expect(row(runOne)).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByRole('button', { pressed: true })).toHaveLength(1);
    expect(within(detail()).getByRole('heading', { level: 2, name: 'Execução fictícia 1' })).toBeVisible();
    expect(detail()).toHaveTextContent('synthetic-two-specialists@1');
    expect(detail()).toHaveTextContent('Estado final');
    expect(detail()).toHaveTextContent('Tempo e custoNão medidos');
    const steps = within(detail()).getAllByRole('listitem');
    expect(steps).toHaveLength(2);
    expect(steps[0]).toHaveTextContent(/Pesquisa.*Evidência fictícia A de pesquisa/);
    expect(steps[1]).toHaveTextContent(/Análise.*Evidência fictícia A de análise/);
    fireEvent.click(row(runOne));
    expectNothingSelected();
  });

  it.each([
    [/^Execução fictícia 2/, 'Em execução', false, 1],
    [/^Execução fictícia 3/, 'Na fila', false, 0],
    [/^Execução fictícia 4/, 'Falhou', true, 1],
    [/^Execução fictícia 5/, 'Cancelada', true, 0],
  ] as const)('shows partial progress honestly for %s', (name, status, terminal, evidenceCount) => {
    render(tree(spaceA, demoReadyA));
    fireEvent.click(row(name));
    expect(detail()).toHaveTextContent(status);
    expect(detail().textContent.includes('Estado final')).toBe(terminal);
    const steps = within(detail()).getAllByRole('listitem');
    expect(steps.filter((step) => step.textContent.includes('Evidência fictícia'))).toHaveLength(evidenceCount);
    expect(steps.filter((step) => step.textContent.includes('Sem evidência registrada'))).toHaveLength(2 - evidenceCount);
  });

  it('offers only native selection buttons and no way to act on a run', () => {
    render(tree(spaceA, demoReadyA));
    fireEvent.click(row(runOne));
    const buttons = within(screen.getByRole('main')).getAllByRole('button');
    expect(buttons).toHaveLength(demoReadyA.runs.length);
    for (const button of buttons) {
      expect(button.tagName).toBe('BUTTON');
      expect(button).toHaveAttribute('type', 'button');
      expect(button).toBeEnabled();
    }
    expect(screen.queryByText(/iniciar|pausar|retomar|tentar novamente|cancelar/i)).not.toBeInTheDocument();
    expect(within(screen.getByRole('main')).queryByRole('link')).not.toBeInTheDocument();
  });

  const [completed, running, queued] = demoReadyA.runs;
  it.each([
    ['unknown status', { ...completed, status: 'paused' }],
    ['inherited status name', { ...completed, status: 'toString' }],
    ['unknown workflow', { ...completed, workflow: 'other@1' }],
    ['analysis before research', { ...running, steps: [{ task: 'analysis', evidence: 'x' }] }],
    ['repeated step', { ...completed, steps: [running.steps[0], running.steps[0]] }],
    ['completed without analysis', { ...completed, steps: running.steps }],
    ['queued with evidence', { ...queued, steps: running.steps }],
    ['running with all evidence', { ...running, steps: completed.steps }],
    ['more steps than the workflow', { ...completed, steps: [...completed.steps, { task: 'research', evidence: 'x' }] }],
  ])('rejects the whole list on %s', (_label, invalid) => {
    render(tree(spaceA, { ...demoReadyA, runs: [invalid, queued] } as unknown as RunsState));
    expect(screen.getByRole('region', { name: 'Não foi possível carregar as execuções' })).toBeVisible();
    expectNoRunData();
  });

  it('rejects a list with repeated run keys', () => {
    render(tree(spaceA, { ...demoReadyA, runs: [completed, completed] }));
    expect(screen.getByRole('region', { name: 'Não foi possível carregar as execuções' })).toBeVisible();
    expectNoRunData();
  });
});

describe('Mission Control selection lifecycle', () => {
  it('never carries a selection between Spaces with identical names and run keys', () => {
    expect(spaceB.space.displayName).toBe(spaceA.space.displayName);
    expect(demoReadyB.runs[0]?.runKey).toBe(demoReadyA.runs[0]?.runKey);
    expect(demoReadyB.runs[0]?.name).toBe(demoReadyA.runs[0]?.name);
    const view = render(tree(spaceA, demoReadyA));
    fireEvent.click(row(runOne));
    expect(detail()).toHaveTextContent('Evidência fictícia A de pesquisa');

    // The session can change before its runs do.
    view.rerender(tree(spaceB, demoReadyA));
    expectNoRunData();
    view.rerender(tree(spaceB, demoReadyB));
    expectNothingSelected();
    fireEvent.click(row(runOne));
    expect(detail()).toHaveTextContent('Evidência fictícia B de pesquisa');
    expect(screen.queryByText(/fictícia A/)).not.toBeInTheDocument();

    // Direct switch, with no intermediate state to unmount the view.
    view.rerender(tree(spaceA, demoReadyA));
    expectNothingSelected();
    expect(screen.queryByText(/fictícia B/)).not.toBeInTheDocument();
  });

  it('keeps the selection in the same scope and always shows current evidence', () => {
    const view = render(tree(spaceA, demoReadyA));
    fireEvent.click(row(/^Execução fictícia 2/));
    const updated = demoReadyA.runs.map((run) => (run.runKey === 'demo-run-2'
      ? { ...run, status: 'failed' as const, steps: [{ task: 'research' as const, evidence: 'Evidência fictícia atualizada' }] }
      : run));
    view.rerender(tree({ ...spaceA, space: { ...spaceA.space } }, { ...demoReadyA, runs: updated }));
    expect(row(/^Execução fictícia 2/)).toHaveAttribute('aria-pressed', 'true');
    expect(detail()).toHaveTextContent('Falhou');
    expect(detail()).toHaveTextContent('Evidência fictícia atualizada');
    expect(detail()).not.toHaveTextContent('Evidência fictícia A parcial');
  });

  it.each([
    ['logout', { kind: 'unauthenticated' }, demoReadyA],
    ['pending authorization', { kind: 'authorization-pending' }, demoReadyA],
    ['lost authorization', { kind: 'authorization-denied' }, demoReadyA],
    ['session error', { kind: 'error' }, demoReadyA],
    ['unavailable session', { kind: 'unavailable' }, demoReadyA],
    ['runs error', spaceA, { kind: 'error', scopeKey: 'demo-a' }],
    ['unavailable runs', spaceA, { kind: 'unavailable' }],
    ['empty runs', spaceA, { kind: 'empty', scopeKey: 'demo-a' }],
    ['a removed row', spaceA, { ...demoReadyA, runs: demoReadyA.runs.slice(1) }],
  ] as const)('clears the selection on %s and does not restore it afterwards', (_label, session, runs) => {
    const view = render(tree(spaceA, demoReadyA));
    fireEvent.click(row(runOne));
    expect(detail()).toHaveTextContent('Evidência fictícia A de pesquisa');
    view.rerender(tree(session, runs));
    expect(screen.queryByText(/Evidência fictícia/)).not.toBeInTheDocument();
    view.rerender(tree(spaceA, demoReadyA));
    expectNothingSelected();
  });

  it('starts without a selection after a remount', () => {
    const view = render(tree(spaceA, demoReadyA));
    fireEvent.click(row(runOne));
    view.unmount();
    render(tree(spaceA, demoReadyA));
    expectNothingSelected();
  });
});

describe('demo runs key', () => {
  it('falls back to unavailable for unknown or inherited names', () => {
    expect(parseDemoRunsKey('ready')).toBe('ready');
    for (const value of [null, '', 'admin', 'toString', '__proto__']) expect(parseDemoRunsKey(value)).toBe('unavailable');
  });
});


describe('Mission Control BDD: malformed read-model boundary', () => {
  const valid = demoReadyA.runs[0];
  const other = demoReadyA.runs[1];
  const sparseRows = new Array<unknown>(2);
  sparseRows[0] = valid;
  const sparseSteps = new Array<unknown>(2);
  const invalidCases: Array<[string, unknown]> = [
    ['null rows', { ...demoReadyA, runs: [valid, null] }],
    ['null run array', { ...demoReadyA, runs: null }],
    ['object run array', { ...demoReadyA, runs: { length: 0 } }],
    ['sparse run array', { ...demoReadyA, runs: sparseRows }],
    ['unknown matching discriminator', { ...demoReadyA, kind: 'unknown' }],
    ['null steps', { ...demoReadyA, runs: [{ ...valid, steps: null }, other] }],
    ['object steps', { ...demoReadyA, runs: [{ ...valid, steps: { length: 2 } }, other] }],
    ['null step', { ...demoReadyA, runs: [{ ...valid, steps: [null, valid.steps[1]] }, other] }],
    ['sparse completed steps', { ...demoReadyA, runs: [{ ...valid, steps: sparseSteps }, other] }],
    ['non-object row', { ...demoReadyA, runs: [valid, 'not-a-row'] }],
    ['object display name', { ...demoReadyA, runs: [{ ...valid, name: { label: 'private-marker' } }, other] }],
    ['null key', { ...demoReadyA, runs: [{ ...valid, runKey: null }, other] }],
    ['blank key', { ...demoReadyA, runs: [{ ...valid, runKey: '  ' }, other] }],
    ['overlong key', { ...demoReadyA, runs: [{ ...valid, runKey: 'k'.repeat(129) }, other] }],
    ['blank name', { ...demoReadyA, runs: [{ ...valid, name: '  ' }, other] }],
    ['overlong name', { ...demoReadyA, runs: [{ ...valid, name: 'n'.repeat(121) }, other] }],
    ['object evidence', { ...demoReadyA, runs: [{ ...valid, steps: [{ ...valid.steps[0], evidence: { content: 'private-marker' } }, valid.steps[1]] }, other] }],
    ['blank evidence', { ...demoReadyA, runs: [{ ...valid, steps: [{ ...valid.steps[0], evidence: ' ' }, valid.steps[1]] }, other] }],
    ['overlong evidence', { ...demoReadyA, runs: [{ ...valid, steps: [{ ...valid.steps[0], evidence: 'e'.repeat(1025) }, valid.steps[1]] }, other] }],
  ];
  it.each(invalidCases)('given matched scope and %s, when resolving, then reject the entire list', (_label, malformed) => {
    expect(resolveRuns(malformed, 'demo-a')).toEqual({ kind: 'error', scopeKey: 'demo-a' });
  });

  it('given a selected run, when the matching list becomes malformed, then clear the list and detail without rendering untrusted values', () => {
    const view = render(tree(spaceA, demoReadyA));
    fireEvent.click(row(runOne));
    expect(detail()).toHaveTextContent('Evidência fictícia A de pesquisa');
    view.rerender(tree(spaceA, { ...demoReadyA, runs: [{ ...valid, name: { label: 'private-marker' } }, other] } as unknown as RunsState));
    expect(screen.getByRole('region', { name: 'Não foi possível carregar as execuções' })).toBeVisible();
    expectNoRunData();
    expect(screen.queryByText('private-marker')).not.toBeInTheDocument();
    view.rerender(tree(spaceA, demoReadyA));
    expectNothingSelected();
  });

  it('given invalid or mismatched scope, when resolving, then be unavailable without accessing other scope rows', () => {
    for (const malformed of [null, {}, { kind: 'ready', scopeKey: 'demo-b', runs: null }, { kind: 'ready', scopeKey: null, runs: [valid] }]) {
      expect(resolveRuns(malformed, 'demo-a')).toEqual({ kind: 'unavailable' });
    }
    const readRows = vi.fn(() => { throw new Error('synthetic getter must not run'); });
    const foreign = { kind: 'ready', scopeKey: 'demo-b', get runs() { return readRows(); } };
    expect(resolveRuns(foreign, 'demo-a')).toEqual({ kind: 'unavailable' });
    expect(readRows).not.toHaveBeenCalled();
  });

  it('given matching scope with an accessor or inherited row, then reject the list without invoking a getter', () => {
    const readName = vi.fn(() => 'synthetic accessor');
    const accessorRow = { ...valid, get name() { return readName(); } };
    const inheritedRow: unknown = Object.create(valid);
    for (const row of [accessorRow, inheritedRow]) {
      expect(resolveRuns({ ...demoReadyA, runs: [row, other] }, 'demo-a')).toEqual({ kind: 'error', scopeKey: 'demo-a' });
    }
    expect(readName).not.toHaveBeenCalled();
  });

  it('given valid data carrying extra fields, when resolving, then return only known presentation fields', () => {
    const extra = { ...valid, extra: 'synthetic extra', steps: valid.steps.map((step) => ({ ...step, extra: 'synthetic extra' })) };
    expect(resolveRuns({ ...demoReadyA, extra: 'synthetic extra', runs: [extra] }, 'demo-a')).toEqual({ kind: 'ready', scopeKey: 'demo-a', runs: [valid] });
  });

  it('given valid bounded data or empty rows, when resolving, then preserve visible behavior', () => {
    const bounded = { ...valid, runKey: 'k'.repeat(128), name: 'n'.repeat(120), steps: [{ ...valid.steps[0], evidence: 'e'.repeat(1024) }, valid.steps[1]] };
    expect(resolveRuns({ ...demoReadyA, runs: [bounded] }, 'demo-a')).toEqual({ ...demoReadyA, runs: [bounded] });
    expect(resolveRuns({ ...demoReadyA, runs: [] }, 'demo-a')).toEqual({ kind: 'empty', scopeKey: 'demo-a' });
  });
});
