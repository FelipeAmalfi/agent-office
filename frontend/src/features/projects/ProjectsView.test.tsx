import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ProjectsView } from './index';
import type { ProjectItem, ProjectsLabels, ProjectsState } from './model';

const labels: ProjectsLabels = {
  catalogue: 'Lista', detail: 'Detalhe', readOnly: 'Leitura', select: 'Abrir', selected: 'Aberto',
  selectProject: (title, ordinal, total) => `Abrir ${title} (${String(ordinal)}/${String(total)})`,
  summary: 'Resumo', status: 'Situação', nextMilestone: 'Próximo', objective: 'Objetivo', scope: 'Escopo',
  milestones: 'Marcos', milestoneStatus: 'Situação do marco', milestoneDate: 'Data',
  noMilestones: 'Sem marcos', notInformed: 'Ausente',
  loading: 'Lendo', emptyTitle: 'Nada aqui', emptyDetail: 'Lista lida, sem itens.', unavailable: 'Fora do ar',
};

const first: ProjectItem = {
  id: 'p-1', title: 'Projeto fictício', status: 'Rascunho', summary: 'Resumo um', objective: 'Objetivo um',
  scope: 'Escopo um', nextMilestone: 'Marco um',
  milestones: [
    { id: 'm-2', title: 'Marco dois', status: 'Planejado', date: '02/02/2027' },
    { id: 'm-1', title: 'Marco um', status: 'Concluído', date: null },
  ],
};
/** Same visible title as `first`; only identity and content tell them apart. */
const second: ProjectItem = {
  id: 'p-2', title: 'Projeto fictício', status: 'Planejado', summary: null, objective: null,
  scope: null, nextMilestone: null, milestones: [],
};
const ready: ProjectsState = { kind: 'ready', projects: [first, second] };

function view(state: ProjectsState, selectedId: string | null, onSelect = vi.fn(), copy = labels) {
  return <ProjectsView state={state} selectedId={selectedId} onSelect={onSelect} labels={copy} />;
}
const option = (ordinal: number) => screen.getByRole('button', { name: `Abrir Projeto fictício (${String(ordinal)}/2)` });
const detailRegion = () => screen.getByRole('region', { name: 'Detalhe' });
const detail = () => within(detailRegion());
const factOf = (scope: HTMLElement, label: string) => within(scope).getByText(label).nextElementSibling?.textContent;

function expectNoProjectContent() {
  expect(screen.queryByRole('region', { name: 'Lista' })).not.toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Detalhe' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
  expect(screen.queryByText('Projeto fictício')).not.toBeInTheDocument();
  expect(screen.queryByText('Marco um')).not.toBeInTheDocument();
}

