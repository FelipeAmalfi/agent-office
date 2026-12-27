"""Given valid project metadata, project stable ordered read-only views."""

from dataclasses import FrozenInstanceError
from typing import cast

import pytest

from app.contexts.projects.application.project_projection import (
    project_catalog,
    project_detail,
    project_summary,
)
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


P2 = ProjectId.parse("44444444-4444-4444-8444-444444444444")


def test_catalog_empty_is_an_explicit_empty_tuple() -> None:
    assert project_catalog(()) == ()


def test_catalog_preserves_caller_order_and_distinct_identical_titles() -> None:
    older = Project(PID, "Atlas", "Livre", summary="Primeiro")
    newer = Project(P2, "Atlas", "A revisar", summary="Segundo")
    catalog = project_catalog((newer, older))
    assert catalog == (project_summary(newer), project_summary(older))
    assert tuple(item.id for item in catalog) == (P2.as_text(), PID.as_text())


@pytest.mark.parametrize("adjacent", [True, False])
def test_catalog_rejects_duplicate_identity_even_with_distinct_titles(adjacent: bool) -> None:
    first = Project(PID, "Primeiro", "Livre")
    duplicate = Project(ProjectId.parse(PID.as_text()), "Outro", "Em revisão")
    other = Project(P2, "Segundo", "Livre")
    projects = (first, duplicate, other) if adjacent else (first, other, duplicate)
    with pytest.raises(ValueError, match="^Invalid project metadata$"):
        project_catalog(projects)


@pytest.mark.parametrize("invalid", [None, [], [Project(PID, "Atlas", "Livre")]])
def test_catalog_requires_an_exact_tuple(invalid: object) -> None:
    with pytest.raises(ValueError, match="^Invalid project metadata$"):
        project_catalog(cast(tuple[Project, ...], invalid))


def test_catalog_rejects_an_invalid_element_after_valid_without_partial_output() -> None:
    projects = (Project(PID, "Atlas", "Livre"), cast(Project, object()))
    with pytest.raises(ValueError, match="^Invalid project metadata$"):
        project_catalog(projects)


def test_catalog_preserves_next_and_milestone_scope_without_inference() -> None:
    marker_a = Milestone(MID1, "Marco", "A revisar", "2028-02-29")
    marker_b = Milestone(MID1, "Mesmo ID local", "Livre", None)
    first = Project(PID, "Atlas", "Planejamento", milestones=(marker_a,), next_milestone_id=MID1)
    second = Project(P2, "Atlas", "Livre", milestones=(marker_b,))
    result = project_catalog((first, second))
    assert result == (project_summary(first), project_summary(second))
    assert result[0].next_milestone == project_detail(first).milestones[0]
    assert result[1].next_milestone is None
    assert tuple(item.status for item in result) == ("Planejamento", "Livre")


def test_catalog_repeated_projection_is_immutable_and_does_not_mutate_inputs() -> None:
    first = Project(PID, "Atlas", "Livre")
    second = Project(P2, "Atlas", "Em espera")
    projects = (second, first)
    catalog = project_catalog(projects)
    assert type(catalog) is tuple
    assert catalog == project_catalog(projects)
    assert projects == (second, first)
    assert tuple(item.title for item in projects) == ("Atlas", "Atlas")
    field = "title"
    with pytest.raises(FrozenInstanceError):
        setattr(catalog[0], field, "Alteração")


def test_catalog_validates_project_snapshot_before_returning_any_summary() -> None:
    first = Project(PID, "Atlas", "Livre")
    second = Project(P2, "Atlas", "Livre")
    object.__setattr__(second, "title", "")
    with pytest.raises(ValueError, match="^Invalid project metadata$"):
        project_catalog((first, second))
