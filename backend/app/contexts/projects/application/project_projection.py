"""Pure internal read model projection."""

from dataclasses import dataclass

from app.contexts.projects.domain.project import Milestone, Project


@dataclass(frozen=True, slots=True)
class MilestoneView:
    id: str
    title: str
    status: str
    date: str | None


@dataclass(frozen=True, slots=True)
class ProjectSummary:
    id: str
    title: str
    status: str
    summary: str | None
    next_milestone: MilestoneView | None


@dataclass(frozen=True, slots=True)
class ProjectDetail:
    summary: ProjectSummary
    objective: str | None
    scope: str | None
    milestones: tuple[MilestoneView, ...]


def _view(milestone: Milestone) -> MilestoneView:
    return MilestoneView(milestone.id.as_text(), milestone.title, milestone.status, milestone.date)


def _summary(project: Project, milestones: tuple[MilestoneView, ...]) -> ProjectSummary:
    next_milestone = None
    if project.next_milestone_id is not None:
        next_id = project.next_milestone_id.as_text()
        next_milestone = next(view for view in milestones if view.id == next_id)
    return ProjectSummary(
        project.id.as_text(), project.title, project.status, project.summary, next_milestone
    )


def _snapshot(project: Project) -> Project:
    if type(project) is not Project:
        raise ValueError("Invalid project metadata")
    try:
        return Project(
            project.id,
            project.title,
            project.status,
            project.summary,
            project.objective,
            project.scope,
            project.milestones,
            project.next_milestone_id,
        )
    except (ValueError, AttributeError):
        raise ValueError("Invalid project metadata") from None


def project_summary(project: Project) -> ProjectSummary:
    snapshot = _snapshot(project)
    return _summary(snapshot, tuple(_view(m) for m in snapshot.milestones))


def project_detail(project: Project) -> ProjectDetail:
    snapshot = _snapshot(project)
    milestones = tuple(_view(m) for m in snapshot.milestones)
    return ProjectDetail(
        _summary(snapshot, milestones), snapshot.objective, snapshot.scope, milestones
    )


def project_catalog(projects: tuple[Project, ...]) -> tuple[ProjectSummary, ...]:
    """Project caller-ordered metadata without an external catalog or selection."""
    if type(projects) is not tuple:
        raise ValueError("Invalid project metadata")
    summaries: list[ProjectSummary] = []
    identities: set[str] = set()
    for project in projects:
        summary = project_summary(project)
        if summary.id in identities:
            raise ValueError("Invalid project metadata")
        identities.add(summary.id)
        summaries.append(summary)
    return tuple(summaries)
