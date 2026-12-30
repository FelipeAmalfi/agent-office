/**
 * Presentation input only: not an API schema, a permission or a domain rule.
 * Text arrives ready to display; null means the source did not inform it.
 */
export interface MilestoneItem {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly date: string | null;
}

export interface ProjectItem {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly summary: string | null;
  readonly objective: string | null;
  readonly scope: string | null;
  readonly nextMilestone: string | null;
  readonly milestones: readonly MilestoneItem[];
}

/** An empty catalogue is a successful read, so it is `ready` without projects. */
export type ProjectsState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'unavailable' }
  | { readonly kind: 'ready'; readonly projects: readonly ProjectItem[] };

/** Interface copy, supplied by the consumer from its own translation catalogue. */
export interface ProjectsLabels {
  readonly catalogue: string;
  /** Qualifies the whole catalogue, such as a sample. */
  readonly catalogueBadge?: string;
  readonly detail: string;
  readonly readOnly: string;
  readonly select: string;
  readonly selected: string;
  readonly selectProject: (title: string, ordinal: number, total: number) => string;
  readonly summary: string;
  readonly status: string;
  readonly nextMilestone: string;
  readonly objective: string;
  readonly scope: string;
  readonly milestones: string;
  readonly milestoneStatus: string;
  readonly milestoneDate: string;
  readonly noMilestones: string;
  readonly notInformed: string;
  readonly loading: string;
  readonly emptyTitle: string;
  readonly emptyDetail: string;
  readonly unavailable: string;
}
