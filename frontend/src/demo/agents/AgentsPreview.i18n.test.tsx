import { fireEvent, render, screen, within } from '@testing-library/react';
import { LIGHT_THEME } from '@agent-office/design-system';
import { describe, expect, it, vi } from 'vitest';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { AgentContent, AgentsPreview } from './AgentsPreview';
import { agentExamples } from './agents-example';

const aurora = agentExamples[0];
const brisa = agentExamples[1];
const tree = (locale: unknown) => <LocaleProvider locale={locale}><AgentsPreview theme={LIGHT_THEME} /></LocaleProvider>;
const englishButton = (name: string, ordinal: number, total = 2) =>
  screen.getByRole('button', { name: `Select ${name} — agent ${String(ordinal)} of ${String(total)}` });
const detail = () => within(screen.getByRole('region', { name: 'Fictitious agent detail' }));

describe('AO061 agent preview static translations', () => {
  it('A61-01 preserves all Portuguese chrome and uses Portuguese when locale is unsupported', () => {
    for (const locale of [undefined, 'pt-BR', 'en']) {
      const view = render(tree(locale));
      expect(screen.getByRole('heading', { name: 'Agentes · demonstração' })).toBeVisible();
      expect(screen.getByText('Prévia local — agentes fictícios; sem configuração, execução ou acesso real.')).toBeVisible();
      expect(screen.getByText('Catálogo estático de perfis inventados, exclusivamente para leitura local.')).toBeVisible();
      expect(screen.getByRole('button', { name: 'Selecionar Agente Aurora (exemplo) — agente 1 de 2' })).toHaveAttribute('aria-pressed', 'true');
      view.unmount();
    }
  });

  it('A61-02 translates English copy without translating fixture details or adding controls', () => {
    render(tree('en-US'));
    expect(screen.getByRole('heading', { name: 'Agents · demo' })).toBeVisible();
    expect(screen.getByText('Agents · visual preview')).toBeVisible();
    expect(screen.getByText('Local preview — fictitious agents; no real configuration, execution or access.')).toBeVisible();
    expect(screen.getByText('Static catalogue of invented profiles, exclusively for local reading.')).toBeVisible();
    expect(screen.getByRole('region', { name: 'Agent catalogue' })).toBeVisible();
    expect(screen.getByText('Sample')).toBeVisible();
    expect(detail().getByText('Read only')).toBeVisible();
    for (const label of ['Illustrative role', 'Summary', 'Textual specialization', 'Illustrative note', 'The description does not represent an operational capability.']) expect(detail().getByText(label)).toBeVisible();
    for (const value of [aurora.name, aurora.role, aurora.summary, 'Agrupamento de referências fictícias.', 'Vocabulário de uma biblioteca inventada.']) expect(detail().getByText(value)).toBeVisible();
    expect(englishButton(aurora.name, 1)).toHaveTextContent('Selected');
    const second = englishButton(brisa.name, 2);
    expect(second).toHaveTextContent('Select');
    fireEvent.click(second);
    expect(second).toHaveAttribute('aria-pressed', 'true');
    expect(detail().getByText('Not provided')).toBeVisible();
    expect(detail().getByText('Catálogo de categorias inventadas.')).toBeVisible();
    expect(screen.getAllByRole('button')).toHaveLength(2);
    expect(screen.getAllByRole('combobox')).toHaveLength(2);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('A61-03 preserves duplicate identity, scenario and theme on locale round trip', () => {
    const view = render(tree('pt-BR'));
    const scenario = screen.getByRole('combobox', { name: 'Cenário da prévia' });
    const theme = screen.getByRole('combobox', { name: 'Tema da prévia' });
    fireEvent.change(scenario, { target: { value: 'duplicates' } });
    fireEvent.change(theme, { target: { value: 'dark' } });
    const second = screen.getByRole('button', { name: 'Selecionar Agente Aurora (exemplo) — agente 2 de 2' });
    fireEvent.click(second);
    view.rerender(tree('en-US'));
    expect(screen.getByRole('combobox', { name: 'Preview scenario' })).toBe(scenario);
    expect(screen.getByRole('combobox', { name: 'Preview theme' })).toBe(theme);
    expect(scenario).toHaveValue('duplicates');
    expect(theme).toHaveValue('dark');
    expect(englishButton(aurora.name, 2)).toBe(second);
    expect(second).toHaveAttribute('aria-pressed', 'true');
    expect(englishButton(aurora.name, 1)).toHaveAttribute('aria-pressed', 'false');
    expect(detail().getByText('Ordenação de verbetes ilustrativos.')).toBeVisible();
    view.rerender(tree('pt-BR'));
    expect(second).toHaveAccessibleName('Selecionar Agente Aurora (exemplo) — agente 2 de 2');
    expect(second).toHaveAttribute('aria-pressed', 'true');
  });

  it.each([
    ['loading', 'Loading local preview', 'status'],
    ['empty', 'No fictitious agents', 'heading'],
    ['unavailable', 'Preview unavailable', 'alert'],
  ])('A61-04 translates scenario %s without retaining fixture data', (state, message, role) => {
    render(tree('en-US'));
    const scenario = screen.getByRole('combobox', { name: 'Preview scenario' });
    expect(within(scenario).getAllByRole('option').map(option => option.textContent)).toEqual(['Example agents', 'Coincident names', 'Loading', 'Empty', 'Unavailable']);
    fireEvent.click(englishButton(brisa.name, 2));
    fireEvent.change(scenario, { target: { value: state } });
    expect(role === 'heading' ? screen.getByRole(role, { name: message }) : screen.getByRole(role)).toHaveTextContent(message);
    if (state === 'empty') expect(screen.getByText('There are no profiles in this local sample.')).toBeVisible();
    expect(screen.queryByText(aurora.name)).not.toBeInTheDocument();
    expect(screen.queryByText(brisa.name)).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    fireEvent.change(scenario, { target: { value: 'populated' } });
    expect(englishButton(aurora.name, 1)).toHaveAttribute('aria-pressed', 'true');
  });

  it('A61-05 interpolates a literal name once and calls only the selected opaque ID', () => {
    const onSelect = vi.fn();
    const first = { ...aurora, name: '{ordinal} {total} {name}', note: null, specialization: null };
    const view = render(<LocaleProvider locale="en-US"><AgentContent examples={[first]} selectedId={first.id} onSelect={onSelect} /></LocaleProvider>);
    const button = englishButton(first.name, 1, 1);
    fireEvent.click(button);
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(first.id);
    expect(detail().getAllByText('Not provided')).toHaveLength(2);
    view.rerender(<LocaleProvider locale="en-US"><AgentContent examples={[first, first]} selectedId={first.id} onSelect={onSelect} /></LocaleProvider>);
    expect(screen.getByRole('alert')).toHaveTextContent('Preview unavailable');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
