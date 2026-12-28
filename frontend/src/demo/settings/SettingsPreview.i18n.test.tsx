import { LIGHT_THEME } from '@agent-office/design-system';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { resolveMessage } from '../../i18n/catalog';
import { SettingsContent, SettingsPreview } from './SettingsPreview';
import { formatSettingsSelection } from './settings-copy';
import { settingsExamples } from './settings-example';

const first = settingsExamples[0];
const second = settingsExamples[1];
const tree = (locale: unknown) => <LocaleProvider locale={locale}><SettingsPreview theme={LIGHT_THEME} /></LocaleProvider>;
const label = (title: string, index: number) => `Select ${title} — category ${String(index)} of 2`;

describe('AO060 settings preview presentation', () => {
  it('S01 preserves Portuguese heading, local fixture and selection copy', () => {
    render(tree('pt-BR'));
    expect(screen.getByRole('heading', { name: 'Configurações · demonstração' })).toBeVisible();
    expect(screen.getByText('Prévia local — categorias fictícias; sem alteração de configurações reais.')).toBeVisible();
    expect(screen.getByRole('button', { name: `Selecionar ${first.title} — categoria 1 de 2` })).toHaveAttribute('aria-pressed', 'true');
    expect(within(screen.getByRole('region', { name: 'Detalhe da categoria fictícia' })).getByText(first.title)).toBeVisible();
  });

  it('S02 localizes English copy and preserves all recorded fixture literals', () => {
    render(tree('en-US'));
    expect(screen.getByRole('heading', { name: 'Settings · demonstration' })).toBeVisible();
    expect(screen.getByText('Local preview — fictional categories; no changes to real settings.')).toBeVisible();
    expect(screen.getByRole('region', { name: 'Fictional categories' })).toBeVisible();
    const detail = within(screen.getByRole('region', { name: 'Fictional category details' }));
    expect(detail.getByText('Read-only')).toBeVisible();
    expect(detail.getByText('No settings can be changed in this preview.')).toBeVisible();
    expect(detail.getByText(first.title)).toBeVisible();
    expect(detail.getByText(first.summary)).toBeVisible();
    expect(detail.getByText(first.category)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: label(second.title, 2) }));
    expect(detail.getByText('Not provided')).toBeVisible();
    expect(detail.getByText('Descrição de categorias inventadas.')).toBeVisible();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });

  it('S03 maintains exact selection, DOM and focus on locale change with matching titles', () => {
    const view = render(tree('pt-BR'));
    const scenario = screen.getByRole('combobox', { name: 'Cenário da prévia' });
    fireEvent.change(scenario, { target: { value: 'duplicates' } });
    const theme = screen.getByRole('combobox', { name: 'Tema da prévia' });
    fireEvent.change(theme, { target: { value: 'dark' } });
    const chosen = screen.getByRole('button', { name: `Selecionar ${first.title} — categoria 2 de 2` });
    fireEvent.click(chosen);
    chosen.focus();
    const url = window.location.href;
    view.rerender(tree('en-US'));
    expect(screen.getByRole('button', { name: label(first.title, 2) })).toBe(chosen);
    expect(chosen).toHaveFocus();
    expect(chosen).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: label(first.title, 1) })).toHaveAttribute('aria-pressed', 'false');
    expect(scenario).toHaveValue('duplicates');
    expect(scenario).toHaveAccessibleName('Preview scenario');
    expect(theme).toHaveAccessibleName('Preview theme');
    expect(theme).toHaveValue('dark');
    expect(window.location.href).toBe(url);
    expect(screen.getByText('Descrição de verbetes fictícios.')).toBeVisible();
    view.rerender(tree('pt-BR'));
    expect(chosen).toHaveAttribute('aria-pressed', 'true');
  });

  it.each([['loading', 'Loading local preview'], ['empty', 'No fictional categories'], ['unavailable', 'Preview unavailable']])('S04 shows distinct %s state without stale content', (state, message) => {
    render(tree('en-US'));
    fireEvent.change(screen.getByRole('combobox', { name: 'Preview scenario' }), { target: { value: state } });
    expect(screen.getByText(message)).toBeVisible();
    expect(screen.queryByText(first.title)).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('S05 locale change does not call selection callback and invalid locale falls back', () => {
    const onSelect = vi.fn();
    const content = (locale: unknown) => <LocaleProvider locale={locale}><SettingsContent examples={settingsExamples} selectedId={first.id} onSelect={onSelect} /></LocaleProvider>;
    const view = render(content('en-US'));
    expect(screen.getByRole('button', { name: label(first.title, 1) })).toHaveAttribute('aria-pressed', 'true');
    view.rerender(content('unsupported'));
    expect(screen.getByRole('button', { name: `Selecionar ${first.title} — categoria 1 de 2` })).toHaveAttribute('aria-pressed', 'true');
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('S06 replaces each typed token once with literal fixture values and resolver fallback', () => {
    const values = { title: '$& {ordinal}', ordinal: 2, total: 4 };
    expect(formatSettingsSelection('Select {title} — category {ordinal} of {total}', values)).toBe('Select $& {ordinal} — category 2 of 4');
    const fallback = resolveMessage({}, { key: 'Selecionar {title} — categoria {ordinal} de {total}' }, 'key');
    expect(formatSettingsSelection(fallback, { ...values, title: 'Exemplo' })).toBe('Selecionar Exemplo — categoria 2 de 4');
    for (const malformed of ['—', '{title}', '{title} {ordinal} {total} {title}', '{title} {ordinal} {total} {unknown}', '{{title}} {ordinal} {total}']) {
      expect(formatSettingsSelection(malformed, values)).toBe('—');
    }
  });
});
