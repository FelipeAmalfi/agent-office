import { fireEvent, render, screen, within } from '@testing-library/react';
import { HashRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { DemoApp } from '../DemoApp';
import { ProjectContent } from './ProjectsPreview';
import { projectExamples, resolveProjectDetail } from './projects-example';

const horizon = 'Projeto Horizonte (exemplo)';
const farol = 'Projeto Farol (exemplo)';
const heading = 'Projetos · demonstração';
const selectProject = (title: string, ordinal: number) =>
  screen.getByRole('button', { name: `Selecionar ${title} — projeto ${String(ordinal)} de 2` });

function open(search = '?vista=projetos') {
  window.history.replaceState(null, '', '/demo.html' + search + '#/projetos');
  return render(<HashRouter><DemoApp /></HashRouter>);
}

function detail() {
  return within(screen.getByRole('region', { name: 'Detalhe do projeto fictício' }));
}

describe('AO039 Projects local read-only preview', () => {
  it('P01/P04 opens first project, then renders only selected details and civil dates', () => {
    open();
    expect(screen.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    expect(screen.getByText('Prévia local — projetos fictícios; sem acesso real.')).toBeVisible();
    const initialUrl = window.location.href;
    expect(selectProject(horizon, 1)).toHaveAttribute('aria-pressed', 'true');
    expect(selectProject(farol, 2)).toHaveAttribute('aria-pressed', 'false');
    expect(detail().getByText(horizon)).toBeVisible();
    expect(within(detail().getByRole('list')).getByText('Revisar glossário')).toBeVisible();
    expect(detail().getAllByText('Não informado').length).toBeGreaterThan(0);
    fireEvent.click(selectProject(farol, 2));
    expect(selectProject(horizon, 1)).toHaveAttribute('aria-pressed', 'false');
    expect(selectProject(farol, 2)).toHaveAttribute('aria-pressed', 'true');
    expect(detail().getByText(farol)).toBeVisible();
    expect(detail().getByText('Inventário de exemplo')).toBeVisible();
    expect(detail().getByText('15/01/2027')).toBeVisible();
    expect(detail().queryByText('Revisar glossário')).not.toBeInTheDocument();
    expect(window.location.href).toBe(initialUrl);
  });

  it('P02 selects duplicate visible titles independently and P04 represents absent milestones', () => {
    open();
    const scenario = screen.getByRole('combobox', { name: 'Cenário da prévia' });
    fireEvent.change(scenario, { target: { value: 'duplicates' } });
    const first = selectProject(horizon, 1);
    const second = selectProject(horizon, 2);
    expect(first).toHaveAttribute('aria-pressed', 'true');
    expect(within(detail().getByRole('list')).getByText('Revisar glossário')).toBeVisible();
    fireEvent.click(second);
    expect(first).toHaveAttribute('aria-pressed', 'false');
    expect(second).toHaveAttribute('aria-pressed', 'true');
    expect(within(detail().getByRole('list')).getByText('Revisar glossário')).toBeVisible();
    expect(within(detail().getByRole('list')).getByText('02/02/2027')).toBeVisible();
    expect(within(detail().getByRole('list')).getByText('Rascunho')).toBeVisible();
    expect(within(detail().getByRole('list')).queryByText('Não informado')).not.toBeInTheDocument();
    expect(detail().getByText('Classificar acervos fictícios por categoria.')).toBeVisible();
    expect(detail().getByText('Categorias ilustrativas de outro acervo.')).toBeVisible();
    expect(detail().queryByText('Organizar os termos da biblioteca fictícia.')).not.toBeInTheDocument();
    expect(detail().queryByText('Glossário e classificação ilustrativos.')).not.toBeInTheDocument();
    fireEvent.change(scenario, { target: { value: 'no-milestones' } });
    expect(detail().getByText('Não informado')).toBeVisible();
    expect(detail().getByText('Nenhum marco informado')).toBeVisible();
  });

  it('P08 resolves exact IDs and fails closed for missing, unknown or duplicate IDs', () => {
    const first = projectExamples[0];
    expect(resolveProjectDetail(projectExamples, first.id)).toBe(first);
    expect(Object.isFrozen(projectExamples)).toBe(true);
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first.milestones)).toBe(true);
    expect(Object.isFrozen(first.milestones[0])).toBe(true);
    expect(resolveProjectDetail([{ ...first, id: '' }, first], first.id)).toBeUndefined();
    expect(resolveProjectDetail([first, projectExamples[1], projectExamples[1]], first.id)).toBeUndefined();
    const { rerender } = render(<ProjectContent examples={projectExamples} selectedId={first.id} onSelect={() => undefined} />);
    expect(detail().getByText(horizon)).toBeVisible();
    for (const id of [null, '', 'example-project-A', 'unknown']) {
      rerender(<ProjectContent examples={projectExamples} selectedId={id} onSelect={() => undefined} />);
      expect(screen.getByRole('alert')).toHaveTextContent('Prévia indisponível');
      expect(screen.queryByText(horizon)).not.toBeInTheDocument();
    }
    rerender(<ProjectContent examples={[first, { ...first, objective: 'Outro objetivo' }]} selectedId={first.id} onSelect={() => undefined} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Prévia indisponível');
    expect(screen.queryByText(horizon)).not.toBeInTheDocument();
    expect(screen.queryByText('Outro objetivo')).not.toBeInTheDocument();
  });

  it.each([
    ['loading', 'Carregando prévia local', 'status'],
    ['empty', 'Nenhum projeto fictício', 'heading'],
    ['unavailable', 'Prévia indisponível', 'alert'],
  ])('P03 suppresses the previous selection in %s and resets on return', (value, message, role) => {
    open();
    fireEvent.click(selectProject(farol, 2));
    const scenario = screen.getByRole('combobox', { name: 'Cenário da prévia' });
    fireEvent.change(scenario, { target: { value } });
    expect(role === 'heading' ? screen.getByRole(role, { name: message }) : screen.getByRole(role)).toHaveTextContent(message);
    expect(screen.queryByRole('region', { name: 'Detalhe do projeto fictício' })).not.toBeInTheDocument();
    expect(screen.queryByText(farol)).not.toBeInTheDocument();
    expect(screen.queryByText('Inventário de exemplo')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    fireEvent.change(scenario, { target: { value: 'populated' } });
    expect(selectProject(horizon, 1)).toHaveAttribute('aria-pressed', 'true');
  });

  it.each(['', '?vista=Projetos', '?vista=invalid', '?vista=projetos&vista=projetos', '?vista=projetos&vista=whiteboard', '?vista=conhecimento&vista=projetos'])('P06 preserves default for %s', search => {
    open(search);
    expect(screen.getByRole('combobox', { name: /^Estado$/ })).toBeVisible();
    expect(screen.queryByRole('heading', { name: heading })).not.toBeInTheDocument();
  });
});
