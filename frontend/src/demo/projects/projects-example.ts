/** Entirely invented, immutable metadata for the development-only gallery. */
interface MilestoneExample {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly date: string | null;
}

export interface ProjectExample {
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  readonly status: string;
  readonly nextMilestoneId: string | null;
  readonly objective: string;
  readonly scope: string;
  readonly milestones: readonly MilestoneExample[];
}

const horizon: ProjectExample = {
  id: 'example-project-a',
  title: 'Projeto Horizonte (exemplo)',
  summary: 'Catálogo de documentação de uma biblioteca inventada.',
  status: 'Planejado',
  nextMilestoneId: 'example-milestone-a',
  objective: 'Organizar os termos da biblioteca fictícia.',
  scope: 'Glossário e classificação ilustrativos.',
  milestones: [{ id: 'example-milestone-a', title: 'Revisar glossário', status: 'Planejado', date: null }],
};

const farol: ProjectExample = {
  id: 'example-project-b',
  title: 'Projeto Farol (exemplo)',
  summary: 'Organizar um catálogo de eventos fictícios.',
  status: 'Concluído',
  nextMilestoneId: null,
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
  nextMilestoneId: 'example-milestone-d',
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

type MilestoneView = Omit<MilestoneExample, 'date'> & { readonly dateLabel: string };

export interface ProjectView {
  readonly source: ProjectExample;
  readonly nextMilestoneLabel: string;
  readonly milestones: readonly MilestoneView[];
}

const notInformed = 'Não informado';

function isLocalId(value: unknown): value is string {
  return typeof value === 'string' && value.trim() === value && /^[a-z][a-z0-9-]*$/.test(value);
}

function hasCivilDateShape(value: unknown): value is string {
  return typeof value === 'string' && value.length === 10 && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value);
}

/** Formatter for closed local civil-date fixtures only; no time zone or inferred date. */
export function formatProjectDate(date: string | null): string | undefined {
  if (date === null) return notInformed;
  if (!hasCivilDateShape(date)) return undefined;

  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8, 10));
  if (year === 0 || month < 1 || month > 12 || day < 1) return undefined;
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const monthLengths = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (day > monthLengths[month - 1]) return undefined;
  return date.slice(8, 10) + '/' + date.slice(5, 7) + '/' + date.slice(0, 4);
}

/** All-or-nothing projection of the fictional catalogue, including unselected rows. */
export function projectCatalogue(examples: readonly ProjectExample[]): readonly ProjectView[] | undefined {
  const projectIds = new Set<string>();
  const milestoneIds = new Set<string>();
  const views: ProjectView[] = [];

  for (const source of examples) {
    if (!isLocalId(source.id) || projectIds.has(source.id)) return undefined;
    projectIds.add(source.id);

    const milestones: MilestoneView[] = [];
    for (const milestone of source.milestones) {
      const dateLabel = formatProjectDate(milestone.date);
      if (!isLocalId(milestone.id) || milestoneIds.has(milestone.id) || dateLabel === undefined) return undefined;
      milestoneIds.add(milestone.id);
      milestones.push(Object.freeze({
        id: milestone.id, title: milestone.title, status: milestone.status, dateLabel,
      }));
    }

    let nextMilestoneLabel = notInformed;
    if (source.nextMilestoneId !== null) {
      if (!isLocalId(source.nextMilestoneId)) return undefined;
      const next = milestones.find(milestone => milestone.id === source.nextMilestoneId);
      if (!next) return undefined;
      nextMilestoneLabel = next.title;
    }

    views.push(Object.freeze({ source, nextMilestoneLabel, milestones: Object.freeze(milestones) }));
  }

  return Object.freeze(views);
}

/** Selection is an exact local identity lookup, never a permission or access decision. */
export function resolveProjectDetail(examples: readonly ProjectExample[], id: string | null): ProjectExample | undefined {
  if (!isLocalId(id)) return undefined;
  return projectCatalogue(examples)?.find(view => view.source.id === id)?.source;
}
