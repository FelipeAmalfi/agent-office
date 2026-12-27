import { useState } from 'react';
import {
  Badge, Button, DARK_THEME, EmptyState, Eyebrow, Facts, Feedback, Grid, ItemList,
  Label, LIGHT_THEME, Panel, PanelHeader, Select, Stack, ThemeScope,
} from '@agent-office/design-system';
import type { ThemeConfig } from '@agent-office/design-system';
import { examplesFor, formatProjectDate, parseProjectsPreviewState, resolveProjectDetail } from './projects-example';
import type { ProjectExample, ProjectsPreviewState } from './projects-example';

const notInformed = 'Não informado';

export function ProjectDetail({ project }: { readonly project: ProjectExample }) {
  return (
    <Panel aria-labelledby="project-detail-title">
      <Stack>
        <PanelHeader>
          <h2 id="project-detail-title" className="ao-ui-heading">Detalhe do projeto fictício</h2>
          <Badge tone="neutral">Somente leitura</Badge>
        </PanelHeader>
        <h3 className="ao-ui-heading">{project.title}</h3>
        <Facts items={[
          { label: 'Resumo', value: project.summary },
          { label: 'Estado do projeto', value: project.status },
          { label: 'Próximo marco', value: project.nextMilestone ?? notInformed },
          { label: 'Objetivo', value: project.objective },
          { label: 'Escopo', value: project.scope },
        ]} />
        <h3 className="ao-ui-heading">Marcos do projeto</h3>
        {project.milestones.length === 0 ? (
          <p>Nenhum marco informado</p>
        ) : (
          <ItemList>
            {project.milestones.map(milestone => <li key={milestone.id}>
              <Panel as="div" appearance="subtle">
                <Stack gap="small">
                  <p><strong>{milestone.title}</strong></p>
                  <Facts items={[
                    { label: 'Estado do marco', value: milestone.status },
                    { label: 'Data ilustrativa', value: formatProjectDate(milestone.date) },
                  ]} />
                </Stack>
              </Panel>
            </li>)}
          </ItemList>
        )}
      </Stack>
    </Panel>
  );
}

export function ProjectContent({ examples, selectedId, onSelect }: {
  readonly examples: readonly ProjectExample[];
  readonly selectedId: string | null;
  readonly onSelect: (id: string) => void;
}) {
  const selected = resolveProjectDetail(examples, selectedId);
  if (!selected) return <Feedback kind="error">Prévia indisponível</Feedback>;
  return (
    <Grid>
      <Panel aria-labelledby="project-catalog-title">
        <Stack>
          <PanelHeader>
            <h2 id="project-catalog-title" className="ao-ui-heading">Catálogo de projetos</h2>
            <Badge tone="neutral">Amostra</Badge>
          </PanelHeader>
          {examples.map((project, index) => (
            <Panel key={project.id} as="div" appearance="subtle">
              <Stack gap="small">
                <Button
                  variant="selection"
                  aria-label={`Selecionar ${project.title} — projeto ${String(index + 1)} de ${String(examples.length)}`}
                  aria-pressed={project.id === selected.id}
                  onClick={() => { onSelect(project.id); }}
                >
                  <span>{project.title}</span>
                  <span>{project.id === selected.id ? 'Selecionado' : 'Selecionar'}</span>
                </Button>
                <p>{project.summary}</p>
                <Facts items={[
                  { label: 'Estado do projeto', value: <Badge tone="neutral">{project.status}</Badge> },
                  { label: 'Próximo marco', value: project.nextMilestone ?? notInformed },
                ]} />
              </Stack>
            </Panel>
          ))}
        </Stack>
      </Panel>
      <ProjectDetail project={selected} />
    </Grid>
  );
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
    if (state === 'loading') return <Feedback kind="status">Carregando prévia local</Feedback>;
    if (state === 'empty') return <EmptyState title="Nenhum projeto fictício">Não há projetos nesta amostra local.</EmptyState>;
    if (state === 'unavailable') return <Feedback kind="error">Prévia indisponível</Feedback>;
    return <ProjectContent examples={examplesFor(state)} selectedId={selectedId} onSelect={setSelectedId} />;
  }

  return (
    <ThemeScope theme={selectedTheme}>
      <aside className="demo-banner" aria-label="Modo demonstração">
        <p><strong>Prévia local — projetos fictícios; sem acesso real.</strong></p>
        <Label>
          Cenário da prévia
          <Select name="projects-state" value={state} onChange={event => { selectScenario(event.target.value); }}>
            <option value="populated">Projetos de exemplo</option>
            <option value="duplicates">Títulos coincidentes</option>
            <option value="no-milestones">Sem marcos</option>
            <option value="loading">Carregando</option>
            <option value="empty">Vazio</option>
            <option value="unavailable">Indisponível</option>
          </Select>
        </Label>
        <Label>
          Tema da prévia
          <Select name="projects-theme" value={selectedTheme.mode} onChange={event => {
            setSelectedTheme(event.target.value === 'dark' ? DARK_THEME : LIGHT_THEME);
          }}>
            <option value="light">Claro</option>
            <option value="dark">Escuro</option>
          </Select>
        </Label>
      </aside>
      <main className="main-content">
        <header className="page-heading">
          <Eyebrow>Projetos · prévia visual</Eyebrow>
          <h1>Projetos · demonstração</h1>
          <p>Catálogo estático e detalhe de projetos inventados, sem acesso ou autorização.</p>
        </header>
        {content()}
      </main>
    </ThemeScope>
  );
}
