import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LIGHT_THEME, ThemeScope } from '@agent-office/design-system';
import { describe, expect, it } from 'vitest';
import { FeedPage } from '../features/feed/FeedPage';
import type { RunsState } from '../features/mission-control/model';
import { demoSessions } from '../demo/fixtures';
import { demoReadyA } from '../demo/run-fixtures';
import { LocaleProvider } from './LocaleProvider';

const session = demoSessions.authorized.session;
const cases: readonly [RunsState, string, string, string, string][] = [
  [{ kind: 'unavailable' }, 'Resultados indisponíveis', 'Não há uma fonte de resultados disponível para este Space.', 'Results unavailable', 'There is no results source available for this Space.'],
  [{ kind: 'empty', scopeKey: 'demo-a' }, 'Nenhuma execução neste Space', 'A lista de execuções foi lida e está vazia.', 'No runs in this Space', 'The run list was read and is empty.'],
  [{ kind: 'error', scopeKey: 'demo-a' }, 'Não foi possível carregar os resultados', 'A leitura falhou. Isso não significa que a lista esteja vazia.', 'Could not load results', 'The read failed. This does not mean that the list is empty.'],
  [{ ...demoReadyA, runs: demoReadyA.runs.filter(run => run.status !== 'completed') }, 'Nenhum resultado concluído nesta lista', 'Há execuções, mas nenhuma foi concluída.', 'No completed results in this list', 'There are runs, but none have been completed.'],
];

function tree(runs: RunsState, locale = 'pt-BR') {
  return <MemoryRouter><ThemeScope theme={LIGHT_THEME}><LocaleProvider locale={locale}><FeedPage session={session} runs={runs} /></LocaleProvider></ThemeScope></MemoryRouter>;
}

describe('AO055 Feed copy characterization', () => {
  it.each(cases)('F01 preserves Portuguese state copy %#', (runs, title, detail) => {
    render(tree(runs));
    const region = screen.getByRole('region', { name: 'Resultados de execuções' });
    expect(region).toHaveClass('ao-ui-panel');
    expect(within(region).getByText('FEED')).toBeVisible();
    expect(within(region).getByText('Nenhuma fonte de notícias está conectada. Apenas resultados de execuções deste Space são exibidos.')).toBeVisible();
    expect(within(region).getByText(title)).toBeVisible();
    expect(within(region).getByText(detail)).toBeVisible();
    expect(within(region).queryByRole('article')).not.toBeInTheDocument();
    expect(within(region).getByRole('link', { name: 'Ver Mission Control' })).toHaveAttribute('href', '/execucoes');
  });

  it('F02 preserves Portuguese result cards, labels, DS classes and technical/user data', () => {
    render(tree(demoReadyA));
    const region = screen.getByRole('region', { name: 'Resultados de execuções' });
    const list = within(region).getByRole('list', { name: 'Lista de resultados concluídos' });
    const articles = within(list).getAllByRole('article');
    expect(articles).toHaveLength(1);
    const [article] = articles;
    expect(article).toHaveClass('ao-ui-panel');
    expect(within(article).getByText('RESULTADO')).toBeVisible();
    expect(within(article).getByText('Concluída')).toHaveClass('ao-ui-badge--good');
    expect(within(article).getByRole('heading', { level: 3, name: 'Execução fictícia 1' })).toBeVisible();
    expect(within(article).getByText('Fluxo')).toBeVisible();
    expect(within(article).getByText('synthetic-two-specialists@1')).toBeVisible();
    const evidence = within(article).getByRole('list', { name: 'Evidências' });
    expect(evidence.tagName).toBe('OL');
    expect(within(evidence).getAllByRole('listitem').map(item => item.textContent)).toEqual([
      'PesquisaEvidência fictícia A de pesquisa',
      'AnáliseEvidência fictícia A de análise',
    ]);
    expect(within(region).getByRole('link', { name: 'Ver Mission Control' })).toHaveClass('ao-ui-link');
  });
});

describe('AO055 Feed English presentation', () => {
  it.each(cases)('F03 localizes all state copy and accessible region names %#', (runs, _ptTitle, _ptDetail, title, detail) => {
    render(tree(runs, 'en-US'));
    const region = screen.getByRole('region', { name: 'Run results' });
    expect(within(region).getByText('No news source is connected. Only run results from this Space are displayed.')).toBeVisible();
    expect(within(region).getByText(title)).toBeVisible();
    expect(within(region).getByText(detail)).toBeVisible();
    expect(within(region).queryByRole('article')).not.toBeInTheDocument();
    expect(within(region).getByRole('link', { name: 'View Mission Control' })).toHaveAttribute('href', '/execucoes');
  });

  it('F04 changes labels only, keeping completed card order, evidence, technical values, DOM and route after switching back', () => {
    const secondCompleted = { ...demoReadyA.runs[0], runKey: 'other-completed', name: 'Outro resultado fictício' };
    const runs: RunsState = { ...demoReadyA, runs: [...demoReadyA.runs, secondCompleted] };
    const view = render(tree(runs));
    const list = screen.getByRole('list', { name: 'Lista de resultados concluídos' });
    const cards = within(list).getAllByRole('article');
    expect(cards).toHaveLength(2);
    expect(cards.map(card => within(card).getByRole('heading', { level: 3 }).textContent)).toEqual(['Execução fictícia 1', 'Outro resultado fictício']);
    const link = screen.getByRole('link', { name: 'Ver Mission Control' });
    const originalEvidence = within(cards[0]).getByRole('list', { name: 'Evidências' });
    view.rerender(tree(runs, 'en-US'));
    expect(screen.getByRole('list', { name: 'List of completed results' })).toBe(list);
    expect(within(list).getAllByRole('article')).toHaveLength(2);
    expect(within(list).getAllByRole('article')[0]).toBe(cards[0]);
    expect(within(list).getAllByRole('article')[1]).toBe(cards[1]);
    for (const [index, name] of ['Execução fictícia 1', 'Outro resultado fictício'].entries()) {
      const card = cards[index];
      expect(within(card).getByText('RESULT')).toBeVisible();
      expect(within(card).getByText('Completed')).toHaveClass('ao-ui-badge--good');
      expect(within(card).getByRole('heading', { level: 3, name })).toBeVisible();
      expect(within(card).getByText('Workflow')).toBeVisible();
      expect(within(card).getByText('synthetic-two-specialists@1')).toBeVisible();
      const evidence = within(card).getByRole('list', { name: 'Evidence' });
      expect(evidence.tagName).toBe('OL');
      expect(within(evidence).getAllByRole('listitem').map(item => item.textContent)).toEqual([
        'ResearchEvidência fictícia A de pesquisa',
        'AnalysisEvidência fictícia A de análise',
      ]);
    }
    expect(within(cards[0]).getByRole('list', { name: 'Evidence' })).toBe(originalEvidence);
    expect(screen.getByRole('link', { name: 'View Mission Control' })).toBe(link);
    expect(link).toHaveAttribute('href', '/execucoes');
    view.rerender(tree(runs));
    expect(screen.getByRole('list', { name: 'Lista de resultados concluídos' })).toBe(list);
    expect(screen.getByRole('link', { name: 'Ver Mission Control' })).toBe(link);
  });
});
