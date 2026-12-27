import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { resolveMessage } from '../../i18n/catalog';
import { BudgetPreferences } from './BudgetPreferences';
import { formatBudgetMessage } from './budget-copy';

const budget = { currency: 'BRL', limitMinor: 125_050 } as const;
const tree = (locale: unknown) => <LocaleProvider locale={locale}><BudgetPreferences budget={budget} /></LocaleProvider>;

describe('AO056 budget presentation', () => {
  it('B01 preserves existing Portuguese copy and numeric input', () => {
    render(tree('pt-BR'));
    expect(screen.getByRole('region', { name: 'Limite do Space' })).toHaveTextContent(/R\$\s1\.250,50/);
    expect(screen.getByLabelText('Limite')).toHaveValue('1.250,50');
    expect(screen.getByLabelText('Moeda')).toHaveValue('BRL');
    expect(screen.getByText('Não será salvo')).toBeVisible();
    expect(screen.getByText('Preferência registrada. Não representa consumo nem cobrança.')).toBeVisible();
    expect(screen.getByText('Trocar a moeda não converte o valor. A gravação ainda não está disponível: o rascunho é descartado ao sair desta tela.')).toBeVisible();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('B02 renders English presentation with unchanged Brazilian numeric format', () => {
    render(tree('en-US'));
    expect(screen.getByRole('region', { name: 'Space limit' })).toHaveTextContent(/R\$\s1\.250,50/);
    expect(screen.getByLabelText('Limit')).toHaveValue('1.250,50');
    expect(screen.getByRole('option', { name: 'Brazilian real (BRL)' })).toBeVisible();
    expect(screen.getByRole('option', { name: 'US dollar (USD)' })).toBeVisible();
    expect(screen.getByText('Will not be saved')).toBeVisible();
    expect(screen.getByText('Recorded preference. This does not represent usage or a charge.')).toBeVisible();
    expect(screen.getByLabelText('Limit')).toHaveAccessibleDescription(/Draft limit: R\$\s1\.250,50/);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('B03 distinguishes draft validation states in English', () => {
    render(tree('en-US'));
    const input = screen.getByLabelText('Limit');
    for (const [value, text] of [
      ['0', /Zero blocks all spending. It does not mean unlimited./],
      ['', /Enter an amount. Use 0 to disallow spending./],
      ['10.50', /comma for cents. Example: 1.250,50./],
      ['21.474.836,48', /The maximum amount is R\$\s21\.474\.836,47./],
      ['20,5', /Draft limit: R\$\s20,50./],
    ] as const) {
      fireEvent.change(input, { target: { value } });
      expect(input).toHaveAccessibleDescription(text);
    }
    expect(input).toBeValid();
  });

  it('B03 distinguishes an authoritative zero preference from a draft', () => {
    render(<LocaleProvider locale="en-US"><BudgetPreferences budget={{ currency: 'BRL', limitMinor: 0 }} /></LocaleProvider>);
    expect(screen.getByText('No spending is permitted in this Space.')).toBeVisible();
    expect(screen.getByLabelText('Limit')).toHaveAccessibleDescription(/Zero blocks all spending/);
  });

  it.each(['20,5', '10.50'])('B04 locale changes preserve raw draft, currency and focus: %s', value => {
    const view = render(tree('pt-BR'));
    const input = screen.getByLabelText('Limite');
    const currency = screen.getByLabelText('Moeda');
    fireEvent.change(input, { target: { value } });
    fireEvent.change(currency, { target: { value: 'USD' } });
    input.focus();
    const changes = vi.fn();
    input.addEventListener('change', changes);
    currency.addEventListener('change', changes);
    view.rerender(tree('en-US'));
    expect(screen.getByLabelText('Limit')).toBe(input);
    expect(screen.getByLabelText('Currency')).toBe(currency);
    expect(input).toHaveFocus();
    expect(input).toHaveValue(value);
    expect(currency).toHaveValue('USD');
    expect(input).toHaveAccessibleDescription(value === '20,5' ? /Draft limit: US\$\s20,50/ : /comma for cents/);
    expect(screen.getByRole('region', { name: 'Space limit' })).toHaveTextContent(/R\$\s1\.250,50/);
    view.rerender(tree('pt-BR'));
    expect(screen.getByLabelText('Limite')).toBe(input);
    expect(input).toHaveValue(value);
    expect(input).toHaveFocus();
    expect(currency).toHaveValue('USD');
    expect(changes).not.toHaveBeenCalled();
  });

  it('B05 falls back to Portuguese for unsupported locale', () => {
    render(tree('en'));
    expect(screen.getByLabelText('Limite')).toHaveAccessibleDescription(/Limite do rascunho: R\$\s1\.250,50/);
  });

  it('B06 interpolates exactly one amount as a literal and preserves resolver fallback', () => {
    expect(formatBudgetMessage('Draft limit: {amount}.', '$&')).toBe('Draft limit: $&.');
    const fallback = resolveMessage({}, { draftLimit: 'Limite do rascunho: {amount}.' }, 'draftLimit');
    expect(formatBudgetMessage(fallback, 'R$ 1,00')).toBe('Limite do rascunho: R$ 1,00.');
    for (const malformed of ['—', 'missing', '{amount} {amount}', '{other}', '{amount} {extra}']) {
      expect(formatBudgetMessage(malformed, 'R$ 1,00')).toBe('—');
    }
  });
});
