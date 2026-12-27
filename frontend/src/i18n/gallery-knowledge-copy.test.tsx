import { fireEvent, render, screen, within } from '@testing-library/react';
import { DARK_THEME, LIGHT_THEME } from '@agent-office/design-system';
import { describe, expect, it, vi } from 'vitest';
import { GalleryShell } from '../demo/shared/GalleryShell';
import { KnowledgePreview } from '../demo/knowledge/KnowledgePreview';
import { LocaleProvider } from './LocaleProvider';

function knowledge(locale: 'pt-BR' | 'en-US' = 'pt-BR') {
  return <LocaleProvider locale={locale}><KnowledgePreview theme={LIGHT_THEME} /></LocaleProvider>;
}

const pt = {
  banner: 'Modo demonstração',
  scenario: 'Cenário da prévia',
  theme: 'Tema da prévia',
  themes: ['Claro', 'Escuro'],
  scenarios: ['Fonte de exemplo', 'Vazio', 'Indisponível'],
  text: [
    'Prévia local — fontes fictícias; sem busca ou acesso real.',
    'Biblioteca · prévia visual',
    'Conhecimento · demonstração',
    'Catálogo estático de fontes inventadas. Não representa uma busca, acesso ou autorização.',
    'Limites do conhecimento',
    'Conhecimento informa; memória sugere; propostas não autorizam ações.',
    'Esta amostra não contém memória de experiências, regras vigentes ou resultados de recuperação.',
  ],
  catalog: 'Catálogo de fontes',
  reference: 'Detalhe de referência fictícia',
  labels: ['Amostra', 'Space de exemplo', 'Origem fictícia', 'Classificação de exemplo', 'Atualização ilustrativa', 'Somente leitura', 'Versão de exemplo', 'Localização ilustrativa', 'Trecho ilustrativo', 'Referência inventada, não verificada e sem fonte externa.'],
  empty: 'Nenhuma fonte fictícia',
  emptyDetail: 'Não há documentos nesta amostra local.',
  unavailable: 'Prévia indisponível. Nenhum dado está sendo carregado.',
};
const en = {
  banner: 'Demo mode',
  scenario: 'Preview scenario',
  theme: 'Preview theme',
  themes: ['Light', 'Dark'],
  scenarios: ['Example source', 'Empty', 'Unavailable'],
  text: [
    'Local preview — fictitious sources; no real search or access.',
    'Library · visual preview',
    'Knowledge · demo',
    'Static catalogue of invented sources. It does not represent search, access or authorization.',
    'Knowledge boundaries',
    'Knowledge informs; memory suggests; proposals do not authorize actions.',
    'This sample contains no experience memory, active rules or retrieval results.',
  ],
  catalog: 'Source catalogue',
  reference: 'Fictitious reference detail',
  labels: ['Sample', 'Example Space', 'Fictitious origin', 'Example classification', 'Illustrative update', 'Read only', 'Example version', 'Illustrative location', 'Illustrative excerpt', 'Invented, unverified reference with no external source.'],
  empty: 'No fictitious sources',
  emptyDetail: 'There are no documents in this local sample.',
  unavailable: 'Preview unavailable. No data is being loaded.',
};

const fixtureText = [
  'Guia da biblioteca Aurora fictícia', 'Space Aurora fictício', 'Revisão 2',
  'Documento local inventado', 'Exemplo sintético', 'Amostra de atualização',
  'Capítulo fictício 1, seção 2', 'A biblioteca de exemplo agrupa livros por assunto.',
] as const;

function expectNoActions() {
  expect(screen.getAllByRole('combobox')).toHaveLength(2);
  for (const role of ['button', 'link', 'textbox']) expect(screen.queryByRole(role)).not.toBeInTheDocument();
}

function expectKnowledgeCopy(copy: typeof pt) {
  const banner = screen.getByRole('complementary', { name: copy.banner });
  expect(banner).toHaveClass('demo-banner');
  const scenario = within(banner).getByRole('combobox', { name: copy.scenario });
  const theme = within(banner).getByRole('combobox', { name: copy.theme });
  expect(within(scenario).getAllByRole('option').map(option => [(option as HTMLOptionElement).value, option.textContent])).toEqual([
    ['populated', copy.scenarios[0]], ['empty', copy.scenarios[1]], ['unavailable', copy.scenarios[2]],
  ]);
  expect(within(theme).getAllByRole('option').map(option => [(option as HTMLOptionElement).value, option.textContent])).toEqual([
    ['light', copy.themes[0]], ['dark', copy.themes[1]],
  ]);
  for (const value of copy.text) expect(screen.getByText(value)).toBeVisible();
  expectNoActions();
  return { scenario, theme };
}

function expectSource(copy: typeof pt) {
  const source = screen.getByRole('region', { name: copy.catalog });
  const reference = screen.getByRole('region', { name: copy.reference });
  expect(source).toHaveAttribute('aria-labelledby', 'knowledge-catalog-title');
  expect(reference).toHaveAttribute('aria-labelledby', 'knowledge-reference-title');
  expect(source).toHaveClass('ao-ui-panel');
  expect(reference).toHaveClass('ao-ui-panel');
  for (const value of copy.labels) expect(screen.getByText(value)).toBeVisible();
  for (const value of fixtureText) expect(screen.getByText(value)).toBeVisible();
  return source;
}

function expectAbsentSource() {
  for (const value of fixtureText) expect(screen.queryByText(value)).not.toBeInTheDocument();
}

