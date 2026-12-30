import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../../app/App';
import { demoSessions, parseDemoKey } from '../../demo/fixtures';
import type { SessionState } from './session';

function renderAt(path: string, session?: SessionState) {
  return render(<MemoryRouter initialEntries={[path]}><App session={session} /></MemoryRouter>);
}

const authorized = demoSessions.authorized.session;
const blocked = [
  ['unavailable', 'Sessão ainda indisponível'],
  ['unauthenticated', 'Você não está autenticado'],
  ['authorization-pending', 'Autorização pendente'],
  ['authorization-denied', 'Acesso não autorizado'],
  ['error', 'Não foi possível verificar a sessão'],
] as const;

describe('session and Space experience', () => {
  it.each(['/sessao', '/orcamento'])('defaults to an unavailable session at %s without any request or login', (path) => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    renderAt(path);
    expect(screen.getByRole('region', { name: 'Sessão ainda indisponível' })).toBeVisible();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(blocked)('shows %s on both pages and exposes no Space or budget', (kind, title) => {
    for (const path of ['/sessao', '/orcamento']) {
      const view = renderAt(path, { kind });
      expect(screen.getByRole('region', { name: title })).toBeVisible();
      expect(screen.queryByText(/R\$/)).not.toBeInTheDocument();
      expect(screen.queryByText(authorized.space.displayName)).not.toBeInTheDocument();
      view.unmount();
    }
  });

  it('does not reveal why access was denied', () => {
    renderAt('/sessao', { kind: 'authorization-denied' });
    expect(screen.getByRole('region', { name: 'Acesso não autorizado' })).not.toHaveTextContent(/revogad|não existe|inexistente|membro/i);
  });

  it('removes Space data as soon as the session stops being authorized', () => {
    const tree = (session: SessionState) => <MemoryRouter initialEntries={['/orcamento']}><App session={session} /></MemoryRouter>;
    const view = render(tree(authorized));
    expect(screen.getByLabelText('Limite')).toBeVisible();
    view.rerender(tree({ kind: 'authorization-denied' }));
    expect(screen.queryByLabelText('Limite')).not.toBeInTheDocument();
    expect(screen.queryByText(/150,00/)).not.toBeInTheDocument();
  });

  it('shows an authorized Space and leads to its budget', async () => {
    renderAt('/sessao', authorized);
    expect(screen.getByRole('region', { name: authorized.space.displayName })).toHaveTextContent('150,00');
    fireEvent.click(screen.getByRole('link', { name: 'Ver orçamento' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Orçamento' })).toHaveFocus();
  });

  it('validates a budget draft without offering to save it', () => {
    renderAt('/orcamento', authorized);
    const input = screen.getByLabelText('Limite');
    expect(input).toHaveValue('150,00');
    fireEvent.change(input, { target: { value: '10.50' } });
    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription(/vírgula para os centavos/);
    fireEvent.change(input, { target: { value: '0' } });
    expect(input).toBeValid();
    expect(input).toHaveAccessibleDescription(/Zero bloqueia qualquer gasto/);
    fireEvent.change(input, { target: { value: '20,5' } });
    fireEvent.change(screen.getByLabelText('Moeda'), { target: { value: 'USD' } });
    expect(input).toHaveAccessibleDescription(/US\$\s20,50/);
    expect(screen.getByRole('region', { name: 'Limite do Space' })).toHaveTextContent(/R\$\s150,00/);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('isolates drafts for distinct authorized Spaces with identical names and preferences', () => {
    const other = demoSessions['authorized-second'].session;
    expect(other.space.displayName).toBe(authorized.space.displayName);
    expect(other.space.budget).toEqual(authorized.space.budget);
    expect(other.space.spaceKey).not.toBe(authorized.space.spaceKey);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const storageWrite = vi.spyOn(Storage.prototype, 'setItem');
    const tree = (session: SessionState) => (
      <MemoryRouter initialEntries={['/orcamento']}><App session={session} /></MemoryRouter>
    );
    try {
      const view = render(tree(authorized));
      fireEvent.change(screen.getByLabelText('Limite'), { target: { value: '99' } });
      fireEvent.change(screen.getByLabelText('Moeda'), { target: { value: 'USD' } });
      view.rerender(tree({ ...authorized, space: { ...authorized.space } }));
      expect(screen.getByLabelText('Limite')).toHaveValue('99');
      expect(screen.getByLabelText('Moeda')).toHaveValue('USD');

      view.rerender(tree(other));
      expect(screen.getByLabelText('Limite')).toHaveValue('150,00');
      expect(screen.getByLabelText('Moeda')).toHaveValue('BRL');
      fireEvent.change(screen.getByLabelText('Limite'), { target: { value: '11' } });
      view.rerender(tree(authorized));
      expect(screen.getByLabelText('Limite')).toHaveValue('150,00');
      expect(screen.getByLabelText('Moeda')).toHaveValue('BRL');
      expect(screen.getByRole('region', { name: 'Limite do Space' })).toHaveTextContent(/R\$\s150,00/);
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(storageWrite).not.toHaveBeenCalled();
    } finally {
      storageWrite.mockRestore();
    }
  });

  it('discards the draft when the authoritative preference changes', () => {
    const tree = (limitMinor: number) => (
      <MemoryRouter initialEntries={['/orcamento']}>
        <App session={{ kind: 'authorized', space: { spaceKey: 'demo-a', displayName: 'Space fictício', budget: { currency: 'BRL', limitMinor } } }} />
      </MemoryRouter>
    );
    const view = render(tree(1000));
    fireEvent.change(screen.getByLabelText('Limite'), { target: { value: '99' } });
    view.rerender(tree(0));
    expect(screen.getByLabelText('Limite')).toHaveValue('0,00');
    expect(screen.getByText('Nenhum gasto é permitido neste Space.')).toBeVisible();
  });
});

describe('demo state key', () => {
  it('falls back to unavailable for unknown or inherited names', () => {
    expect(parseDemoKey('error')).toBe('error');
    for (const value of [null, '', 'admin', 'toString', '__proto__']) expect(parseDemoKey(value)).toBe('unavailable');
  });
});

describe('AO027 Stage B visual contract', () => {
  it('uses the Design System for session notices and authorized Space details', () => {
    const view = renderAt('/sessao', { kind: 'authorization-denied' });
    expect(screen.getByRole('region', { name: 'Acesso não autorizado' })).toHaveClass('ao-ui-panel');
    view.unmount();
    renderAt('/sessao', authorized);
    expect(screen.getByRole('region', { name: authorized.space.displayName })).toHaveClass('ao-ui-panel');
    expect(screen.getByRole('link', { name: 'Ver orçamento' })).toHaveClass('ao-ui-link');
  });
  it('uses native Design System controls for budget drafts', () => {
    renderAt('/orcamento', authorized);
    const input = screen.getByLabelText('Limite');
    expect(input).toHaveClass('ao-ui-input');
    expect(screen.getByLabelText('Moeda')).toHaveClass('ao-ui-select');
    const message = document.getElementById('budget-draft-message');
    fireEvent.change(input, { target: { value: '10.50' } });
    expect(input).toBeInvalid();
    expect(document.getElementById('budget-draft-message')).toBe(message);
    expect(message).toHaveClass('ao-ui-error');
  });
  it('uses the native Design System scratch field and preserves clear focus', () => {
    renderAt('/chat');
    const input = screen.getByLabelText('Texto do rascunho');
    expect(input).toHaveClass('ao-ui-textarea');
    fireEvent.change(input, { target: { value: 'linha 1\nlinha 2' } });
    const button = screen.getByRole('button', { name: 'Limpar rascunho' });
    expect(button).toHaveClass('ao-ui-button');
    fireEvent.click(button);
    expect(input).toHaveValue('');
    expect(input).toHaveFocus();
  });
});
