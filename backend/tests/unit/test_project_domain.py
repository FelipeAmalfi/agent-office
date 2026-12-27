"""Given project metadata, enforce identity and civil-date invariants."""

from dataclasses import FrozenInstanceError
from typing import cast

import pytest

from app.contexts.projects.domain.project import Milestone, MilestoneId, Project, ProjectId

PID = ProjectId.parse("11111111-1111-4111-8111-111111111111")
MID = MilestoneId.parse("22222222-2222-4222-8222-222222222222")
OTHER = MilestoneId.parse("33333333-3333-4333-8333-333333333333")


@pytest.mark.parametrize(
    "invalid",
    [
        "2027-02-29",
        "2100-02-29",
        "2028-02-30",
        "2028-04-31",
        "2028-00-01",
        "2028-13-01",
        "2028-01-00",
        "0000-01-01",
        "2028-2-01",
        "20280229",
        "2028-02-29T00:00:00Z",
        "2028-02-29 ",
        "2028-02-29\n",
        "２０２８-02-29",
    ],
)
def test_invalid_civil_dates_rejected(invalid: str) -> None:
    with pytest.raises(ValueError):
        Milestone(MID, "Marco", "Aberto", invalid)


@pytest.mark.parametrize("valid", ["2028-02-29", "2000-02-29", "2027-12-31", "2028-04-30"])
def test_valid_civil_dates_retained(valid: str) -> None:
    assert Milestone(MID, "Marco", "Aberto", valid).date == valid


def test_duplicate_milestone_ids_and_dangling_next_rejected() -> None:
    a = Milestone(MID, "Primeiro", "Aberto")
    duplicate = Milestone(MID, "Outro", "Outro")
    with pytest.raises(ValueError):
        Project(PID, "Atlas", "Aberto", milestones=(a, duplicate))
    with pytest.raises(ValueError):
        Project(PID, "Atlas", "Aberto", milestones=(a,), next_milestone_id=OTHER)
    with pytest.raises(ValueError):
        Project(PID, "Atlas", "Aberto", next_milestone_id=MID)


@pytest.mark.parametrize("blank", ["", "   ", "\n"])
def test_required_text_rejects_blank(blank: str) -> None:
    with pytest.raises(ValueError):
        Milestone(MID, blank, "Aberto")
    with pytest.raises(ValueError):
        Milestone(MID, "Marco", blank)
    with pytest.raises(ValueError):
        Project(PID, blank, "Aberto")
    with pytest.raises(ValueError):
        Project(PID, "Atlas", blank)


@pytest.mark.parametrize("invalid", [None, "", "bad", MID])
def test_project_requires_distinct_typed_identifier(invalid: object) -> None:
    with pytest.raises(ValueError):
        Project(cast(ProjectId, invalid), "Atlas", "Aberto")


@pytest.mark.parametrize("invalid", [None, "", "bad", PID])
def test_milestone_requires_distinct_typed_identifier(invalid: object) -> None:
    with pytest.raises(ValueError):
        Milestone(cast(MilestoneId, invalid), "Marco", "Aberto")


@pytest.mark.parametrize("invalid", [[], (object(),), None])
def test_project_requires_tuple_of_milestones(invalid: object) -> None:
    with pytest.raises(ValueError):
        Project(PID, "Atlas", "Aberto", milestones=cast(tuple[Milestone, ...], invalid))


def test_optional_text_distinguishes_absence_from_invalid_content() -> None:
    assert Project(PID, "Atlas", "Aberto").summary is None
    with pytest.raises(ValueError):
        Project(PID, "Atlas", "Aberto", summary=" ")
    with pytest.raises(ValueError):
        Project(PID, "Atlas", "Aberto", objective="")
    with pytest.raises(ValueError):
        Project(PID, "Atlas", "Aberto", scope=cast(str, 7))


def test_invalid_metadata_does_not_echo_input() -> None:
    with pytest.raises(ValueError) as first:
        Milestone(MID, "Marco", "Aberto", "invalid input A")
    with pytest.raises(ValueError) as second:
        Project(PID, "Atlas", "Aberto", scope=cast(str, 7))
    assert str(first.value) == str(second.value) == "Invalid project metadata"


def test_entities_are_frozen() -> None:
    milestone = Milestone(MID, "Marco", "Aberto")
    project = Project(PID, "Atlas", "Aberto", milestones=(milestone,))
    assert isinstance(project.milestones, tuple)
    field = "title"
    for target in (milestone, project):
        with pytest.raises(FrozenInstanceError):
            setattr(target, field, "Alteração")
