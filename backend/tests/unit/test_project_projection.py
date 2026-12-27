"""Given valid project metadata, project stable ordered read-only views."""

from dataclasses import FrozenInstanceError
from typing import cast

import pytest

from app.contexts.projects.application.project_projection import project_detail, project_summary
from app.contexts.projects.domain.project import Milestone, MilestoneId, Project, ProjectId

PID = ProjectId.parse("11111111-1111-4111-8111-111111111111")
MID1 = MilestoneId.parse("22222222-2222-4222-8222-222222222222")
MID2 = MilestoneId.parse("33333333-3333-4333-8333-333333333333")


def test_summary_detail_explicit_absence() -> None:
    project = Project(PID, "Atlas", "A revisar")
    summary = project_summary(project)
    detail = project_detail(project)
    assert summary.id == PID.as_text()
    assert (summary.title, summary.status, summary.summary, summary.next_milestone) == (
        "Atlas",
        "A revisar",
        None,
        None,
    )
    assert (detail.summary, detail.objective, detail.scope, detail.milestones) == (
        summary,
        None,
        None,
        (),
    )


def test_projection_preserves_order_and_uses_exact_next_identity() -> None:
    first = Milestone(MID1, "Mesmo título", "Em revisão")
    second = Milestone(MID2, "Mesmo título", "Aguardando confirmação", "2028-02-29")
    project = Project(
        PID,
        "Atlas",
        "Em espera",
        "Resumo",
        "Objetivo",
        "Escopo",
        milestones=(first, second),
        next_milestone_id=MID2,
    )
    detail = project_detail(project)
    summary = project_summary(project)
    assert detail.summary == summary
    assert (summary.title, summary.status, summary.summary, detail.objective, detail.scope) == (
        "Atlas",
        "Em espera",
        "Resumo",
        "Objetivo",
        "Escopo",
    )
    assert tuple((m.id, m.title, m.status, m.date) for m in detail.milestones) == (
        (MID1.as_text(), "Mesmo título", "Em revisão", None),
        (MID2.as_text(), "Mesmo título", "Aguardando confirmação", "2028-02-29"),
    )
    assert summary.next_milestone == detail.milestones[1]
    assert project_detail(project) == detail
    assert project_summary(project) == summary
    assert project.milestones == (first, second)
    assert project.next_milestone_id == MID2


def test_no_inferred_next_when_milestones_exist() -> None:
    m = Milestone(MID1, "Próximo?", "Pronto", "2028-02-29")
    project = Project(PID, "Atlas", "Livre", milestones=(m,))
    assert project_summary(project).next_milestone is None
    assert project_detail(project).summary.next_milestone is None


def test_projection_is_frozen() -> None:
    project = Project(PID, "Atlas", "Aberto", milestones=(Milestone(MID1, "Marco", "Aberto"),))
    detail = project_detail(project)
    assert isinstance(detail.milestones, tuple)
    field = "title"
    for target in (detail.summary, detail.milestones[0]):
        with pytest.raises(FrozenInstanceError):
            setattr(target, field, "Alteração")


def test_projection_rejects_non_project() -> None:
    for projection in (project_summary, project_detail):
        with pytest.raises(ValueError, match="^Invalid project metadata$"):
            projection(cast(Project, object()))
