import { render, screen, fireEvent, within } from '@testing-library/react';
import { HashRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { DemoApp } from '../DemoApp';
import { LocaleContext } from '../../i18n/locale-context';
import type { Locale } from '../../i18n/catalog';
import { atlas } from './planning-example';
import type { PlanningFixture } from './planning-example';
import { projectMarkdownPreview } from './markdown-preview';
import { atlasRevision4 } from './comparison-example';
import * as revisionComparison from './revision-comparison';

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


describe('AO044 pure projection identity and absence rules', () => {
  it('returns identical frozen lines for the same frozen fixture', () => {
    expect(Object.isFrozen(atlas)).toBe(true);
    expect(Object.isFrozen(atlas.steps)).toBe(true);
    expect(atlas.steps.every(Object.isFrozen)).toBe(true);
    expect(Object.isFrozen(atlas.openQuestion)).toBe(true);
    const first = projectMarkdownPreview(atlas);
    expect(first).toEqual({ kind: 'available', lines: expectedMarkdownLines });
    expect(projectMarkdownPreview(atlas)).toEqual(first);
    if (first.kind === 'available') expect(Object.isFrozen(first.lines)).toBe(true);
  });

  it('keeps explicit absence and duplicate labels without inventing identities', () => {
    const fixture = {
      ...atlas,
      description: null,
      openQuestion: null,
      steps: [
        { id: 'example-step-a', title: 'Mesmo título' },
        { id: 'example-step-b', title: 'Mesmo título' },
      ],
    };
    expect(projectMarkdownPreview(fixture)).toEqual({
      kind: 'available',
      lines: [
        '# Projeto Atlas fictício', 'Fonte ilustrativa: atlas-example', 'Versão de origem: Revisão 3',
        '## Objetivo', 'Não informado', '## Etapas',
        '1. example-step-a — Mesmo título', '2. example-step-b — Mesmo título',
        '## Pendências', 'Nenhuma pendência informada',
      ],
    });
  });

  it('rejects missing, empty or repeated identities, invalid version and broken references without partial result', () => {
    const [{ id: stepId }] = atlas.steps;
    const invalid: PlanningFixture[] = [
      { ...atlas, id: '' },
      { ...atlas, id: undefined } as unknown as PlanningFixture,
      { ...atlas, id: 'atlas-example\n' },
      { ...atlas, version: '' },
      { ...atlas, version: 'Revisão 0' },
      { ...atlas, version: 'Revisão 3\n' },
      { ...atlas, version: 'Sem versão' },
      { ...atlas, steps: [{ id: '', title: 'Etapa' }] },
      { ...atlas, steps: [{ title: 'Etapa sem ID' }] } as unknown as PlanningFixture,
      { ...atlas, steps: [...atlas.steps, { id: stepId, title: 'Outro título' }] },
      { ...atlas, steps: [{ id: atlas.id, title: 'Colisão de identidade' }] },
      { ...atlas, openQuestion: { id: '', text: 'Pergunta', stepId: null } },
      { ...atlas, openQuestion: { id: stepId, text: 'Pergunta', stepId: null } },
      { ...atlas, openQuestion: { id: 'question-example', text: 'Pergunta', stepId: 'unknown-step' } },
    ];
    for (const fixture of invalid) expect(projectMarkdownPreview(fixture)).toEqual({ kind: 'unavailable' });
    expect(projectMarkdownPreview({ ...atlas, openQuestion: { id: 'question-example', text: 'Pergunta', stepId } }).kind).toBe('available');
  });
});

describe('AO044 explicit empty steps and linked fictional question', () => {
  it('labels an empty step sequence instead of presenting an unexplained gap', () => {
    expect(projectMarkdownPreview({ ...atlas, steps: [], openQuestion: null })).toEqual({
      kind: 'available',
      lines: [
        '# Projeto Atlas fictício', 'Fonte ilustrativa: atlas-example', 'Versão de origem: Revisão 3',
        '## Objetivo',
        'Planejamento de uma biblioteca de livros fictícia: organizar as ideias antes de detalhar o projeto.',
        '## Etapas', 'Nenhuma etapa informada', '## Pendências', 'Nenhuma pendência informada',
      ],
    });
  });

  it('includes only the existing explicit step ID when a question has a valid reference', () => {
    const stepId = atlas.steps[1].id;
    const result = projectMarkdownPreview({
      ...atlas,
      openQuestion: { id: 'question-example', text: 'Pergunta fictícia', stepId },
    });
    expect(result).toEqual({
      kind: 'available',
      lines: [...expectedMarkdownLines.slice(0, -1), '- question-example — Pergunta fictícia (Etapa: atlas-step-requirements)'],
    });
  });
});

describe('AO044 closed fixture text validation', () => {
  it.each(['', '  \t', 'Linha\nOutra', 'Linha\rOutra', 'Linha\u2028Outra', 'Linha\u2029Outra'])(
    'rejects blank or multiline title, objective, step title and question text (%j)',
    value => {
      const invalid: PlanningFixture[] = [
        { ...atlas, title: value },
        { ...atlas, description: value },
        { ...atlas, steps: [{ id: 'step-example', title: value }] },
        { ...atlas, openQuestion: { id: 'question-example', text: value, stepId: null } },
      ];
      for (const fixture of invalid) expect(projectMarkdownPreview(fixture)).toEqual({ kind: 'unavailable' });
    },
  );
});

const comparisonRegion = 'Comparação ilustrativa de revisões';
const comparisonBoundary = 'Duas revisões fictícias, não aprovadas; não representa histórico real.';
const expectedComparisonLines = [
  'Fonte ilustrativa: atlas-example',
  'Versão anterior: Revisão 3',
  'Versão seguinte: Revisão 4',
  'Objetivo anterior: Planejamento de uma biblioteca de livros fictícia: organizar as ideias antes de detalhar o projeto.',
  'Objetivo seguinte: Organizar as ideias da biblioteca fictícia e registrar sua revisão documental.',
  'Etapa removida: atlas-step-decisions — Documentar decisões',
  'Etapa alterada: atlas-step-objective — Definir objetivo → Refinar objetivo',
  'Etapa adicionada: atlas-step-summary — Registrar resumo',
  'Ordem relativa anterior: atlas-step-objective, atlas-step-requirements',
  'Ordem relativa seguinte: atlas-step-requirements, atlas-step-objective',
  'Pendência anterior: atlas-question-categories — Quais categorias de livros serão incluídas no exemplo? (Etapa: Não informada)',
  'Pendência seguinte: atlas-question-categories — Quais categorias de livros serão incluídas no exemplo? (Etapa: atlas-step-requirements)',
];

function expectComparison() {
  const panel = screen.getByRole('region', { name: comparisonRegion });
  expect(within(panel).getByText('Somente leitura')).toBeVisible();
  expect(Array.from(panel.querySelectorAll('p')).map(line => line.textContent)).toEqual([
    comparisonBoundary, ...expectedComparisonLines,
  ]);
  expect(Array.from(panel.querySelectorAll('p')).every(line => line.childElementCount === 0)).toBe(true);
  expect(Boolean(markdownPanel().compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
  expect(screen.getAllByRole('combobox')).toHaveLength(2);
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
}

function expectNoPlanningData() {
  for (const name of [comparisonRegion, markdownRegion, 'Descrição', 'Pendências']) {
    expect(screen.queryByRole('region', { name })).not.toBeInTheDocument();
  }
  expect(screen.queryByRole('list', { name: 'Fluxo de planejamento' })).not.toBeInTheDocument();
  for (const line of [comparisonBoundary, ...expectedComparisonLines, ...expectedMarkdownLines]) {
    expect(screen.queryByText(line)).not.toBeInTheDocument();
  }
}

describe('AO047 comparison of two closed fictional revisions', () => {
  it('R01 shows exact literal ordered changes after the existing Markdown preview, with no actions', () => {
    open('?vista=whiteboard');
    expectComparison();
    expectMarkdown();
    expect(within(screen.getByRole('region', { name: 'Descrição' })).getByText('Revisão 3')).toBeVisible();
  });

  it('R02 removes every fixture line in empty/unavailable states and restores unchanged data in both themes', () => {
    open('?vista=whiteboard');
    const initialUrl = window.location.href;
    const scenario = screen.getByRole('combobox', { name: 'Cenário da prévia' });
    const theme = screen.getByRole('combobox', { name: 'Tema da prévia' });
    for (const state of ['empty', 'unavailable']) {
      fireEvent.change(scenario, { target: { value: state } });
      expectNoPlanningData();
      fireEvent.change(theme, { target: { value: 'dark' } });
      expectNoPlanningData();
      fireEvent.change(scenario, { target: { value: 'populated' } });
      expectComparison();
      expectMarkdown();
      fireEvent.change(theme, { target: { value: 'light' } });
      expectComparison();
    }
    expect(window.location.href).toBe(initialUrl);
  });

  it('R03 hides all planning data if the fixed comparison is unavailable and restores only on valid return', () => {
    const compare = vi.spyOn(revisionComparison, 'comparePlanningRevisions').mockReturnValue({ kind: 'unavailable' });
    try {
      open('?vista=whiteboard');
      expect(compare).toHaveBeenCalledWith(atlas, atlasRevision4);
      expect(screen.getByRole('alert')).toHaveTextContent('Prévia indisponível. Nenhum dado está sendo carregado.');
      expectNoPlanningData();
    } finally {
      compare.mockRestore();
    }
    const scenario = screen.getByRole('combobox', { name: 'Cenário da prévia' });
    fireEvent.change(scenario, { target: { value: 'empty' } });
    fireEvent.change(scenario, { target: { value: 'populated' } });
    expectComparison();
    expectMarkdown();
  });
});

describe('AO063 translates only Whiteboard presentation chrome', () => {
  function localized(locale: Locale) {
    return <LocaleContext.Provider value={locale}><HashRouter><DemoApp /></HashRouter></LocaleContext.Provider>;
  }

  function openLocalized(locale: Locale) {
    window.history.replaceState(null, '', '/demo.html?vista=whiteboard#/whiteboard');
    return render(localized(locale));
  }

  function expectEnglishContent() {
    expect(screen.getByRole('heading', { level: 1, name: 'Whiteboard · Projeto Atlas fictício' })).toBeVisible();
    expect(screen.getByRole('complementary', { name: 'Demo mode' })).toBeVisible();
    expect(screen.getByText('Local preview — fictitious data; no editing or execution.')).toBeVisible();
    expect(screen.getByText('Build · demonstration')).toBeVisible();
    expect(screen.getByText('Static planning view. This is not an editable board.')).toBeVisible();
    expect(screen.getByRole('combobox', { name: 'Preview scenario' })).toBeVisible();
    expect(screen.getByRole('combobox', { name: 'Preview theme' })).toBeVisible();
    expect(screen.getByRole('option', { name: 'Example flow' })).toBeVisible();
    expect(screen.getByRole('option', { name: 'Empty' })).toBeVisible();
    expect(screen.getByRole('option', { name: 'Unavailable' })).toBeVisible();
    expect(screen.getByRole('option', { name: 'Light' })).toBeVisible();
    expect(screen.getByRole('option', { name: 'Dark' })).toBeVisible();
    const flow = screen.getByRole('list', { name: 'Planning flow' });
    expect(within(flow).getAllByRole('listitem').map(item => item.textContent)).toEqual(atlas.steps.map(step => step.title));
    expect(screen.getByRole('region', { name: 'Description' })).toHaveTextContent('Example version');
    expect(screen.getByRole('region', { name: 'Description' })).toHaveTextContent('Objective');
    expect(screen.getByRole('region', { name: 'Description' })).toHaveTextContent(atlas.version);
    expect(screen.getByRole('region', { name: 'Description' })).toHaveTextContent(atlas.description ?? '');
    expect(screen.getByRole('region', { name: 'Open questions' })).toHaveTextContent('Open');
    expect(screen.getByRole('region', { name: 'Open questions' })).toHaveTextContent(atlas.openQuestion?.text ?? '');
    const markdown = screen.getByRole('region', { name: 'Markdown specification preview' });
    const comparison = screen.getByRole('region', { name: 'Illustrative revision comparison' });
    expect(Array.from(markdown.querySelectorAll('p')).map(line => line.textContent)).toEqual([
      'Fictitious sample, not approved, read-only.', ...expectedMarkdownLines,
    ]);
    expect(Array.from(comparison.querySelectorAll('p')).map(line => line.textContent)).toEqual([
      'Two fictitious revisions, not approved; this does not represent real history.', ...expectedComparisonLines,
    ]);
    expect(within(markdown).getByText('Read-only')).toBeVisible();
    expect(within(comparison).getByText('Read-only')).toBeVisible();
    expect(screen.getAllByRole('combobox')).toHaveLength(2);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  }

  it('W01 presents English chrome and byte-identical document and comparison lines', () => {
    openLocalized('en-US');
    expectEnglishContent();
  });

  it('W02 translates empty and unavailable states and restores all content without resetting theme or locale', () => {
    const { rerender } = openLocalized('pt-BR');
    const scenario = screen.getByRole('combobox', { name: 'Cenário da prévia' });
    fireEvent.change(scenario, { target: { value: 'empty' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Tema da prévia' }), { target: { value: 'dark' } });
    rerender(localized('en-US'));
    expect(screen.getByRole('combobox', { name: 'Preview scenario' })).toHaveValue('empty');
    expect(screen.getByRole('combobox', { name: 'Preview theme' })).toHaveValue('dark');
    expect(screen.getByRole('heading', { name: 'No fictitious flow' })).toBeVisible();
    expect(screen.getByText('There are no steps in this local sample.')).toBeVisible();
    for (const line of [...expectedMarkdownLines, ...expectedComparisonLines]) expect(screen.queryByText(line)).not.toBeInTheDocument();
    fireEvent.change(scenario, { target: { value: 'unavailable' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Preview unavailable. No data is being loaded.');
    for (const line of [...expectedMarkdownLines, ...expectedComparisonLines]) expect(screen.queryByText(line)).not.toBeInTheDocument();
    expect(screen.getAllByRole('combobox')).toHaveLength(2);
    fireEvent.change(scenario, { target: { value: 'populated' } });
    expectEnglishContent();
    rerender(localized('pt-BR'));
    expectComparison();
    expectMarkdown();
    expect(screen.getByRole('combobox', { name: 'Tema da prévia' })).toHaveValue('dark');
  });

  it('W03 shows no fixture data while the comparison is unavailable in English', () => {
    const compare = vi.spyOn(revisionComparison, 'comparePlanningRevisions').mockReturnValue({ kind: 'unavailable' });
    try {
      openLocalized('en-US');
      expect(screen.getByRole('alert')).toHaveTextContent('Preview unavailable. No data is being loaded.');
      for (const line of [...expectedMarkdownLines, ...expectedComparisonLines]) expect(screen.queryByText(line)).not.toBeInTheDocument();
    } finally {
      compare.mockRestore();
    }
    fireEvent.change(screen.getByRole('combobox', { name: 'Preview scenario' }), { target: { value: 'empty' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Preview scenario' }), { target: { value: 'populated' } });
    expectEnglishContent();
  });
});
