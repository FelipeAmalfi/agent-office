import { createTheme, DARK_THEME, LIGHT_THEME } from '@agent-office/design-system';
import { act, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import type { ComponentProps } from 'react';

const app = (path = '/', theme?: unknown, apiBaseUrl?: string) => (
  <MemoryRouter initialEntries={[path]}><App {...({ theme, apiBaseUrl } as ComponentProps<typeof App>)} /></MemoryRouter>
);
afterEach(() => vi.unstubAllGlobals());

describe('AO026 Stage A composed design boundary', () => {
  it('A2 default startup applies approved theme and exact decorative brand', () => {
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
    const { container } = render(app());
    expect(container.querySelector('.ao-ui')).toHaveAttribute('data-ao-theme', 'light');
    expect(container.querySelector('.ao-ui')).toHaveStyle('--ao-ui-primary: #245FD7');
    const brand = screen.getByRole('link', { name: 'Agent Office — início' });
    expect(brand.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(brand.querySelector('path')).toHaveAttribute('d', 'M100 38 L167 151 H33 Z');
    expect(brand.querySelector('rect')).toHaveAttribute('fill', '#142A4C');
    expect(screen.getByRole('heading', { level: 1, name: 'Mesa de prioridades' })).toBeVisible();
    expect(screen.getByText('Nenhuma prioridade carregada').closest('.ao-ui-empty')).toBeVisible();
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([DARK_THEME, { ...LIGHT_THEME, colors: { ...LIGHT_THEME.colors, primary: '#194DAB' } }])('A2 explicit valid startup theme applies its own scoped colors', (theme) => {
    expect(createTheme(theme).kind).toBe('valid');
    const { container } = render(app('/', theme));
    const root = container.querySelector('.ao-ui');
    expect(root).toHaveAttribute('data-ao-theme', theme.mode);
    expect(root).toHaveStyle('--ao-ui-primary: ' + theme.colors.primary);
    expect(screen.getByRole('heading', { name: 'Organize, acompanhe e construa.' })).toBeVisible();
  });

  it.each([null, { mode: 'invalid', colors: LIGHT_THEME.colors }, { ...LIGHT_THEME, colors: { ...LIGHT_THEME.colors, primary: '#FFFFFF' } }])('A2 invalid configuration never mounts shell or health reader', (theme) => {
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
    render(app('/', theme, 'https://example.test'));
    expect(screen.getByRole('alert')).toHaveTextContent('Configuração visual inválida');
    expect(screen.queryByRole('main')).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });


  it('A2 malformed own accessor config does not execute getter or health', () => {
    const getter = vi.fn(() => LIGHT_THEME.colors);
    const malformed = Object.defineProperty({ mode: 'light' }, 'colors', { get: getter, enumerable: true });
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
    render(app('/', malformed, 'https://example.test'));
    expect(screen.getByRole('alert')).toHaveTextContent('Configuração visual inválida');
    expect(getter).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('A2 changing to invalid config unmounts and aborts previously owned health request', async () => {
    let signal: AbortSignal | null = null;
    let reply: (response: Response) => void = () => undefined;
    const fetch = vi.fn((_url: URL, init: RequestInit) => new Promise<Response>(resolve => { signal = init.signal ?? null; reply = resolve; }));
    vi.stubGlobal('fetch', fetch);
    const view = render(app('/', LIGHT_THEME, 'https://example.test'));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(signal).not.toBeNull();
    view.rerender(app('/', null, 'https://example.test'));
    expect(signal).toHaveProperty('aborted', true);
    expect(screen.queryByRole('main')).not.toBeInTheDocument();
    await act(async () => { reply(new Response('{"status":"ok"}')); await Promise.resolve(); });
    expect(screen.getByRole('alert')).toHaveTextContent('Configuração visual inválida');
    expect(screen.queryByText('API respondeu')).not.toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['/agentes', 'Agentes'], ['/whiteboard', 'Whiteboard'], ['/specs', 'Especificações'],
    ['/projetos', 'Projetos'], ['/aprovacoes', 'Aprovações'], ['/conhecimento', 'Biblioteca'],
    ['/configuracoes', 'Configurações gerais'],
  ])('A3/A4 %s uses DS placeholder without inventing behavior', (path, title) => {
    render(app(path));
    const main = within(screen.getByRole('main'));
    expect(main.getByRole('heading', { level: 1, name: title })).toBeVisible();
    expect(main.getByRole('region', { name: title + ' em preparação' })).toHaveClass('ao-ui-empty');
    expect(main.getByText('Esta é a base de navegação do Agent Office. Esta área ainda não carrega dados nem executa ações.')).toBeVisible();
  });

  it('A4 unknown route uses DS empty and keeps native Home link', () => {
    render(app('/desconhecida'));
    expect(screen.getByRole('region', { name: 'Endereço não encontrado' })).toHaveClass('ao-ui-empty');
    expect(screen.getByRole('link', { name: 'Voltar para Hoje' })).toHaveAttribute('href', '/');
  });
});
