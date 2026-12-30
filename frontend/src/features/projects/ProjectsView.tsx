import { Badge, Button, EmptyState, Facts, Feedback, Grid, ItemList, Panel, PanelHeader, Stack } from '@agent-office/design-system';
import type { MilestoneItem, ProjectItem, ProjectsLabels, ProjectsState } from './model';

function MilestoneList({ milestones, labels }: { readonly milestones: readonly MilestoneItem[]; readonly labels: ProjectsLabels }) {
  if (milestones.length === 0) return <p>{labels.noMilestones}</p>;
  return (
    <ItemList>
      {milestones.map(milestone => <li key={milestone.id}>
        <Panel as="div" appearance="subtle">
          <Stack gap="small">
            <p><strong>{milestone.title}</strong></p>
            <Facts items={[
              { label: labels.milestoneStatus, value: milestone.status },
              { label: labels.milestoneDate, value: milestone.date ?? labels.notInformed },
            ]} />
          </Stack>
        </Panel>
      </li>)}
    </ItemList>
  );
}

function ProjectDetail({ project, labels }: { readonly project: ProjectItem; readonly labels: ProjectsLabels }) {
  return (
    <Panel aria-labelledby="project-detail-title">
      <Stack>
        <PanelHeader>
          <h2 id="project-detail-title" className="ao-ui-heading">{labels.detail}</h2>
          <Badge tone="neutral">{labels.readOnly}</Badge>
        </PanelHeader>
        <h3 className="ao-ui-heading">{project.title}</h3>
        <Facts items={[
          { label: labels.summary, value: project.summary ?? labels.notInformed },
          { label: labels.status, value: project.status },
          { label: labels.nextMilestone, value: project.nextMilestone ?? labels.notInformed },
          { label: labels.objective, value: project.objective ?? labels.notInformed },
          { label: labels.scope, value: project.scope ?? labels.notInformed },
        ]} />
        <h3 className="ao-ui-heading">{labels.milestones}</h3>
        <MilestoneList milestones={project.milestones} labels={labels} />
      </Stack>
    </Panel>
  );
}

function ProjectCatalogue({ projects, selected, onSelect, labels }: {
  readonly projects: readonly ProjectItem[];
  readonly selected: ProjectItem;
  readonly onSelect: (id: string) => void;
  readonly labels: ProjectsLabels;
}) {
  return (
    <Panel aria-labelledby="project-catalog-title">
      <Stack>
        <PanelHeader>
          <h2 id="project-catalog-title" className="ao-ui-heading">{labels.catalogue}</h2>
          {labels.catalogueBadge !== undefined && <Badge tone="neutral">{labels.catalogueBadge}</Badge>}
        </PanelHeader>
        {projects.map((project, index) => (
          <Panel key={project.id} as="div" appearance="subtle">
            <Stack gap="small">
              <Button
                variant="selection"
                aria-label={labels.selectProject(project.title, index + 1, projects.length)}
                aria-pressed={project === selected}
                onClick={() => { onSelect(project.id); }}
              >
                <span>{project.title}</span>
                <span>{project === selected ? labels.selected : labels.select}</span>
              </Button>
              <p>{project.summary ?? labels.notInformed}</p>
              <Facts items={[
                { label: labels.status, value: <Badge tone="neutral">{project.status}</Badge> },
                { label: labels.nextMilestone, value: project.nextMilestone ?? labels.notInformed },
              ]} />
            </Stack>
          </Panel>
        ))}
      </Stack>
    </Panel>
  );
}

/** Selection is an exact ID lookup, never an access decision; repeated IDs make it ambiguous. */
function findSelected(projects: readonly ProjectItem[], selectedId: string | null): ProjectItem | undefined {
  if (new Set(projects.map(project => project.id)).size !== projects.length) return undefined;
  return projects.find(project => project.id === selectedId);
}

interface ProjectsViewProps {
  readonly state: ProjectsState;
  readonly selectedId: string | null;
  readonly onSelect: (id: string) => void;
  readonly labels: ProjectsLabels;
}

/** Read-only presentation. The consumer owns reading, selection and copy. */
export function ProjectsView({ state, selectedId, onSelect, labels }: ProjectsViewProps) {
  if (state.kind === 'loading') return <Feedback kind="status">{labels.loading}</Feedback>;
  if (state.kind === 'unavailable') return <Feedback kind="error">{labels.unavailable}</Feedback>;
  if (state.projects.length === 0) return <EmptyState title={labels.emptyTitle}>{labels.emptyDetail}</EmptyState>;
  const selected = findSelected(state.projects, selectedId);
  if (!selected) return <Feedback kind="error">{labels.unavailable}</Feedback>;
  return (
    <Grid>
      <ProjectCatalogue projects={state.projects} selected={selected} onSelect={onSelect} labels={labels} />
      <ProjectDetail project={selected} labels={labels} />
    </Grid>
  );
}
