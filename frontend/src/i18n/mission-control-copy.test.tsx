import { render, screen, within, fireEvent } from '@testing-library/react';
import { LIGHT_THEME, ThemeScope } from '@agent-office/design-system';
import { describe, expect, it } from 'vitest';
import { MissionControlPage } from '../features/mission-control/MissionControlPage';
import type { RunsState } from '../features/mission-control/model';
import { demoSessions } from '../demo/fixtures';
import { demoReadyA } from '../demo/run-fixtures';
import { LocaleProvider } from './LocaleProvider';

const session = demoSessions.authorized.session;
const cases: readonly [RunsState, string, string, string, string][] = [
  [{ kind: 'unavailable' }, 'Execuções indisponíveis', 'Esta versão ainda não tem uma fonte de execuções. Nada foi iniciado nem simulado.', 'Runs unavailable', 'This version does not yet have a source of runs. Nothing was started or simulated.'],
  [{ kind: 'empty', scopeKey: 'demo-a' }, 'Nenhuma execução neste Space', 'A lista foi lida e está vazia.', 'No runs in this Space', 'The list was read and is empty.'],
  [{ kind: 'error', scopeKey: 'demo-a' }, 'Não foi possível carregar as execuções', 'A leitura falhou, por isso nenhuma execução é exibida. Isso não significa que a lista esteja vazia.', 'Could not load runs', 'The read failed, so no runs are displayed. This does not mean that the list is empty.'],
];
const ptStatuses = ['Na fila', 'Em execução', 'Concluída', 'Falhou', 'Cancelada'];
const enStatuses = ['Queued', 'Running', 'Completed', 'Failed', 'Canceled'];
const rowNames = ['Execução fictícia 1', 'Execução fictícia 2', 'Execução fictícia 3', 'Execução fictícia 4', 'Execução fictícia 5'];
const tones = ['good', 'accent', 'neutral', 'bad', 'neutral'];
function tree(runs: RunsState, locale = 'pt-BR') {
  return <ThemeScope theme={LIGHT_THEME}><LocaleProvider locale={locale}><MissionControlPage session={session} runs={runs} /></LocaleProvider></ThemeScope>;
}
function summaryFacts(region: HTMLElement) {
  return [...region.querySelectorAll('dt')].map((node) => [node.textContent, node.nextElementSibling?.textContent]);
}

describe('AO057 Portuguese presentation characterization', () => {
  it.each(cases)('M01 preserves Portuguese state semantics %#', (runs, title, detail) => {
    render(tree(runs));
    const region = screen.getByRole('region', { name: title });
    expect(within(region).getByRole('heading', { name: title })).toBeVisible();
    expect(within(region).getByText(detail)).toBeVisible();
  });

  it('M02 preserves summary counts and order, badges, list and empty detail', () => {
    render(tree(demoReadyA));
    const summary = screen.getByRole('region', { name: 'Resumo da lista' });
    const list = screen.getByRole('region', { name: 'Lista de execuções' });
    const detail = screen.getByRole('region', { name: 'Detalhe da execução' });
    expect(summary).toHaveClass('ao-ui-panel');
    expect(within(summary).getByText('NESTA LISTA')).toBeVisible();
    expect(summaryFacts(summary)).toEqual(ptStatuses.map(label => [label, '1']));
    expect(within(list).getByText('EXECUÇÕES')).toBeVisible();
    const rows = within(list).getAllByRole('button');
    expect(rows).toHaveLength(5);
    for (const [index, row] of rows.entries()) {
      expect(row).toHaveTextContent(rowNames[index]);
      expect(within(row).getByText(ptStatuses[[2, 1, 0, 3, 4][index]])).toHaveClass('ao-ui-badge--' + tones[index]);
      expect(row).toHaveAttribute('aria-pressed', 'false');
    }
    expect(detail).toHaveAttribute('aria-live', 'polite');
    expect(within(detail).getByText('DETALHE')).toBeVisible();
    expect(within(detail).getByRole('heading', { name: 'Nenhuma execução selecionada' })).toBeVisible();
    expect(within(detail).getByText('Escolha uma execução da lista para ver etapas e evidências.')).toBeVisible();
  });

  it('M03 preserves read-only selection, terminal note, cost and exact evidence', () => {
    render(tree(demoReadyA));
    const list = screen.getByRole('region', { name: 'Lista de execuções' });
    const detail = screen.getByRole('region', { name: 'Detalhe da execução' });
    const rows = within(list).getAllByRole('button');
    fireEvent.click(rows[0]);
    expect(rows[0]).toHaveAttribute('aria-pressed', 'true');
    expect(within(detail).getByRole('heading', { name: rowNames[0] })).toBeVisible();
    expect(within(detail).getByText('Estado final: esta execução não avança mais.')).toBeVisible();
    expect(within(detail).getByText('Concluída')).toHaveClass('ao-ui-badge--good');
    expect(summaryFacts(detail)).toEqual([['Fluxo', 'synthetic-two-specialists@1'], ['Tempo e custo', 'Não medidos']]);
    expect(within(detail).getByRole('heading', { name: 'Etapas e evidências' })).toBeVisible();
    expect(within(detail).getAllByRole('listitem').map(item => item.textContent)).toEqual(['PesquisaEvidência fictícia A de pesquisa', 'AnáliseEvidência fictícia A de análise']);
    fireEvent.click(rows[1]);
    expect(rows[0]).toHaveAttribute('aria-pressed', 'false');
    expect(rows[1]).toHaveAttribute('aria-pressed', 'true');
    expect(within(detail).queryByText('Estado final: esta execução não avança mais.')).not.toBeInTheDocument();
    expect(within(detail).getAllByRole('listitem').map(item => item.textContent)).toEqual(['PesquisaEvidência fictícia A parcial', 'AnáliseSem evidência registrada']);
    fireEvent.click(rows[1]);
    expect(rows[1]).toHaveAttribute('aria-pressed', 'false');
    expect(within(detail).getByRole('heading', { name: 'Nenhuma execução selecionada' })).toBeVisible();
  });
});

