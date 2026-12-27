import { render, screen, fireEvent, within } from '@testing-library/react';
import { HashRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { DemoApp } from '../DemoApp';

function open(search: string) {
  window.history.replaceState(null, '', '/demo.html' + search + '#/whiteboard');
  render(<HashRouter><DemoApp /></HashRouter>);
}

describe('AO035 isolated planning preview', () => {
  it('shows a synthetic read-only planning flow in order', () => {
    open('?vista=whiteboard');
    expect(screen.getByRole('heading', { level: 1, name: 'Whiteboard · Projeto Atlas fictício' })).toBeVisible();
    expect(screen.getByText('Prévia local — dados fictícios; sem editar ou executar.')).toBeVisible();
    expect(screen.getByText('Revisão 3')).toBeVisible();
    const list = screen.getByRole('list', { name: 'Fluxo de planejamento' });
    expect(list.tagName).toBe('OL');
    expect(within(list).getAllByRole('listitem').map(item => item.textContent)).toEqual([
      'Definir objetivo', 'Organizar requisitos', 'Documentar decisões',
    ]);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows explicit empty and unavailable states without fabricated steps', () => {
    open('?vista=whiteboard');
    const select = screen.getByRole('combobox', { name: 'Cenário da prévia' });
    fireEvent.change(select, { target: { value: 'empty' } });
    expect(screen.getByRole('heading', { name: 'Nenhum fluxo fictício' })).toBeVisible();
    expect(screen.queryByRole('list', { name: 'Fluxo de planejamento' })).not.toBeInTheDocument();
    fireEvent.change(select, { target: { value: 'unavailable' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Prévia indisponível');
    expect(screen.queryByText('Revisão 3')).not.toBeInTheDocument();
  });

  it('changes only preview presentation when selecting the theme', () => {
    open('?vista=whiteboard');
    const select = screen.getByRole('combobox', { name: 'Tema da prévia' });
    fireEvent.change(select, { target: { value: 'dark' } });
    expect(screen.getByRole('main').closest('.ao-ui')).toHaveAttribute('data-ao-theme', 'dark');
    expect(screen.getByText('Revisão 3')).toBeVisible();
  });

  it.each(['other', 'whiteboard&vista=whiteboard'])('leaves the existing demo unchanged for %s', (value) => {
    open('?vista=' + value);
    expect(screen.queryByText('Prévia local — dados fictícios; sem editar ou executar.')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Whiteboard em preparação' })).toBeVisible();
  });
});

const markdownRegion = 'Prévia de especificação Markdown';
const markdownBoundary = 'Amostra fictícia, não aprovada, somente leitura.';
const expectedMarkdownLines = [
  '# Projeto Atlas fictício',
  'Fonte ilustrativa: atlas-example',
  'Versão de origem: Revisão 3',
  '## Objetivo',
  'Planejamento de uma biblioteca de livros fictícia: organizar as ideias antes de detalhar o projeto.',
  '## Etapas',
  '1. atlas-step-objective — Definir objetivo',
  '2. atlas-step-requirements — Organizar requisitos',
  '3. atlas-step-decisions — Documentar decisões',
  '## Pendências',
  '- atlas-question-categories — Quais categorias de livros serão incluídas no exemplo?',
];

function markdownPanel() {
  return screen.getByRole('region', { name: markdownRegion });
}

function expectMarkdown() {
  const panel = within(markdownPanel());
  expect(panel.getByText(markdownBoundary)).toBeVisible();
  expect(expectedMarkdownLines.map(line => panel.getByText(line).textContent)).toEqual(expectedMarkdownLines);
  expect(panel.queryByRole('link')).not.toBeInTheDocument();
  expect(panel.queryByRole('button')).not.toBeInTheDocument();
  expect(panel.queryByRole('heading', { name: '# Projeto Atlas fictício' })).not.toBeInTheDocument();
}

describe('AO044 deterministic local Markdown specification preview', () => {
  it('S01/S02 presents literal, ordered lines with fixed source identity and version', () => {
    open('?vista=whiteboard');
    const panel = markdownPanel();
    expectMarkdown();
    expect(Array.from(panel.querySelectorAll('p')).map(line => line.textContent)).toEqual([
      markdownBoundary, ...expectedMarkdownLines,
    ]);
    expect(screen.getAllByRole('combobox')).toHaveLength(2);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('S03/S04 removes the preview and its lines in empty/unavailable states and restores unchanged source', () => {
    open('?vista=whiteboard');
    const initialUrl = window.location.href;
    const scenario = screen.getByRole('combobox', { name: 'Cenário da prévia' });
    const theme = screen.getByRole('combobox', { name: 'Tema da prévia' });
    for (const state of ['empty', 'unavailable']) {
      fireEvent.change(scenario, { target: { value: state } });
      expect(screen.queryByRole('region', { name: markdownRegion })).not.toBeInTheDocument();
      for (const line of expectedMarkdownLines) expect(screen.queryByText(line)).not.toBeInTheDocument();
      expect(screen.queryByText(markdownBoundary)).not.toBeInTheDocument();
    }
    fireEvent.change(theme, { target: { value: 'dark' } });
    expect(screen.queryByRole('region', { name: markdownRegion })).not.toBeInTheDocument();
    fireEvent.change(scenario, { target: { value: 'populated' } });
    expectMarkdown();
    expect(window.location.href).toBe(initialUrl);
  });
});
