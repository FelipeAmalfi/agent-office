import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LIGHT_THEME, ThemeScope } from '@agent-office/design-system';
import { describe, expect, it } from 'vitest';
import { formatScratchCount } from '../features/chat/chat-copy';
import { LocalScratch } from '../features/chat/LocalScratch';
import { SpaceContextPanel } from '../features/chat/SpaceContextPanel';
import type { RunsState } from '../features/mission-control/model';
import { demoReadyA } from '../demo/run-fixtures';
import { LocaleProvider } from './LocaleProvider';

const contextCases = [
  [{ kind: 'unavailable' }, 'Execuções indisponíveis: não há uma fonte de execuções para este Space.', 'Runs unavailable: there is no runs source for this Space.'],
  [{ kind: 'empty', scopeKey: 'demo-a' }, 'Nenhuma execução neste Space.', 'No runs in this Space.'],
  [{ kind: 'error', scopeKey: 'demo-a' }, 'Não foi possível carregar as execuções. Isso não significa que a lista esteja vazia.', 'Could not load the runs. This does not mean that the list is empty.'],
] as const satisfies readonly (readonly [RunsState, string, string])[];

function scratchTree(hasSpace: boolean, locale = 'pt-BR') {
  return <ThemeScope theme={LIGHT_THEME}><LocaleProvider locale={locale}><LocalScratch hasSpace={hasSpace} /></LocaleProvider></ThemeScope>;
}

function contextTree(runs: RunsState, locale = 'pt-BR') {
  return <MemoryRouter><ThemeScope theme={LIGHT_THEME}><LocaleProvider locale={locale}><SpaceContextPanel displayName="Space fictício literal" runs={runs} /></LocaleProvider></ThemeScope></MemoryRouter>;
}

describe('AO058 Chat Portuguese presentation characterization', () => {
  it.each([false, true])('C01 preserves scratch meaning and accessible empty state (hasSpace=%s)', hasSpace => {
    render(scratchTree(hasSpace));
    const region = screen.getByRole('region', { name: 'Rascunho local' });
    expect(within(region).getByText('RASCUNHO')).toBeVisible();
    expect(within(region).getByText('Não será enviado')).toBeVisible();
    expect(within(region).queryByText('Esta tela funciona sem login e sem Space.') !== null).toBe(!hasSpace);
    expect(within(region).getByText('O texto não é enviado, não é salvo e não gera histórico. Ele é descartado ao navegar para outra tela do Office ou recarregar.')).toBeVisible();
    const draft = within(region).getByRole('textbox', { name: 'Texto do rascunho' });
    expect(draft).toHaveAttribute('id', 'chat-draft');
    expect(draft).toHaveAttribute('aria-describedby', 'chat-draft-status');
    expect(draft).toHaveAttribute('autocomplete', 'off');
    expect(draft).toHaveAttribute('spellcheck', 'false');
    const status = within(region).getByRole('status');
    expect(status).toHaveTextContent('Rascunho vazio. 0 de 2.000 caracteres');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveAttribute('aria-atomic', 'true');
    expect(within(region).getByRole('button', { name: 'Limpar rascunho' })).toBeDisabled();
  });

  it.each(contextCases)('C01 preserves distinct Portuguese context states %#', (runs, pt) => {
    render(contextTree(runs));
    const region = screen.getByRole('region', { name: 'Contexto do Space' });
    expect(within(region).getByText('CONTEXTO')).toBeVisible();
    expect(within(region).getByText('Space fictício literal')).toBeVisible();
    expect(within(region).getByText('As execuções exibidas já existem e não estão ligadas a este rascunho.')).toBeVisible();
    expect(within(region).getByText(pt)).toBeVisible();
    expect(within(region).getByRole('link', { name: 'Ver Mission Control' })).toHaveAttribute('href', '/execucoes');
  });
});