describe('AO059 focused gallery and Knowledge presentation', () => {
  it('K01 preserves all Portuguese populated labels, accessible names and data exactly', () => {
    render(knowledge());
    expectKnowledgeCopy(pt);
    expectSource(pt);
  });

  it('K02 preserves Portuguese empty and unavailable distinction and theme state', () => {
    render(knowledge());
    const { scenario, theme } = expectKnowledgeCopy(pt);
    fireEvent.change(scenario, { target: { value: 'empty' } });
    fireEvent.change(theme, { target: { value: 'dark' } });
    expect(screen.getByRole('heading', { name: pt.empty })).toBeVisible();
    expect(screen.getByText(pt.emptyDetail)).toBeVisible();
    expectAbsentSource();
    expect(theme.closest('.ao-ui')).toHaveAttribute('data-ao-theme', 'dark');
    fireEvent.change(scenario, { target: { value: 'unavailable' } });
    expect(screen.getByRole('alert')).toHaveTextContent(pt.unavailable);
    expect(screen.queryByText(pt.empty)).not.toBeInTheDocument();
    expectAbsentSource();
    fireEvent.change(scenario, { target: { value: 'populated' } });
    expectSource(pt);
  });

  it('K03 translates English populated presentation, not fixture text or read-only controls', () => {
    render(knowledge('en-US'));
    expectKnowledgeCopy(en);
    expectSource(en);
  });

  it('K04 translates the English empty and unavailable presentation without conflation', () => {
    render(knowledge('en-US'));
    const { scenario } = expectKnowledgeCopy(en);
    fireEvent.change(scenario, { target: { value: 'empty' } });
    expect(screen.getByRole('heading', { name: en.empty })).toBeVisible();
    expect(screen.getByText(en.emptyDetail)).toBeVisible();
    expectAbsentSource();
    fireEvent.change(scenario, { target: { value: 'unavailable' } });
    expect(screen.getByRole('alert')).toHaveTextContent(en.unavailable);
    expect(screen.queryByText(en.empty)).not.toBeInTheDocument();
    expectAbsentSource();
  });

  it('K05 retains DOM, theme and selected scenario across controlled locale round trip', () => {
    const view = render(knowledge());
    const { scenario, theme } = expectKnowledgeCopy(pt);
    const source = expectSource(pt);
    view.rerender(knowledge('en-US'));
    expect(expectSource(en)).toBe(source);
    expect(expectKnowledgeCopy(en)).toEqual({ scenario, theme });
    fireEvent.change(scenario, { target: { value: 'empty' } });
    fireEvent.change(theme, { target: { value: 'dark' } });
    view.rerender(knowledge());
    expect(expectKnowledgeCopy(pt)).toEqual({ scenario, theme });
    expect(scenario).toHaveValue('empty');
    expect(theme).toHaveValue('dark');
    expect(theme.closest('.ao-ui')).toHaveAttribute('data-ao-theme', 'dark');
    expect(screen.getByText(pt.emptyDetail)).toBeVisible();
    expectAbsentSource();
  });

  it('K06 localizes only five shell-owned labels; preserves caller text, theme, values and handlers', () => {
    const onThemeChange = vi.fn();
    const onScenarioChange = vi.fn();
    const tree = (locale: 'pt-BR' | 'en-US') => <LocaleProvider locale={locale}><GalleryShell
      selectedTheme={DARK_THEME} themeControlName="theme-caller" onThemeChange={onThemeChange}
      scenarioControlName="scenario-caller" scenario="b" scenarioOptions={[{ value: 'a', label: 'Rótulo A' }, { value: 'b', label: 'Rótulo B' }]}
      onScenarioChange={onScenarioChange} banner="Aviso do chamador" eyebrow="Seção do chamador"
      title="Título do chamador" description="Descrição do chamador"><p>Conteúdo do chamador</p></GalleryShell></LocaleProvider>;
    const view = render(tree('pt-BR'));
    const banner = screen.getByRole('complementary', { name: pt.banner });
    const scenario = within(banner).getByRole('combobox', { name: pt.scenario });
    const theme = within(banner).getByRole('combobox', { name: pt.theme });
    expect(within(theme).getAllByRole('option').map(option => option.textContent)).toEqual(pt.themes);
    view.rerender(tree('en-US'));
    expect(screen.getByRole('complementary', { name: en.banner })).toBe(banner);
    expect(within(banner).getByRole('combobox', { name: en.scenario })).toBe(scenario);
    expect(within(banner).getByRole('combobox', { name: en.theme })).toBe(theme);
    expect(scenario).toHaveAttribute('name', 'scenario-caller');
    expect(theme).toHaveAttribute('name', 'theme-caller');
    expect(scenario).toHaveValue('b');
    expect(theme).toHaveValue('dark');
    expect(theme.closest('.ao-ui')).toHaveAttribute('data-ao-theme', 'dark');
    expect(within(scenario).getAllByRole('option').map(option => [(option as HTMLOptionElement).value, option.textContent])).toEqual([['a', 'Rótulo A'], ['b', 'Rótulo B']]);
    expect(within(theme).getAllByRole('option').map(option => [(option as HTMLOptionElement).value, option.textContent])).toEqual([['light', 'Light'], ['dark', 'Dark']]);
    for (const text of ['Aviso do chamador', 'Seção do chamador', 'Título do chamador', 'Descrição do chamador', 'Conteúdo do chamador']) expect(screen.getByText(text)).toBeVisible();
    fireEvent.change(scenario, { target: { value: 'a' } });
    fireEvent.change(theme, { target: { value: 'light' } });
    expect(onScenarioChange).toHaveBeenCalledExactlyOnceWith('a');
    expect(onThemeChange).toHaveBeenCalledExactlyOnceWith('light');
    expectNoActions();
  });
});
