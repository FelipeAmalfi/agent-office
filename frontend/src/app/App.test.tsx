import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { App } from './App';

function renderApp(path = '/', apiBaseUrl?: string) {
  return render(<MemoryRouter initialEntries={[path]}><App apiBaseUrl={apiBaseUrl} /></MemoryRouter>);
}

describe('Agent Office shell', () => {
  it('renders a local empty dashboard with no fabricated execution', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    renderApp();
    expect(screen.getByRole('heading', { level: 1, name: 'Mesa de prioridades' })).toBeVisible();
    expect(screen.getByText('Modo local')).toBeVisible();
    expect(screen.getByText('Nenhuma prioridade carregada')).toBeVisible();
    expect(document.title).toBe('Mesa de prioridades | Agent Office');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('navigates primary and contextual routes, updates focus and active links', async () => {
    renderApp();
    const office = screen.getByRole('link', { name: 'Escritório' });
    fireEvent.click(office);
    expect(await screen.findByRole('heading', { level: 1, name: 'Chat' })).toHaveFocus();
    expect(screen.getByRole('link', { name: 'Escritório' })).toHaveAttribute('aria-current', 'true');
    fireEvent.click(screen.getByRole('link', { name: 'Agentes' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Agentes' })).toHaveFocus();
    expect(screen.getByRole('link', { name: 'Agentes' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByText('Agentes em preparação')).toBeVisible();
  });

  it.each(['/agentes/', '/Agentes'])('matches the contextual page and route at %s', (path) => {
    renderApp(path);
    expect(screen.getByRole('heading', { level: 1, name: 'Agentes' })).toBeVisible();
    expect(screen.getByText('Agentes em preparação')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Agentes' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Escritório' })).toHaveAttribute('aria-current', 'true');
    expect(document.title).toBe('Agentes | Agent Office');
  });

  it('recovers from a deep unknown route without a redirect loop', async () => {
    renderApp('/nao-existe');
    expect(screen.getByRole('heading', { level: 1, name: 'Página não encontrada' })).toBeVisible();
    fireEvent.click(screen.getByRole('link', { name: 'Voltar para Hoje' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Mesa de prioridades' })).toBeVisible();
  });

  it('shows loading then liveness success with no implied domain connection', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: 'ok' }))));
    renderApp('/', 'http://localhost:8000');
    expect(screen.getByText('Verificando API')).toBeVisible();
    expect(await screen.findByText('API respondeu')).toBeVisible();
    expect(screen.getByText(/Liveness não comprova prontidão/)).toBeVisible();
    expect(screen.getByText('Nenhuma prioridade carregada')).toBeVisible();
  });

  it('shows a failed health check and allows retry', async () => {
    const fetchMock = vi.fn().mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce(new Response(JSON.stringify({ status: 'ok' })));
    vi.stubGlobal('fetch', fetchMock);
    renderApp('/', 'https://example.test');
    expect(await screen.findByText('API indisponível')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar verificar API novamente' }));
    expect(await screen.findByText('API respondeu')).toBeVisible();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('distinguishes incompatible payload and configuration', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}')));
    const view = renderApp('/', 'https://example.test');
    expect(await screen.findByText('Resposta inválida')).toBeVisible();
    view.unmount();
    renderApp('/', 'file:///tmp/a');
    expect(await screen.findByText('URL de API inválida')).toBeVisible();
  });

  it('reports timeout instead of claiming a disconnected API is healthy', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => new Promise<Response>(() => undefined)));
    renderApp('/', 'https://example.test');
    expect(screen.getByText('Verificando API')).toBeVisible();
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(screen.getByText('Tempo limite da API')).toBeVisible();
  });

  it('aborts pending health requests on unmount', async () => {
    const fetchMock = vi.fn().mockImplementation(() => new Promise<Response>(() => undefined));
    vi.stubGlobal('fetch', fetchMock);
    const view = renderApp('/', 'https://example.test');
    await waitFor(() => { expect(fetchMock).toHaveBeenCalledTimes(1); });
    const args: [URL, RequestInit] = fetchMock.mock.calls[0] as [URL, RequestInit];
    const signal = args[1].signal;
    expect(signal?.aborted).toBe(false);
    view.unmount();
    expect(signal?.aborted).toBe(true);
  });
});
