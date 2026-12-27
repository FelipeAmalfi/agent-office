import { fireEvent, render, screen, within } from '@testing-library/react';
import { HashRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { DemoApp } from '../DemoApp';
import { SettingsContent } from './SettingsPreview';
import { settingsExamples, duplicateSettingsExamples, resolveSettingsDetail } from './settings-example';

const aurora = 'Categoria Aurora (exemplo)';
const brisa = 'Categoria Brisa (exemplo)';
const heading = 'Configurações · demonstração';
const banner = 'Prévia local — categorias fictícias; sem alteração de configurações reais.';
const selectCategory = (name: string, ordinal: number) =>
  screen.getByRole('button', { name: `Selecionar ${name} — categoria ${String(ordinal)} de 2` });

function open(search = '?vista=configuracoes') {
  window.history.replaceState(null, '', '/demo.html' + search + '#/configuracoes');
  return render(<HashRouter><DemoApp /></HashRouter>);
}

function detail() {
  return within(screen.getByRole('region', { name: 'Detalhe da categoria fictícia' }));
}

describe('AO042 Settings local read-only preview', () => {
  it('C01/C04 opens the first category and then renders only the selected details', () => {
    open();
    expect(screen.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    expect(screen.getByText(banner)).toBeVisible();
    expect(detail().getByText('Somente leitura')).toBeVisible();
    expect(detail().getByText('Nenhuma configuração pode ser alterada nesta prévia.')).toBeVisible();
    expect(screen.getByRole('region', { name: 'Categorias fictícias' })).toBeVisible();
    const initialUrl = window.location.href;
    expect(selectCategory(aurora, 1)).toHaveAttribute('aria-pressed', 'true');
    expect(selectCategory(aurora, 1)).toHaveTextContent('Selecionado');
    expect(selectCategory(brisa, 2)).toHaveAttribute('aria-pressed', 'false');
    expect(detail().getByText(aurora)).toBeVisible();
    expect(detail().getByText('Descrição de um índice inventado.')).toBeVisible();
    fireEvent.click(selectCategory(brisa, 2));
    expect(selectCategory(aurora, 1)).toHaveAttribute('aria-pressed', 'false');
    expect(selectCategory(brisa, 2)).toHaveAttribute('aria-pressed', 'true');
    expect(detail().getByText(brisa)).toBeVisible();
    expect(detail().getByText('Descrição de categorias inventadas.')).toBeVisible();
    expect(detail().getByText('Não informado')).toBeVisible();
    expect(detail().queryByText('Descrição de um índice inventado.')).not.toBeInTheDocument();
    expect(window.location.href).toBe(initialUrl);
    expect(screen.getAllByRole('button')).toHaveLength(2);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
    expect(screen.getAllByRole('combobox')).toHaveLength(2);
  });

  it('C02 distinguishes coincident names and public attributes from identity', () => {
    open();
    const scenario = screen.getByRole('combobox', { name: 'Cenário da prévia' });
    fireEvent.change(scenario, { target: { value: 'duplicates' } });
    const first = selectCategory(aurora, 1);
    const second = selectCategory(aurora, 2);
    const catalogue = within(screen.getByRole('region', { name: 'Categorias fictícias' }));
    expect(catalogue.getAllByText('Organização ilustrativa')).toHaveLength(2);
    expect(catalogue.getAllByText('Exemplo de registro descritivo.')).toHaveLength(2);
    expect(first).toHaveAttribute('aria-pressed', 'true');
    expect(detail().getByText('Descrição de um índice inventado.')).toBeVisible();
    expect(detail().getByText('Nota de uma biblioteca fictícia.')).toBeVisible();
    fireEvent.click(second);
    expect(first).toHaveAttribute('aria-pressed', 'false');
    expect(second).toHaveAttribute('aria-pressed', 'true');
    expect(second).toHaveTextContent('Selecionado');
    expect(screen.getAllByRole('button')).toHaveLength(2);
    expect(detail().getByText('Descrição de verbetes fictícios.')).toBeVisible();
    expect(detail().getByText('Nota de outro acervo inventado.')).toBeVisible();
    expect(detail().queryByText('Descrição de um índice inventado.')).not.toBeInTheDocument();
    expect(detail().queryByText('Nota de uma biblioteca fictícia.')).not.toBeInTheDocument();
  });

  it('C08 accepts exact local identity and hides all content on invalid or repeated IDs', () => {
    const first = settingsExamples[0];
    expect(resolveSettingsDetail(settingsExamples, first.id)).toBe(first);
    expect(Object.isFrozen(settingsExamples)).toBe(true);
    expect(Object.isFrozen(duplicateSettingsExamples)).toBe(true);
    expect(Object.isFrozen(first)).toBe(true);
    expect(duplicateSettingsExamples.every(Object.isFrozen)).toBe(true);
    expect(resolveSettingsDetail([{ ...first, id: '' }, first], first.id)).toBeUndefined();
    expect(resolveSettingsDetail([first, settingsExamples[1], settingsExamples[1]], first.id)).toBeUndefined();
    const { rerender } = render(<SettingsContent examples={settingsExamples} selectedId={first.id} onSelect={() => undefined} />);
    expect(detail().getByText(aurora)).toBeVisible();
    for (const id of [undefined, null, '', 1, {}, 'example-category-A', 'unknown']) {
      rerender(<SettingsContent examples={settingsExamples} selectedId={id} onSelect={() => undefined} />);
      expect(screen.getByRole('alert')).toHaveTextContent('Prévia indisponível');
      expect(screen.queryByText(aurora)).not.toBeInTheDocument();
      expect(screen.queryByText(brisa)).not.toBeInTheDocument();
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
    }
    rerender(<SettingsContent examples={[first, { ...first, note: 'Outra nota fictícia.' }]} selectedId={first.id} onSelect={() => undefined} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Prévia indisponível');
    expect(screen.queryByText(aurora)).not.toBeInTheDocument();
    expect(screen.queryByText('Outra nota fictícia.')).not.toBeInTheDocument();
    rerender(<SettingsContent examples={[{ ...first, topic: null, note: null }]} selectedId={first.id} onSelect={() => undefined} />);
    expect(detail().getAllByText('Não informado')).toHaveLength(2);
  });

  it.each([
    ['loading', 'Carregando prévia local', 'status'],
    ['empty', 'Nenhuma categoria fictícia', 'heading'],
    ['unavailable', 'Prévia indisponível', 'alert'],
  ])('C03 suppresses previous content in %s and resets on return', (value, message, role) => {
    open();
    fireEvent.click(selectCategory(brisa, 2));
    const scenario = screen.getByRole('combobox', { name: 'Cenário da prévia' });
    fireEvent.change(scenario, { target: { value } });
    expect(role === 'heading' ? screen.getByRole(role, { name: message }) : screen.getByRole(role)).toHaveTextContent(message);
    expect(screen.queryByRole('region', { name: 'Detalhe da categoria fictícia' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Categorias fictícias' })).not.toBeInTheDocument();
    expect(screen.queryByText(brisa)).not.toBeInTheDocument();
    expect(screen.queryByText(aurora)).not.toBeInTheDocument();
    expect(screen.queryByText('Descrição de categorias inventadas.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    fireEvent.change(scenario, { target: { value: 'populated' } });
    expect(selectCategory(aurora, 1)).toHaveAttribute('aria-pressed', 'true');
  });

  it.each(['', '?vista=Configuracoes', '?vista=Configurações', '?vista=invalid', '?vista=configuracoes&vista=configuracoes', '?vista=configuracoes&vista=whiteboard', '?vista=conhecimento&vista=configuracoes', '?vista=projetos&vista=configuracoes', '?vista=agentes&vista=configuracoes', '?vista=aprovacoes&vista=configuracoes'])('C06 preserves default for %s', search => {
    open(search);
    expect(screen.getByRole('heading', { name: 'Configurações gerais em preparação' })).toBeVisible();
    expect(screen.getByRole('combobox', { name: /^Estado$/ })).toBeVisible();
    expect(screen.queryByRole('heading', { name: heading })).not.toBeInTheDocument();
  });
});
