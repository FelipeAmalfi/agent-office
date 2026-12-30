import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { App } from './App';
import { DemoApp } from '../demo/DemoApp';
import { demoSessions } from '../demo/fixtures';
import { demoReadyA } from '../demo/run-fixtures';
describe('AO028 C1–C8: final Design System migration', () => {
  it('C1–C2 Given an authorized scope and ready runs, then summary, selection and detail use DS with native semantics', () => {
    render(<MemoryRouter initialEntries={['/execucoes']}><App session={demoSessions.authorized.session} runs={demoReadyA}/></MemoryRouter>);
    const summary = screen.getByRole('region', { name: 'Resumo da lista' });
    const list = screen.getByRole('region', { name: 'Lista de execuções' });
    const detail = screen.getByRole('region', { name: 'Detalhe da execução' });
    expect(summary).toHaveClass('ao-ui-panel');
    expect(list).toHaveClass('ao-ui-panel');
    expect(detail).toHaveClass('ao-ui-panel');
    const row = within(list).getByRole('button', { name: /^Execução fictícia 1/ });
    expect(row).toHaveClass('ao-ui-button');
    expect(row).toHaveAttribute('type', 'button');
    expect(row).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(row);
    expect(row).toHaveAttribute('aria-pressed', 'true');
    expect(detail).toHaveTextContent('Evidência fictícia A de análise');
    expect(within(detail).getByText('Concluída')).toHaveClass('ao-ui-badge--good');
  });
  it('C3 Given completed results, then native article, ordered evidence and internal CTA use DS', () => {
    render(<MemoryRouter initialEntries={['/feed']}><App session={demoSessions.authorized.session} runs={demoReadyA}/></MemoryRouter>);
    const results = screen.getByRole('region', { name: 'Resultados de execuções' });
    const article = within(results).getByRole('article');
    expect(results).toHaveClass('ao-ui-panel');
    expect(article).toHaveClass('ao-ui-panel');
    expect(within(article).getByRole('heading', { level: 3 })).toHaveTextContent('Execução fictícia 1');
    expect(within(article).getByRole('list', { name: 'Evidências' }).tagName).toBe('OL');
    expect(within(article).getByText('Concluída')).toHaveClass('ao-ui-badge--good');
    expect(within(results).getByRole('link', { name: 'Ver Mission Control' })).toHaveClass('ao-ui-link');
  });
  it('C4 Given development demo, then both native selections are inside DS theme and labeled', () => {
    render(<MemoryRouter><DemoApp /></MemoryRouter>);
    const banner = screen.getByRole('complementary', { name: 'Modo demonstração' });
    expect(banner.closest('.ao-ui')).not.toBeNull();
    expect(within(banner).getByRole('combobox', { name: 'Estado' })).toHaveClass('ao-ui-select');
    expect(within(banner).getByRole('combobox', { name: 'Execuções' })).toHaveClass('ao-ui-select');
  });
});
