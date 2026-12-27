"""Internal project metadata values."""

from dataclasses import dataclass
from datetime import date as CivilDate

from app.shared.kernel.identifiers import _OpaqueId


@dataclass(frozen=True, slots=True)
class ProjectId(_OpaqueId):
    """Opaque project identifier."""


@dataclass(frozen=True, slots=True)
class MilestoneId(_OpaqueId):
    """Opaque milestone identifier."""


_INVALID = "Invalid project metadata"


def _identifier[T: _OpaqueId](value: T, expected: type[T]) -> T:
    if type(value) is not expected:
        raise ValueError(_INVALID)
    try:
        return expected(value.value)
    except (ValueError, AttributeError):
        raise ValueError(_INVALID) from None


def _text(value: str) -> None:
    if type(value) is not str or not value.strip():
        raise ValueError(_INVALID)


def _optional_text(value: str | None) -> None:
    if value is not None:
        _text(value)


def _civil_date(value: str | None) -> None:
    if value is None:
        return
    if type(value) is not str:
        raise ValueError(_INVALID)
    try:
        if CivilDate.fromisoformat(value).isoformat() != value:
            raise ValueError(_INVALID)
    except ValueError:
        raise ValueError(_INVALID) from None


@dataclass(frozen=True, slots=True)
class Milestone:
    id: MilestoneId
    title: str
    status: str
    date: str | None = None

    def __post_init__(self) -> None:
        object.__setattr__(self, "id", _identifier(self.id, MilestoneId))
        _text(self.title)
        _text(self.status)
        _civil_date(self.date)


@dataclass(frozen=True, slots=True)
class Project:
    id: ProjectId
    title: str
    status: str
    summary: str | None = None
    objective: str | None = None
    scope: str | None = None
    milestones: tuple[Milestone, ...] = ()
    next_milestone_id: MilestoneId | None = None

    def __post_init__(self) -> None:
        object.__setattr__(self, "id", _identifier(self.id, ProjectId))
        _text(self.title)
        _text(self.status)
        for text in (self.summary, self.objective, self.scope):
            _optional_text(text)
        if type(self.milestones) is not tuple:
            raise ValueError(_INVALID)
        snapshots = []
        for milestone in self.milestones:
            if type(milestone) is not Milestone:
                raise ValueError(_INVALID)
            snapshots.append(
                Milestone(milestone.id, milestone.title, milestone.status, milestone.date)
            )
        identities = {milestone.id for milestone in snapshots}
        if len(identities) != len(snapshots):
            raise ValueError(_INVALID)
        if self.next_milestone_id is not None:
            next_id = _identifier(self.next_milestone_id, MilestoneId)
            if next_id not in identities:
                raise ValueError(_INVALID)
            object.__setattr__(self, "next_milestone_id", next_id)
        object.__setattr__(self, "milestones", tuple(snapshots))
