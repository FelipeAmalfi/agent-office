import { render, screen, fireEvent, within } from '@testing-library/react';
import { HashRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { DemoApp } from '../DemoApp';

function open(search: string) {
  window.history.replaceState(null, '', '/demo.html' + search + '#/whiteboard');
  render(<HashRouter><DemoApp /></HashRouter>);
}

describe('AO035 isolated planning preview', () => {
  it('shows a synthetic read-only planning flow in order', () => {
    open('?vista=whiteboard');
    expect(screen.getByRole('heading', { level: 1, name: 'Whiteboard · Projeto Atlas fictício' })).toBeVisible();
    expect(screen.getByText('Prévia local — dados fictícios; sem editar ou executar.')).toBeVisible();
    expect(screen.getByText('Revisão 3')).toBeVisible();
    const list = screen.getByRole('list', { name: 'Fluxo de planejamento' });
    expect(list.tagName).toBe('OL');
    expect(within(list).getAllByRole('listitem').map(item => item.textContent)).toEqual([
      'Definir objetivo', 'Organizar requisitos', 'Documentar decisões',
    ]);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows explicit empty and unavailable states without fabricated steps', () => {
    open('?vista=whiteboard');
    const select = screen.getByRole('combobox', { name: 'Cenário da prévia' });
    fireEvent.change(select, { target: { value: 'empty' } });
    expect(screen.getByRole('heading', { name: 'Nenhum fluxo fictício' })).toBeVisible();
    expect(screen.queryByRole('list', { name: 'Fluxo de planejamento' })).not.toBeInTheDocument();
    fireEvent.change(select, { target: { value: 'unavailable' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Prévia indisponível');
    expect(screen.queryByText('Revisão 3')).not.toBeInTheDocument();
  });

  it('changes only preview presentation when selecting the theme', () => {
    open('?vista=whiteboard');
    const select = screen.getByRole('combobox', { name: 'Tema da prévia' });
    fireEvent.change(select, { target: { value: 'dark' } });
    expect(screen.getByRole('main').closest('.ao-ui')).toHaveAttribute('data-ao-theme', 'dark');
    expect(screen.getByText('Revisão 3')).toBeVisible();
  });

  it.each(['other', 'whiteboard&vista=whiteboard'])('leaves the existing demo unchanged for %s', (value) => {
    open('?vista=' + value);
    expect(screen.queryByText('Prévia local — dados fictícios; sem editar ou executar.')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Whiteboard em preparação' })).toBeVisible();
  });
});
