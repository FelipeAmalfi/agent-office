import { fireEvent, render, screen, within } from '@testing-library/react';
import { HashRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { DemoApp } from '../DemoApp';
import { ProjectContent } from './ProjectsPreview';
import { formatProjectDate, projectExamples, resolveProjectDetail } from './projects-example';
import type { ProjectExample } from './projects-example';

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


const firstProject = projectExamples[0];
const secondProject = projectExamples[1];
const firstMilestone = firstProject.milestones[0];
const secondMilestone = secondProject.milestones[0];

/** Malformed local test cases deliberately exercise the runtime check, not an external decoder. */
function fixtureWith(project: ProjectExample, changes: Record<string, unknown>): ProjectExample {
  return { ...project, ...changes } as unknown as ProjectExample;
}

function withoutNextMilestoneId(project: ProjectExample): ProjectExample {
  const fixture: Record<string, unknown> = { ...project };
  delete fixture.nextMilestoneId;
  return fixture as unknown as ProjectExample;
}

function catalog() {
  return within(screen.getByRole('region', { name: 'Catálogo de projetos' }));
}

function nextMilestones() {
  return [
    ...catalog().getAllByText('Próximo marco').map(label => label.nextElementSibling?.textContent),
    detail().getByText('Próximo marco').nextElementSibling?.textContent,
  ];
}

function expectUnavailable() {
  expect(screen.getByRole('alert')).toHaveTextContent('Prévia indisponível');
  expect(screen.queryByRole('region', { name: 'Catálogo de projetos' })).not.toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Detalhe do projeto fictício' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
  expect(screen.queryByText(horizon)).not.toBeInTheDocument();
  expect(screen.queryByText(farol)).not.toBeInTheDocument();
}

describe('AO046 P04/P08 exact local milestone references', () => {
  it('stores the explicit milestone identity instead of a duplicated display label', () => {
    expect(firstProject).toHaveProperty('nextMilestoneId', firstMilestone.id);
    expect(firstProject).not.toHaveProperty('nextMilestone');
    expect(secondProject).toHaveProperty('nextMilestoneId', null);
  });

  it('projects the title of only the referenced own milestone in both views, preserving list order and input', () => {
    const milestones = Object.freeze([
      Object.freeze({ ...firstMilestone, title: 'Título coincidente', date: '2028-02-29' }),
      Object.freeze({ id: 'example-milestone-extra-a', title: 'Título coincidente', status: 'Rascunho', date: '2000-02-29' }),
      Object.freeze({ id: 'example-milestone-extra-b', title: 'Marco explícito', status: 'Planejado', date: null }),
    ]);
    const first = Object.freeze(fixtureWith(firstProject, { milestones, nextMilestoneId: milestones[2].id }));
    const second = Object.freeze(fixtureWith(secondProject, { nextMilestoneId: null }));
    const examples = Object.freeze([first, second]);
    const original = JSON.stringify(examples);

    const { rerender } = render(<ProjectContent examples={examples} selectedId={first.id} onSelect={() => undefined} />);
    expect(nextMilestones()).toEqual(['Marco explícito', 'Não informado', 'Marco explícito']);
    expect(within(detail().getByRole('list')).getAllByRole('listitem').map(item =>
      within(item).getByText('Data ilustrativa').nextElementSibling?.textContent,
    )).toEqual(['29/02/2028', '29/02/2000', 'Não informado']);
    expect(within(detail().getByRole('list')).getAllByText('Título coincidente')).toHaveLength(2);

    rerender(<ProjectContent examples={examples} selectedId={second.id} onSelect={() => undefined} />);
    expect(nextMilestones()).toEqual(['Marco explícito', 'Não informado', 'Não informado']);
    rerender(<ProjectContent examples={examples} selectedId={first.id} onSelect={() => undefined} />);
    expect(nextMilestones()).toEqual(['Marco explícito', 'Não informado', 'Marco explícito']);
    expect(resolveProjectDetail(examples, first.id)).toBe(first);
    expect(JSON.stringify(examples)).toBe(original);
  });

  it('keeps explicit null even when milestones exist, and never infers a milestone from order or status', () => {
    const nonempty = fixtureWith(firstProject, { nextMilestoneId: null });
    const empty = fixtureWith(secondProject, { milestones: [], nextMilestoneId: null });
    const examples = [nonempty, empty];
    const { rerender } = render(<ProjectContent examples={examples} selectedId={nonempty.id} onSelect={() => undefined} />);
    expect(nextMilestones()).toEqual(['Não informado', 'Não informado', 'Não informado']);
    expect(within(detail().getByRole('list')).getByText(firstMilestone.title)).toBeVisible();
    rerender(<ProjectContent examples={examples} selectedId={empty.id} onSelect={() => undefined} />);
    expect(nextMilestones()).toEqual(['Não informado', 'Não informado', 'Não informado']);
    expect(detail().getByText('Nenhum marco informado')).toBeVisible();
  });

  it.each([
    ['dangling', 'example-milestone-missing'],
    ['cross-project', secondMilestone.id],
    ['visible title instead of identity', firstMilestone.title],
    ['blank', ''],
    ['whitespace', '  '],
    ['padded', ' ' + firstMilestone.id],
    ['trailing newline', firstMilestone.id + '\n'],
    ['non-string', 42],
    ['missing value', undefined],
  ])('rejects %s next-milestone reference with no partial catalog, even when another project is selected', (_label, nextMilestoneId) => {
    const invalid = fixtureWith(firstProject, { nextMilestoneId });
    const valid = fixtureWith(secondProject, { nextMilestoneId: null });
    const examples = [invalid, valid];
    expect(resolveProjectDetail(examples, valid.id)).toBeUndefined();
    render(<ProjectContent examples={examples} selectedId={valid.id} onSelect={() => undefined} />);
    expectUnavailable();
  });

  it('rejects a missing next-milestone field instead of interpreting it as explicit absence', () => {
    const invalid = withoutNextMilestoneId(firstProject);
    expect(resolveProjectDetail([invalid], invalid.id)).toBeUndefined();
    render(<ProjectContent examples={[invalid]} selectedId={invalid.id} onSelect={() => undefined} />);
    expectUnavailable();
  });

  it.each([
    ['blank', ''],
    ['padded', ' ' + firstMilestone.id],
    ['trailing newline', firstMilestone.id + '\n'],
    ['non-string', 42],
    ['missing', undefined],
  ])('rejects %s milestone identity before rendering any project', (_label, id) => {
    const invalid = fixtureWith(firstProject, { nextMilestoneId: null, milestones: [{ ...firstMilestone, id }] });
    const valid = fixtureWith(secondProject, { nextMilestoneId: null });
    const examples = [invalid, valid];
    expect(resolveProjectDetail(examples, valid.id)).toBeUndefined();
    render(<ProjectContent examples={examples} selectedId={valid.id} onSelect={() => undefined} />);
    expectUnavailable();
  });

  it.each([
    ['duplicate in the same project', [firstMilestone, { ...firstMilestone, title: 'Outro título' }]],
    ['duplicate across projects', [{ ...firstMilestone, id: secondMilestone.id }]],
  ])('rejects %s, without treating matching labels as identity', (_label, milestones) => {
    const invalid = fixtureWith(firstProject, { nextMilestoneId: null, milestones });
    const valid = fixtureWith(secondProject, { nextMilestoneId: null });
    const examples = [invalid, valid];
    expect(resolveProjectDetail(examples, valid.id)).toBeUndefined();
    render(<ProjectContent examples={examples} selectedId={valid.id} onSelect={() => undefined} />);
    expectUnavailable();
  });

  it.each([
    ['spaces', firstProject.id + ' '],
    ['newline', firstProject.id + '\n'],
    ['non-string', 42],
    ['missing', undefined],
  ])('rejects an unseen project with %s identity', (_label, id) => {
    const invalid = fixtureWith(firstProject, { id, nextMilestoneId: null });
    const valid = fixtureWith(secondProject, { nextMilestoneId: null });
    const examples = [invalid, valid];
    expect(resolveProjectDetail(examples, valid.id)).toBeUndefined();
    render(<ProjectContent examples={examples} selectedId={valid.id} onSelect={() => undefined} />);
    expectUnavailable();
  });
});

describe('AO046 P04 civil-date validation', () => {
  it.each([
    [null, 'Não informado'],
    ['0001-01-01', '01/01/0001'],
    ['2027-01-15', '15/01/2027'],
    ['2028-02-29', '29/02/2028'],
    ['2000-02-29', '29/02/2000'],
    ['9999-12-31', '31/12/9999'],
  ])('formats only valid civil date or explicit null (%j)', (date, expected) => {
    expect(formatProjectDate(date)).toBe(expected);
  });

  it.each([
    '',
    '2027-02-29',
    '2100-02-29',
    '2028-02-31',
    '2027-04-31',
    '2027-00-01',
    '2027-13-01',
    '2027-01-00',
    '2027-01-32',
    '0000-01-01',
    '2027-1-01',
    '2027-01-1',
    '2027-01-01T00:00:00Z',
    '2027-01-01+03:00',
    '2027-01-01\n',
    '2027-01-01 ',
    ' 2027-01-01',
    20270101,
    undefined,
  ])('rejects invalid civil date (%j) and suppresses unrelated selected project', date => {
    const invalid = fixtureWith(firstProject, {
      nextMilestoneId: firstMilestone.id,
      milestones: [{ ...firstMilestone, date }],
    });
    const valid = fixtureWith(secondProject, { nextMilestoneId: null });
    const examples = [invalid, valid];
    expect(resolveProjectDetail(examples, valid.id)).toBeUndefined();
    expect(formatProjectDate(date as string | null)).toBeUndefined();
    render(<ProjectContent examples={examples} selectedId={valid.id} onSelect={() => undefined} />);
    expectUnavailable();
  });
});
