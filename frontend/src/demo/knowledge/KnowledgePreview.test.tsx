import { fireEvent, render, screen } from '@testing-library/react';
import { HashRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { DemoApp } from '../DemoApp';

function open(search: string) {
  window.history.replaceState(null, '', '/demo.html' + search + '#/conhecimento');
  render(<HashRouter><DemoApp /></HashRouter>);
}

function expectSample() {
  expect(screen.getByRole('heading', { name: 'Catálogo de fontes' })).toBeVisible();
  expect(screen.getByText('Guia da biblioteca Aurora fictícia')).toBeVisible();
  expect(screen.getByText('Revisão 2')).toBeVisible();
  expect(screen.getByText('Documento local inventado')).toBeVisible();
  expect(screen.getByText('Amostra de atualização')).toBeVisible();
  expect(screen.getByText('Capítulo fictício 1, seção 2')).toBeVisible();
  expect(screen.getByText('A biblioteca de exemplo agrupa livros por assunto.')).toBeVisible();
}

function expectNoSample() {
  for (const text of [
    'Guia da biblioteca Aurora fictícia', 'Revisão 2', 'Documento local inventado',
    'Amostra de atualização', 'Capítulo fictício 1, seção 2',
    'A biblioteca de exemplo agrupa livros por assunto.',
  ]) expect(screen.queryByText(text)).not.toBeInTheDocument();
}

describe('AO036 isolated Knowledge preview', () => {
  it('presents a fictitious read-only source catalogue and citation, without actions', () => {
    open('?vista=conhecimento');
    expect(screen.getByRole('heading', { level: 1, name: 'Conhecimento · demonstração' })).toBeVisible();
    expect(screen.getByText('Prévia local — fontes fictícias; sem busca ou acesso real.')).toBeVisible();
    expect(screen.getByRole('region', { name: 'Catálogo de fontes' })).toBeVisible();
    expect(screen.getByRole('region', { name: 'Detalhe de referência fictícia' })).toBeVisible();
    expectSample();
    expect(screen.getByText('Conhecimento informa; memória sugere; propostas não autorizam ações.')).toBeVisible();
    expect(screen.getAllByRole('combobox')).toHaveLength(2);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('removes all fixture data in empty and unavailable states and restores only the fixed sample', () => {
    open('?vista=conhecimento');
    const state = screen.getByRole('combobox', { name: 'Cenário da prévia' });
    fireEvent.change(state, { target: { value: 'empty' } });
    expect(screen.getByRole('heading', { name: 'Nenhuma fonte fictícia' })).toBeVisible();
    expectNoSample();
    fireEvent.change(state, { target: { value: 'unavailable' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Prévia indisponível');
    expect(screen.queryByRole('heading', { name: 'Nenhuma fonte fictícia' })).not.toBeInTheDocument();
    expectNoSample();
    fireEvent.change(state, { target: { value: 'populated' } });
    expectSample();
  });

  it('changes theme without changing the selected scenario or source', () => {
    open('?vista=conhecimento');
    const state = screen.getByRole('combobox', { name: 'Cenário da prévia' });
    const theme = screen.getByRole('combobox', { name: 'Tema da prévia' });
    fireEvent.change(state, { target: { value: 'empty' } });
    fireEvent.change(theme, { target: { value: 'dark' } });
    expect(screen.getByRole('main').closest('.ao-ui')).toHaveAttribute('data-ao-theme', 'dark');
    expect(screen.getByRole('heading', { name: 'Nenhuma fonte fictícia' })).toBeVisible();
    expectNoSample();
    fireEvent.change(state, { target: { value: 'populated' } });
    expectSample();
    fireEvent.change(theme, { target: { value: 'light' } });
    expect(screen.getByRole('main').closest('.ao-ui')).toHaveAttribute('data-ao-theme', 'light');
    expectSample();
  });

  it.each(['', '?vista=invalid', '?vista=conhecimento&vista=conhecimento', '?vista=whiteboard&vista=conhecimento', '?vista=conhecimento&vista=whiteboard'])('preserves existing demo for query %s', search => {
    open(search);
    expect(screen.getByRole('heading', { name: 'Biblioteca em preparação' })).toBeVisible();
    expect(screen.getByRole('combobox', { name: 'Estado', exact: true })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Conhecimento · demonstração' })).not.toBeInTheDocument();
  });

  it('preserves exact singleton Whiteboard preview', () => {
    open('?vista=whiteboard');
    expect(screen.getByRole('heading', { name: 'Whiteboard · Projeto Atlas fictício' })).toBeVisible();
    expect(screen.queryByText('Guia da biblioteca Aurora fictícia')).not.toBeInTheDocument();
  });
});
