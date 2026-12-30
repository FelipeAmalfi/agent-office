import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LIGHT_THEME, ThemeScope } from '@agent-office/design-system';
import { describe, expect, it, vi } from 'vitest';
import { Home } from '../features/home/Home';
import { ConnectionStatus } from '../features/connectivity/ConnectionStatus';
import type { Connection } from '../features/connectivity/useConnection';
import { LocaleProvider } from './LocaleProvider';
import { useTranslation } from './locale-context';

function Probe() {
  const t = useTranslation('home');
  const [count, setCount] = useState(0);
  return <button type="button" onClick={() => { setCount(count + 1); }}>{t('priorities')}: {count}</button>;
}

describe('AO054 locale presentation', () => {
  it('I04 defaults to Portuguese and changes controlled locale without resetting component state', () => {
    const view = render(<Probe />);
    fireEvent.click(screen.getByRole('button', { name: 'Prioridades: 0' }));
    expect(screen.getByRole('button', { name: 'Prioridades: 1' })).toBeVisible();
    view.unmount();
    const controlled = render(<LocaleProvider locale="pt-BR"><Probe /></LocaleProvider>);
    const button = screen.getByRole('button', { name: 'Prioridades: 0' });
    fireEvent.click(button);
    controlled.rerender(<LocaleProvider locale="en-US"><Probe /></LocaleProvider>);
    expect(screen.getByRole('button', { name: 'Priorities: 1' })).toBe(button);
    controlled.rerender(<LocaleProvider locale="invalid"><Probe /></LocaleProvider>);
    expect(screen.getByRole('button', { name: 'Prioridades: 1' })).toBe(button);
  });

  it('I05 localizes Home, preserves routes and reuses existing rendered nodes', () => {
    const tree = (locale: string) => <MemoryRouter><ThemeScope theme={LIGHT_THEME}><LocaleProvider locale={locale}><Home /></LocaleProvider></ThemeScope></MemoryRouter>;
    const view = render(tree('pt-BR'));
    const nav = screen.getByRole('link', { name: 'Explorar escritório' });
    view.rerender(tree('en-US'));
    const english = ['YOUR OFFICE', 'Organize, track and build.', 'A place to work with AI agents, keeping your decisions and approvals at the center.', 'DESK', 'Visual foundation', 'Priorities', 'No priorities loaded', 'Priorities will be displayed when the execution domain is available.', 'Runs', 'The monitoring panel is not connected yet.', 'Planning', 'Explore the space reserved for the whiteboard and specifications.'];
    for (const label of english) expect(screen.getByText(label)).toBeVisible();
    expect(screen.getAllByText('In preparation')).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'Explore office' })).toBe(nav);
    expect(nav).toHaveAttribute('href', '/chat');
    expect(screen.getByRole('link', { name: 'View Mission Control' })).toHaveAttribute('href', '/execucoes');
    expect(screen.getByRole('link', { name: 'View whiteboard' })).toHaveAttribute('href', '/whiteboard');
    expect(screen.queryByText('Prioridades')).not.toBeInTheDocument();
    view.rerender(tree('pt-BR'));
    expect(screen.getByRole('link', { name: 'Explorar escritório' })).toBe(nav);
  });

  const states: readonly [Connection, string, string, string, boolean][] = [
    ['local', 'Modo local', 'Local mode', 'The API URL has not been configured.', false],
    ['checking', 'Verificando API', 'Checking API', 'Waiting for the health response.', false],
    ['online', 'API respondeu', 'API responded', 'Liveness does not prove readiness, authentication or availability of office resources.', false],
    ['unavailable', 'API indisponível', 'API unavailable', 'Could not check the API. Confirm the URL and try again.', true],
    ['timeout', 'Tempo limite da API', 'API timeout', 'No response was received within five seconds.', true],
    ['response', 'Resposta inválida', 'Invalid response', 'The API response did not match the expected health contract.', true],
    ['configuration', 'URL de API inválida', 'Invalid API URL', 'The configured URL must use HTTP or HTTPS, without credentials.', true],
  ];
  it.each(states)('I06 localizes %s labels and preserves status semantics and retry behavior', (status, ptLabel, enLabel, detail, retry) => {
    const onRetry = vi.fn();
    const tree = (locale: string) => <ThemeScope theme={LIGHT_THEME}><LocaleProvider locale={locale}><ConnectionStatus status={status} onRetry={onRetry} /></LocaleProvider></ThemeScope>;
    const view = render(tree('pt-BR'));
    const region = screen.getByRole('status');
    const label = within(region).getByText(ptLabel);
    view.rerender(tree('en-US'));
    expect(screen.getByRole('status')).toBe(region);
    expect(region).toHaveAttribute('aria-atomic', 'true');
    expect(region).toHaveAttribute('aria-live', 'polite');
    expect(within(region).getByText(enLabel)).toBe(label);
    expect(label).toHaveClass('connection__label--' + status);
    expect(within(region).getByText(detail)).toBeVisible();
    if (retry) {
      const button = screen.getByRole('button', { name: 'Try checking the API again' });
      expect(button).toHaveTextContent('Try again');
      fireEvent.click(button);
      expect(onRetry).toHaveBeenCalledOnce();
      view.rerender(tree('pt-BR'));
      expect(screen.getByRole('button', { name: 'Tentar verificar API novamente' })).toBe(button);
      fireEvent.click(button);
      expect(onRetry).toHaveBeenCalledTimes(2);
    } else {
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
      expect(onRetry).not.toHaveBeenCalled();
    }
  });
});
