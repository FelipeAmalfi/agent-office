import { fireEvent, render, screen, within } from '@testing-library/react';
import { HashRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { DemoApp } from '../DemoApp';
import { ApprovalContent } from './ApprovalsPreview';
import { approvalExamples, duplicateApprovalExamples, resolveApprovalDetail } from './approvals-example';

const aurora = 'Solicitação Aurora (exemplo)';
const brisa = 'Solicitação Brisa (exemplo)';
const heading = 'Aprovações · demonstração';
const banner = 'Prévia local — solicitações fictícias; sem decisão, autorização ou ação real.';
const selectRequest = (name: string, ordinal: number) =>
  screen.getByRole('button', { name: `Selecionar ${name} — solicitação ${String(ordinal)} de 2` });

function open(search = '?vista=aprovacoes') {
  window.history.replaceState(null, '', '/demo.html' + search + '#/aprovacoes');
  return render(<HashRouter><DemoApp /></HashRouter>);
}

function detail() {
  return within(screen.getByRole('region', { name: 'Detalhe da solicitação fictícia' }));
}

describe('AO041 Approvals local read-only preview', () => {
  it('B01/B04 opens the first request and then renders only the selected details', () => {
    open();
    expect(screen.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    expect(screen.getByText(banner)).toBeVisible();
    expect(detail().getByText('Somente leitura')).toBeVisible();
    expect(detail().getByText('Nenhuma decisão pode ser registrada nesta prévia.')).toBeVisible();
    expect(detail().getByText('Revisão 1 (exemplo)')).toBeVisible();
    expect(screen.getByRole('region', { name: 'Solicitações fictícias' })).toBeVisible();
    const initialUrl = window.location.href;
    expect(selectRequest(aurora, 1)).toHaveAttribute('aria-pressed', 'true');
    expect(selectRequest(aurora, 1)).toHaveTextContent('Selecionado');
    expect(selectRequest(brisa, 2)).toHaveAttribute('aria-pressed', 'false');
    expect(detail().getByText(aurora)).toBeVisible();
    expect(detail().getByText('Revisão de um índice inventado.')).toBeVisible();
    fireEvent.click(selectRequest(brisa, 2));
    expect(selectRequest(aurora, 1)).toHaveAttribute('aria-pressed', 'false');
    expect(selectRequest(brisa, 2)).toHaveAttribute('aria-pressed', 'true');
    expect(detail().getByText(brisa)).toBeVisible();
    expect(detail().getByText('Conferência de categorias inventadas.')).toBeVisible();
    expect(detail().getByText('Não informado')).toBeVisible();
    expect(detail().queryByText('Revisão de um índice inventado.')).not.toBeInTheDocument();
    expect(window.location.href).toBe(initialUrl);
    expect(screen.getAllByRole('button')).toHaveLength(2);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('B02 distinguishes coincident names and public attributes from identity', () => {
    open();
    const scenario = screen.getByRole('combobox', { name: 'Cenário da prévia' });
    fireEvent.change(scenario, { target: { value: 'duplicates' } });
    const first = selectRequest(aurora, 1);
    const second = selectRequest(aurora, 2);
    const catalogue = within(screen.getByRole('region', { name: 'Solicitações fictícias' }));
    expect(catalogue.getAllByText('Em revisão textual')).toHaveLength(2);
    expect(catalogue.getAllByText('Exemplo de registro documental.')).toHaveLength(2);
    expect(first).toHaveAttribute('aria-pressed', 'true');
    expect(detail().getByText('Revisão de um índice inventado.')).toBeVisible();
    expect(detail().getByText('Nota de uma biblioteca fictícia.')).toBeVisible();
    fireEvent.click(second);
    expect(first).toHaveAttribute('aria-pressed', 'false');
    expect(second).toHaveAttribute('aria-pressed', 'true');
    expect(second).toHaveTextContent('Selecionado');
    expect(detail().getByText('Catalogação de verbetes fictícios.')).toBeVisible();
    expect(detail().getByText('Nota de outro acervo inventado.')).toBeVisible();
    expect(detail().getByText('Revisão 2 (exemplo)')).toBeVisible();
    expect(detail().queryByText('Revisão 1 (exemplo)')).not.toBeInTheDocument();
    expect(detail().queryByText('Revisão de um índice inventado.')).not.toBeInTheDocument();
    expect(detail().queryByText('Nota de uma biblioteca fictícia.')).not.toBeInTheDocument();
  });

  it('B08 accepts exact local identity and hides all content on invalid or repeated IDs', () => {
    const first = approvalExamples[0];
    expect(resolveApprovalDetail(approvalExamples, first.id)).toBe(first);
    expect(Object.isFrozen(approvalExamples)).toBe(true);
    expect(Object.isFrozen(duplicateApprovalExamples)).toBe(true);
    expect(Object.isFrozen(first)).toBe(true);
    expect(duplicateApprovalExamples.every(Object.isFrozen)).toBe(true);
    expect(resolveApprovalDetail([{ ...first, id: '' }, first], first.id)).toBeUndefined();
    expect(resolveApprovalDetail([first, approvalExamples[1], approvalExamples[1]], first.id)).toBeUndefined();
    const { rerender } = render(<ApprovalContent examples={approvalExamples} selectedId={first.id} onSelect={() => undefined} />);
    expect(detail().getByText(aurora)).toBeVisible();
    for (const id of [undefined, null, '', 1, {}, 'example-request-A', 'unknown']) {
      rerender(<ApprovalContent examples={approvalExamples} selectedId={id} onSelect={() => undefined} />);
      expect(screen.getByRole('alert')).toHaveTextContent('Prévia indisponível');
      expect(screen.queryByText(aurora)).not.toBeInTheDocument();
      expect(screen.queryByText(brisa)).not.toBeInTheDocument();
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
    }
    rerender(<ApprovalContent examples={[first, { ...first, note: 'Outra nota fictícia.' }]} selectedId={first.id} onSelect={() => undefined} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Prévia indisponível');
    expect(screen.queryByText(aurora)).not.toBeInTheDocument();
    expect(screen.queryByText('Outra nota fictícia.')).not.toBeInTheDocument();
    rerender(<ApprovalContent examples={[{ ...first, context: null, note: null }]} selectedId={first.id} onSelect={() => undefined} />);
    expect(detail().getAllByText('Não informado')).toHaveLength(2);
  });

  it.each([
    ['loading', 'Carregando prévia local', 'status'],
    ['empty', 'Nenhuma solicitação fictícia', 'heading'],
    ['unavailable', 'Prévia indisponível', 'alert'],
  ])('B03 suppresses previous content in %s and resets on return', (value, message, role) => {
    open();
    fireEvent.click(selectRequest(brisa, 2));
    const scenario = screen.getByRole('combobox', { name: 'Cenário da prévia' });
    fireEvent.change(scenario, { target: { value } });
    expect(role === 'heading' ? screen.getByRole(role, { name: message }) : screen.getByRole(role)).toHaveTextContent(message);
    expect(screen.queryByRole('region', { name: 'Detalhe da solicitação fictícia' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Solicitações fictícias' })).not.toBeInTheDocument();
    expect(screen.queryByText(brisa)).not.toBeInTheDocument();
    expect(screen.queryByText(aurora)).not.toBeInTheDocument();
    expect(screen.queryByText('Conferência de categorias inventadas.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    fireEvent.change(scenario, { target: { value: 'populated' } });
    expect(selectRequest(aurora, 1)).toHaveAttribute('aria-pressed', 'true');
  });

  it.each(['', '?vista=Aprovacoes', '?vista=Aprovações', '?vista=invalid', '?vista=aprovacoes&vista=aprovacoes', '?vista=aprovacoes&vista=whiteboard', '?vista=conhecimento&vista=aprovacoes', '?vista=projetos&vista=aprovacoes', '?vista=agentes&vista=aprovacoes'])('B06 preserves default for %s', search => {
    open(search);
    expect(screen.getByRole('heading', { name: 'Aprovações em preparação' })).toBeVisible();
    expect(screen.getByRole('combobox', { name: /^Estado$/ })).toBeVisible();
    expect(screen.queryByRole('heading', { name: heading })).not.toBeInTheDocument();
  });
});
