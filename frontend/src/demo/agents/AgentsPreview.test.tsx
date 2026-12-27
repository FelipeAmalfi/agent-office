import { fireEvent, render, screen, within } from '@testing-library/react';
import { HashRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { DemoApp } from '../DemoApp';
import { AgentContent } from './AgentsPreview';
import { agentExamples, duplicateAgentExamples, resolveAgentDetail } from './agents-example';

const aurora = 'Agente Aurora (exemplo)';
const brisa = 'Agente Brisa (exemplo)';
const heading = 'Agentes · demonstração';
const banner = 'Prévia local — agentes fictícios; sem configuração, execução ou acesso real.';
const selectAgent = (name: string, ordinal: number) =>
  screen.getByRole('button', { name: `Selecionar ${name} — agente ${String(ordinal)} de 2` });

function open(search = '?vista=agentes') {
  window.history.replaceState(null, '', '/demo.html' + search + '#/agentes');
  return render(<HashRouter><DemoApp /></HashRouter>);
}

function detail() {
  return within(screen.getByRole('region', { name: 'Detalhe do agente fictício' }));
}

describe('AO040 Agents local read-only preview', () => {
  it('A01/A04 opens the first agent and then renders only the selected details', () => {
    open();
    expect(screen.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    expect(screen.getByText(banner)).toBeVisible();
    expect(screen.getByRole('region', { name: 'Catálogo de agentes' })).toBeVisible();
    const initialUrl = window.location.href;
    expect(selectAgent(aurora, 1)).toHaveAttribute('aria-pressed', 'true');
    expect(selectAgent(aurora, 1)).toHaveTextContent('Selecionado');
    expect(selectAgent(brisa, 2)).toHaveAttribute('aria-pressed', 'false');
    expect(detail().getByText(aurora)).toBeVisible();
    expect(detail().getByText('Agrupamento de referências fictícias.')).toBeVisible();
    fireEvent.click(selectAgent(brisa, 2));
    expect(selectAgent(aurora, 1)).toHaveAttribute('aria-pressed', 'false');
    expect(selectAgent(brisa, 2)).toHaveAttribute('aria-pressed', 'true');
    expect(detail().getByText(brisa)).toBeVisible();
    expect(detail().getByText('Catálogo de categorias inventadas.')).toBeVisible();
    expect(detail().getByText('Não informado')).toBeVisible();
    expect(detail().queryByText('Agrupamento de referências fictícias.')).not.toBeInTheDocument();
    expect(window.location.href).toBe(initialUrl);
    expect(screen.getAllByRole('button')).toHaveLength(2);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('A02 distinguishes coincident names and public attributes from identity', () => {
    open();
    const scenario = screen.getByRole('combobox', { name: 'Cenário da prévia' });
    fireEvent.change(scenario, { target: { value: 'duplicates' } });
    const first = selectAgent(aurora, 1);
    const second = selectAgent(aurora, 2);
    const catalogue = within(screen.getByRole('region', { name: 'Catálogo de agentes' }));
    expect(catalogue.getAllByText('Organização de referências')).toHaveLength(2);
    expect(catalogue.getAllByText('Exemplo de perfil para documentação.')).toHaveLength(2);
    expect(first).toHaveAttribute('aria-pressed', 'true');
    expect(detail().getByText('Agrupamento de referências fictícias.')).toBeVisible();
    expect(detail().getByText('Vocabulário de uma biblioteca inventada.')).toBeVisible();
    fireEvent.click(second);
    expect(first).toHaveAttribute('aria-pressed', 'false');
    expect(second).toHaveAttribute('aria-pressed', 'true');
    expect(second).toHaveTextContent('Selecionado');
    expect(detail().getByText('Ordenação de verbetes ilustrativos.')).toBeVisible();
    expect(detail().getByText('Glossário de outro acervo inventado.')).toBeVisible();
    expect(detail().queryByText('Agrupamento de referências fictícias.')).not.toBeInTheDocument();
    expect(detail().queryByText('Vocabulário de uma biblioteca inventada.')).not.toBeInTheDocument();
  });

  it('A08 accepts exact local identity and hides all content on invalid or repeated IDs', () => {
    const first = agentExamples[0];
    expect(resolveAgentDetail(agentExamples, first.id)).toBe(first);
    expect(Object.isFrozen(agentExamples)).toBe(true);
    expect(Object.isFrozen(duplicateAgentExamples)).toBe(true);
    expect(Object.isFrozen(first)).toBe(true);
    expect(duplicateAgentExamples.every(Object.isFrozen)).toBe(true);
    expect(resolveAgentDetail([{ ...first, id: '' }, first], first.id)).toBeUndefined();
    expect(resolveAgentDetail([first, agentExamples[1], agentExamples[1]], first.id)).toBeUndefined();
    const { rerender } = render(<AgentContent examples={agentExamples} selectedId={first.id} onSelect={() => undefined} />);
    expect(detail().getByText(aurora)).toBeVisible();
    for (const id of [undefined, null, '', 1, {}, 'example-agent-A', 'unknown']) {
      rerender(<AgentContent examples={agentExamples} selectedId={id} onSelect={() => undefined} />);
      expect(screen.getByRole('alert')).toHaveTextContent('Prévia indisponível');
      expect(screen.queryByText(aurora)).not.toBeInTheDocument();
      expect(screen.queryByText(brisa)).not.toBeInTheDocument();
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
    }
    rerender(<AgentContent examples={[first, { ...first, note: 'Outra nota fictícia.' }]} selectedId={first.id} onSelect={() => undefined} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Prévia indisponível');
    expect(screen.queryByText(aurora)).not.toBeInTheDocument();
    expect(screen.queryByText('Outra nota fictícia.')).not.toBeInTheDocument();
    rerender(<AgentContent examples={[{ ...first, specialization: null, note: null }]} selectedId={first.id} onSelect={() => undefined} />);
    expect(detail().getAllByText('Não informado')).toHaveLength(2);
  });

  it.each([
    ['loading', 'Carregando prévia local', 'status'],
    ['empty', 'Nenhum agente fictício', 'heading'],
    ['unavailable', 'Prévia indisponível', 'alert'],
  ])('A03 suppresses previous content in %s and resets on return', (value, message, role) => {
    open();
    fireEvent.click(selectAgent(brisa, 2));
    const scenario = screen.getByRole('combobox', { name: 'Cenário da prévia' });
    fireEvent.change(scenario, { target: { value } });
    expect(role === 'heading' ? screen.getByRole(role, { name: message }) : screen.getByRole(role)).toHaveTextContent(message);
    expect(screen.queryByRole('region', { name: 'Detalhe do agente fictício' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Catálogo de agentes' })).not.toBeInTheDocument();
    expect(screen.queryByText(brisa)).not.toBeInTheDocument();
    expect(screen.queryByText(aurora)).not.toBeInTheDocument();
    expect(screen.queryByText('Catálogo de categorias inventadas.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    fireEvent.change(scenario, { target: { value: 'populated' } });
    expect(selectAgent(aurora, 1)).toHaveAttribute('aria-pressed', 'true');
  });

  it.each(['', '?vista=Agentes', '?vista=invalid', '?vista=agentes&vista=agentes', '?vista=agentes&vista=whiteboard', '?vista=conhecimento&vista=agentes', '?vista=projetos&vista=agentes'])('A06 preserves default for %s', search => {
    open(search);
    expect(screen.getByRole('heading', { name: 'Agentes em preparação' })).toBeVisible();
    expect(screen.getByRole('combobox', { name: /^Estado$/ })).toBeVisible();
    expect(screen.queryByRole('heading', { name: heading })).not.toBeInTheDocument();
  });
});