describe('AO050 Projects read presentation', () => {
  it('A50-01 shows the catalogue in source order and only the selected detail', () => {
    render(view(ready, 'p-1'));
    expect(screen.getAllByRole('button')).toEqual([option(1), option(2)]);
    expect(option(1)).toHaveAttribute('aria-pressed', 'true');
    expect(option(1)).toHaveTextContent('Aberto');
    expect(option(2)).toHaveAttribute('aria-pressed', 'false');
    expect(option(2)).toHaveTextContent('Abrir');
    expect(['Resumo', 'Situação', 'Próximo', 'Objetivo', 'Escopo'].map(label => factOf(detailRegion(), label)))
      .toEqual(['Resumo um', 'Rascunho', 'Marco um', 'Objetivo um', 'Escopo um']);
    const milestones = within(detail().getByRole('list')).getAllByRole('listitem');
    expect(milestones.map(item => factOf(item, 'Data'))).toEqual(['02/02/2027', 'Ausente']);
    expect(milestones.map(item => factOf(item, 'Situação do marco'))).toEqual(['Planejado', 'Concluído']);
  });

  it('A50-02 reports the chosen ID and changes only when the consumer changes the selection', () => {
    const onSelect = vi.fn();
    const { rerender } = render(view(ready, 'p-1', onSelect));
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.click(option(2));
    expect(onSelect.mock.calls).toEqual([['p-2']]);
    expect(option(1)).toHaveAttribute('aria-pressed', 'true');
    expect(detail().getByText('Objetivo um')).toBeVisible();
    rerender(view(ready, 'p-2', onSelect));
    expect(option(1)).toHaveAttribute('aria-pressed', 'false');
    expect(option(2)).toHaveAttribute('aria-pressed', 'true');
    expect(detail().queryByText('Objetivo um')).not.toBeInTheDocument();
  });

  it('A50-03 states every absent value without inferring it from other data', () => {
    const withMilestones: ProjectItem = { ...second, milestones: first.milestones };
    const { rerender } = render(view(ready, 'p-2'));
    expect(['Resumo', 'Próximo', 'Objetivo', 'Escopo'].map(label => factOf(detailRegion(), label)))
      .toEqual(['Ausente', 'Ausente', 'Ausente', 'Ausente']);
    expect(detail().getByText('Sem marcos')).toBeVisible();
    expect(detail().queryByRole('list')).not.toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Lista' })).getAllByText('Ausente')).toHaveLength(2);
    rerender(view({ kind: 'ready', projects: [first, withMilestones] }, 'p-2'));
    expect(factOf(detailRegion(), 'Próximo')).toBe('Ausente');
    expect(detail().queryByText('Sem marcos')).not.toBeInTheDocument();
  });

  it.each<[string, ProjectsState, string, string]>([
    ['loading', { kind: 'loading' }, 'status', 'Lendo'],
    ['unavailable', { kind: 'unavailable' }, 'alert', 'Fora do ar'],
    ['empty', { kind: 'ready', projects: [] }, 'region', 'Nada aqui'],
  ])('A50-04 replaces previous content when the state is %s', (_name, state, role, message) => {
    const { rerender } = render(view(ready, 'p-1'));
    expect(detail().getByText('Objetivo um')).toBeVisible();
    rerender(view(state, 'p-1'));
    expect(screen.getByRole(role)).toHaveTextContent(message);
    expect(screen.queryAllByRole('status')).toHaveLength(role === 'status' ? 1 : 0);
    expect(screen.queryAllByRole('alert')).toHaveLength(role === 'alert' ? 1 : 0);
    expectNoProjectContent();
  });

  it.each([null, '', 'P-1', ' p-1', 'unknown'])('A50-05 refuses the unresolved selection %j as a whole', selectedId => {
    render(view(ready, selectedId));
    expect(screen.getByRole('alert')).toHaveTextContent('Fora do ar');
    expectNoProjectContent();
  });

  it('A50-06 refuses a catalogue with a repeated ID, even when another project is selected', () => {
    render(view({ kind: 'ready', projects: [first, second, { ...second, title: 'Outro' }] }, 'p-1'));
    expect(screen.getByRole('alert')).toHaveTextContent('Fora do ar');
    expectNoProjectContent();
    expect(screen.queryByText('Outro')).not.toBeInTheDocument();
  });

  it('A50-07 renders source text literally and qualifies the catalogue only when asked', () => {
    const literal: ProjectItem = { ...first, title: '<b>{title}</b>' };
    const state: ProjectsState = { kind: 'ready', projects: [literal] };
    const { container, rerender } = render(view(state, 'p-1'));
    const catalogue = () => within(screen.getByRole('region', { name: 'Lista' }));
    expect(screen.getByRole('button', { name: 'Abrir <b>{title}</b> (1/1)' })).toBeVisible();
    expect(container.querySelector('b')).toBeNull();
    expect(catalogue().queryByText('Exemplo')).not.toBeInTheDocument();
    rerender(view(state, 'p-1', vi.fn(), { ...labels, catalogueBadge: 'Exemplo' }));
    expect(catalogue().getByText('Exemplo')).toBeVisible();
  });
});
