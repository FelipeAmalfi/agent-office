/** Entirely invented, immutable metadata for the development-only gallery. */
export interface ProjectExample {
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  readonly status: string;
  readonly nextMilestone: string | null;
  readonly objective: string;
  readonly scope: string;
  readonly milestones: readonly {
    readonly id: string;
    readonly title: string;
    readonly status: string;
    readonly date: string | null;
  }[];
}

const horizon: ProjectExample = {
  id: 'example-project-a',
  title: 'Projeto Horizonte (exemplo)',
  summary: 'Catálogo de documentação de uma biblioteca inventada.',
  status: 'Planejado',
  nextMilestone: 'Revisar glossário',
  objective: 'Organizar os termos da biblioteca fictícia.',
  scope: 'Glossário e classificação ilustrativos.',
  milestones: [{ id: 'example-milestone-a', title: 'Revisar glossário', status: 'Planejado', date: null }],
};

const farol: ProjectExample = {
  id: 'example-project-b',
  title: 'Projeto Farol (exemplo)',
  summary: 'Organizar um catálogo de eventos fictícios.',
  status: 'Concluído',
  nextMilestone: null,
  objective: 'Documentar tipos de eventos inventados.',
  scope: 'Inventário e índice ilustrativos.',
  milestones: [
    { id: 'example-milestone-b', title: 'Inventário de exemplo', status: 'Concluído', date: null },
    { id: 'example-milestone-c', title: 'Índice de exemplo', status: 'Concluído', date: '2027-01-15' },
  ],
};

const alternate: ProjectExample = {
  ...horizon,
  id: 'example-project-c',
  objective: 'Classificar acervos fictícios por categoria.',
  scope: 'Categorias ilustrativas de outro acervo.',
  milestones: [{ id: 'example-milestone-d', title: 'Revisar glossário', status: 'Rascunho', date: '2027-02-02' }],
};

const withoutMilestones: ProjectExample = {
  ...farol,
  id: 'example-project-d',
  milestones: [],
};

function immutableProject(project: ProjectExample): ProjectExample {
  return Object.freeze({
    ...project,
    milestones: Object.freeze(project.milestones.map(milestone => Object.freeze({ ...milestone }))),
  });
}

export const projectExamples: readonly ProjectExample[] = Object.freeze([horizon, farol].map(immutableProject));
export const duplicateExamples: readonly ProjectExample[] = Object.freeze([horizon, alternate].map(immutableProject));
export const noMilestoneExamples: readonly ProjectExample[] = Object.freeze([withoutMilestones].map(immutableProject));

export type ProjectsPreviewState = 'populated' | 'duplicates' | 'no-milestones' | 'loading' | 'empty' | 'unavailable';

export function parseProjectsPreviewState(value: string): ProjectsPreviewState {
  switch (value) {
    case 'populated':
    case 'duplicates':
    case 'no-milestones':
    case 'loading':
    case 'empty':
    case 'unavailable':
      return value;
    default:
      return 'unavailable';
  }
}

export function examplesFor(state: ProjectsPreviewState): readonly ProjectExample[] {
  switch (state) {
    case 'populated': return projectExamples;
    case 'duplicates': return duplicateExamples;
    case 'no-milestones': return noMilestoneExamples;
    default: return [];
  }
}

/** Selection is an exact local identity lookup, never a permission or access decision. */
export function resolveProjectDetail(examples: readonly ProjectExample[], id: string | null): ProjectExample | undefined {
  if (id === null || id.length === 0) return undefined;
  const ids = examples.map(example => example.id);
  if (ids.some(value => value.length === 0) || new Set(ids).size !== ids.length) return undefined;
  return examples.find(example => example.id === id);
}

/** Formatter for closed local ISO civil-date fixtures only, not an external-input parser. */
export function formatProjectDate(date: string | null): string {
  return date === null ? 'Não informado' : date.slice(8, 10) + '/' + date.slice(5, 7) + '/' + date.slice(0, 4);
}
