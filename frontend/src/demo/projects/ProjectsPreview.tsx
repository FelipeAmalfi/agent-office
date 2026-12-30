import { useState } from 'react';
import type { ComponentProps } from 'react';
import { DARK_THEME, LIGHT_THEME } from '@agent-office/design-system';
import type { ThemeConfig } from '@agent-office/design-system';
import { ProjectsView } from '../../features/projects';
import { GalleryShell } from '../shared/GalleryShell';
import { examplesFor, parseProjectsPreviewState, projectCatalogue } from './projects-example';
import type { ProjectExample, ProjectsPreviewState, ProjectView } from './projects-example';

type ProjectsViewProps = ComponentProps<typeof ProjectsView>;

/** Gallery wording: it names the content as invented, which product copy must not do. */
const labels: ProjectsViewProps['labels'] = {
  catalogue: 'Catálogo de projetos',
  catalogueBadge: 'Amostra',
  detail: 'Detalhe do projeto fictício',
  readOnly: 'Somente leitura',
  select: 'Selecionar',
  selected: 'Selecionado',
  selectProject: (title, ordinal, total) => `Selecionar ${title} — projeto ${String(ordinal)} de ${String(total)}`,
  summary: 'Resumo',
  status: 'Estado do projeto',
  nextMilestone: 'Próximo marco',
  objective: 'Objetivo',
  scope: 'Escopo',
  milestones: 'Marcos do projeto',
  milestoneStatus: 'Estado do marco',
  milestoneDate: 'Data ilustrativa',
  noMilestones: 'Nenhum marco informado',
  notInformed: 'Não informado',
  loading: 'Carregando prévia local',
  emptyTitle: 'Nenhum projeto fictício',
  emptyDetail: 'Não há projetos nesta amostra local.',
  unavailable: 'Prévia indisponível',
};

/** The fixture projection has already validated the example and labelled absent dates and milestones. */
function toProjectItem({ source, nextMilestoneLabel, milestones }: ProjectView) {
  return {
    id: source.id,
    title: source.title,
    status: source.status,
    summary: source.summary,
    objective: source.objective,
    scope: source.scope,
    nextMilestone: nextMilestoneLabel,
    milestones: milestones.map(({ id, title, status, dateLabel }) => ({ id, title, status, date: dateLabel })),
  };
}

export function ProjectContent({ examples, selectedId, onSelect }: {
  readonly examples: readonly ProjectExample[];
  readonly selectedId: string | null;
  readonly onSelect: (id: string) => void;
}) {
  const catalogue = projectCatalogue(examples);
  const state: ProjectsViewProps['state'] = catalogue
    ? { kind: 'ready', projects: catalogue.map(toProjectItem) }
    : { kind: 'unavailable' };
  return <ProjectsView state={state} selectedId={selectedId} onSelect={onSelect} labels={labels} />;
}

function initialSelection(state: ProjectsPreviewState): string | null {
  return examplesFor(state)[0]?.id ?? null;
}

/** Developer-only state and selection. No retrieval, persistence, or authorization. */
export function ProjectsPreview({ theme }: { readonly theme: ThemeConfig }) {
  const [selectedTheme, setSelectedTheme] = useState(theme);
  const [state, setState] = useState<ProjectsPreviewState>('populated');
  const [selectedId, setSelectedId] = useState<string | null>(() => initialSelection('populated'));

  function selectScenario(value: string) {
    const next = parseProjectsPreviewState(value);
    setState(next);
    setSelectedId(initialSelection(next));
  }

  function content() {
    if (state === 'loading' || state === 'unavailable') {
      return <ProjectsView state={{ kind: state }} selectedId={null} onSelect={setSelectedId} labels={labels} />;
    }
    return <ProjectContent examples={examplesFor(state)} selectedId={selectedId} onSelect={setSelectedId} />;
  }

  return (
    <GalleryShell
      selectedTheme={selectedTheme}
      themeControlName="projects-theme"
      onThemeChange={value => { setSelectedTheme(value === 'dark' ? DARK_THEME : LIGHT_THEME); }}
      scenarioControlName="projects-state"
      scenario={state}
      scenarioOptions={[
        { value: 'populated', label: 'Projetos de exemplo' },
        { value: 'duplicates', label: 'Títulos coincidentes' },
        { value: 'no-milestones', label: 'Sem marcos' },
        { value: 'loading', label: 'Carregando' },
        { value: 'empty', label: 'Vazio' },
        { value: 'unavailable', label: 'Indisponível' },
      ]}
      onScenarioChange={selectScenario}
      banner="Prévia local — projetos fictícios; sem acesso real."
      eyebrow="Projetos · prévia visual"
      title="Projetos · demonstração"
      description="Catálogo estático e detalhe de projetos inventados, sem acesso ou autorização."
    >
      {content()}
    </GalleryShell>
  );
}