describe('AO058 Chat English presentation', () => {
  it.each([false, true])('C02 localizes scratch labels and no-space notice (hasSpace=%s)', hasSpace => {
    render(scratchTree(hasSpace, 'en-US'));
    const region = screen.getByRole('region', { name: 'Local scratch' });
    expect(within(region).getByText('SCRATCH')).toBeVisible();
    expect(within(region).getByText('Will not be sent')).toBeVisible();
    expect(within(region).queryByText('This screen works without login or a Space.') !== null).toBe(!hasSpace);
    expect(within(region).getByText('Text is not sent or saved and does not create history. It is discarded when navigating to another Office screen or reloading.')).toBeVisible();
    expect(within(region).getByRole('textbox', { name: 'Scratch text' })).toHaveAttribute('aria-describedby', 'chat-draft-status');
    expect(within(region).getByRole('status')).toHaveTextContent('Empty scratch. 0 of 2.000 characters');
    expect(within(region).getByRole('button', { name: 'Clear scratch' })).toBeDisabled();
  });

  it('C03 switches locale without changing scratch text, counts, refusal, focus, DOM or controls', () => {
    const view = render(scratchTree(false));
    const draft = screen.getByRole('textbox', { name: 'Texto do rascunho' });
    const status = screen.getByRole('status');
    const clear = screen.getByRole('button', { name: 'Limpar rascunho' });
    draft.focus();
    fireEvent.change(draft, { target: { value: '   ' } });
    expect(status).toHaveTextContent('Rascunho vazio. 3 de 2.000 caracteres');
    fireEvent.change(draft, { target: { value: 'Olá🙂' } });
    expect(status).toHaveTextContent('4 de 2.000 caracteres');
    fireEvent.change(draft, { target: { value: 'a'.repeat(2001) } });
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Limite de 2.000 caracteres; alteração não aplicada. O rascunho anterior foi mantido.');
    expect(draft).toHaveValue('Olá🙂');
    expect(draft).toHaveAttribute('aria-invalid', 'true');
    expect(draft).toHaveAttribute('aria-describedby', 'chat-draft-status chat-draft-error');
    view.rerender(scratchTree(false, 'en-US'));
    expect(screen.getByRole('textbox', { name: 'Scratch text' })).toBe(draft);
    expect(draft).toHaveFocus();
    expect(draft).toHaveValue('Olá🙂');
    expect(draft).toHaveAttribute('aria-invalid', 'true');
    expect(draft).toHaveAttribute('aria-describedby', 'chat-draft-status chat-draft-error');
    expect(screen.getByRole('status')).toBe(status);
    expect(status).toHaveTextContent('4 of 2.000 characters');
    expect(screen.getByRole('alert')).toBe(alert);
    expect(alert).toHaveTextContent('Limit of 2.000 characters; change not applied. The previous scratch was retained.');
    expect(screen.getByRole('button', { name: 'Clear scratch' })).toBe(clear);
    view.rerender(scratchTree(false));
    expect(screen.getByRole('textbox', { name: 'Texto do rascunho' })).toBe(draft);
    expect(draft).toHaveValue('Olá🙂');
    expect(alert).toHaveTextContent('Limite de 2.000 caracteres; alteração não aplicada. O rascunho anterior foi mantido.');
    fireEvent.click(clear);
    expect(draft).toHaveValue('');
    expect(draft).toHaveFocus();
    expect(draft).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(clear).toBeDisabled();
  });

  it.each(contextCases)('C04 localizes context states independently %#', (runs, _pt, en) => {
    render(contextTree(runs, 'en-US'));
    const region = screen.getByRole('region', { name: 'Space context' });
    expect(within(region).getByText('CONTEXT')).toBeVisible();
    expect(within(region).getByText('Space fictício literal')).toBeVisible();
    expect(within(region).getByText('The runs displayed already exist and are not linked to this scratch.')).toBeVisible();
    expect(within(region).getByText(en)).toBeVisible();
    expect(within(region).getByRole('link', { name: 'View Mission Control' })).toHaveAttribute('href', '/execucoes');
  });

  it('C04 changes only ready context labels, preserving aggregate values, literal display name and link identity', () => {
    const view = render(contextTree(demoReadyA));
    const region = screen.getByRole('region', { name: 'Contexto do Space' });
    const link = within(region).getByRole('link', { name: 'Ver Mission Control' });
    const counts = region.querySelector('.chat-counts');
    expect(counts?.textContent).toBe('Execuções na lista5Em aberto2Em estado final3');
    view.rerender(contextTree(demoReadyA, 'en-US'));
    expect(screen.getByRole('region', { name: 'Space context' })).toBe(region);
    expect(region.querySelector('.chat-counts')).toBe(counts);
    expect(counts?.textContent).toBe('Runs in the list5Open2In final state3');
    expect(within(region).getByText('Space fictício literal')).toBeVisible();
    expect(within(region).getByRole('link', { name: 'View Mission Control' })).toBe(link);
    expect(link).toHaveAttribute('href', '/execucoes');
    view.rerender(contextTree(demoReadyA));
    expect(counts?.textContent).toBe('Execuções na lista5Em aberto2Em estado final3');
  });
});

describe('AO058 Chat count template contract', () => {
  it('C05 supports exact two placeholders in either order and literal callback replacement', () => {
    const values = { count: '4', limit: '2.000' };
    expect(formatScratchCount('{count} of {limit} characters', values)).toBe('4 of 2.000 characters');
    expect(formatScratchCount('{limit} maximum, {count} current', values)).toBe('2.000 maximum, 4 current');
    expect(formatScratchCount('{count}/{limit}', { count: '$&', limit: '$1' })).toBe('$&/$1');
  });

  it.each([
    '—', '', '{count}', '{limit}', '{count} {count}', '{limit} {limit}', '{count} {limit} {count}',
    '{count} {limit} {other}', '{{count}} {limit}', '{count} {limit} }', '{count} {limit} {',
  ])('C05 malformed template returns neutral marker %#', template => {
    expect(formatScratchCount(template, { count: '4', limit: '2.000' })).toBe('—');
  });
});