describe('AO057 English presentation', () => {
  it.each(cases)('M04 translates each state and its accessible name %#', (runs, _ptTitle, _ptDetail, title, detail) => {
    render(tree(runs, 'en-US'));
    const region = screen.getByRole('region', { name: title });
    expect(within(region).getByRole('heading', { name: title })).toBeVisible();
    expect(within(region).getByText(detail)).toBeVisible();
  });

  it('M05 translates summary, list and empty detail while retaining counts, tones and row identities', () => {
    const view = render(tree(demoReadyA));
    const summary = screen.getByRole('region', { name: 'Resumo da lista' });
    const list = screen.getByRole('region', { name: 'Lista de execuções' });
    const detail = screen.getByRole('region', { name: 'Detalhe da execução' });
    const rows = within(list).getAllByRole('button');
    view.rerender(tree(demoReadyA, 'en-US'));
    expect(screen.getByRole('region', { name: 'List summary' })).toBe(summary);
    expect(screen.getByRole('region', { name: 'Run list' })).toBe(list);
    expect(screen.getByRole('region', { name: 'Run detail' })).toBe(detail);
    expect(within(summary).getByText('IN THIS LIST')).toBeVisible();
    expect(summaryFacts(summary)).toEqual(enStatuses.map(label => [label, '1']));
    expect(within(list).getByText('RUNS')).toBeVisible();
    const current = within(list).getAllByRole('button');
    for (const [index, row] of current.entries()) {
      expect(row).toBe(rows[index]);
      expect(row).toHaveTextContent(rowNames[index]);
      expect(within(row).getByText(enStatuses[[2, 1, 0, 3, 4][index]])).toHaveClass('ao-ui-badge--' + tones[index]);
      expect(row).toHaveAttribute('aria-pressed', 'false');
    }
    expect(detail).toHaveAttribute('aria-live', 'polite');
    expect(within(detail).getByText('DETAIL')).toBeVisible();
    expect(within(detail).getByRole('heading', { name: 'No run selected' })).toBeVisible();
    expect(within(detail).getByText('Choose a run from the list to see steps and evidence.')).toBeVisible();
    view.rerender(tree(demoReadyA));
    expect(screen.getByRole('region', { name: 'Lista de execuções' })).toBe(list);
  });

  it('M06 switches language without resetting selection, data or status meaning, and retains missing evidence and unmeasured cost', () => {
    const view = render(tree(demoReadyA));
    const rows = within(screen.getByRole('region', { name: 'Lista de execuções' })).getAllByRole('button');
    const detail = screen.getByRole('region', { name: 'Detalhe da execução' });
    fireEvent.click(rows[0]);
    const evidence = within(detail).getByRole('list');
    const heading = within(detail).getByRole('heading', { name: rowNames[0] });
    view.rerender(tree(demoReadyA, 'en-US'));
    expect(screen.getByRole('region', { name: 'Run detail' })).toBe(detail);
    expect(rows[0]).toHaveAttribute('aria-pressed', 'true');
    expect(within(detail).getByRole('heading', { name: rowNames[0] })).toBe(heading);
    expect(within(detail).getByText('Final state: this run no longer progresses.')).toBeVisible();
    expect(within(detail).getByText('Completed')).toHaveClass('ao-ui-badge--good');
    expect(summaryFacts(detail)).toEqual([['Workflow', 'synthetic-two-specialists@1'], ['Time and cost', 'Not measured']]);
    expect(within(detail).getByRole('heading', { name: 'Steps and evidence' })).toBeVisible();
    expect(within(detail).getByRole('list')).toBe(evidence);
    expect(within(detail).getAllByRole('listitem').map(item => item.textContent)).toEqual(['ResearchEvidência fictícia A de pesquisa', 'AnalysisEvidência fictícia A de análise']);
    fireEvent.click(rows[1]);
    expect(rows[0]).toHaveAttribute('aria-pressed', 'false');
    expect(rows[1]).toHaveAttribute('aria-pressed', 'true');
    expect(within(detail).queryByText('Final state: this run no longer progresses.')).not.toBeInTheDocument();
    expect(within(detail).getAllByRole('listitem').map(item => item.textContent)).toEqual(['ResearchEvidência fictícia A parcial', 'AnalysisNo evidence recorded']);
    view.rerender(tree(demoReadyA));
    expect(screen.getByRole('region', { name: 'Detalhe da execução' })).toBe(detail);
    expect(rows[1]).toHaveAttribute('aria-pressed', 'true');
    expect(within(detail).getAllByRole('listitem').map(item => item.textContent)).toEqual(['PesquisaEvidência fictícia A parcial', 'AnáliseSem evidência registrada']);
    fireEvent.click(rows[1]);
    expect(within(detail).getByRole('heading', { name: 'Nenhuma execução selecionada' })).toBeVisible();
  });
});
