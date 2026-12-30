import type { ProjectsLabels, ProjectsState } from './model';

interface ProjectsViewProps {
  readonly state: ProjectsState;
  readonly selectedId: string | null;
  readonly onSelect: (id: string) => void;
  readonly labels: ProjectsLabels;
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- RED skeleton, replaced by the implementation.
export function ProjectsView(_props: ProjectsViewProps) {
  return null;
}
