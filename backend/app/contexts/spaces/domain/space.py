"""Space-scoped preferences; no persistent or remote implementation."""

from dataclasses import dataclass, field
from unicodedata import category

from app.contexts.spaces.domain.budget import BudgetPreference
from app.shared.kernel.identifiers import SpaceId


@dataclass(frozen=True, slots=True)
class Space:
    id: SpaceId = field(repr=False)
    display_name: str = field(repr=False)
    budget: BudgetPreference = field(repr=False)

    def __post_init__(self) -> None:
        if type(self.id) is not SpaceId or type(self.budget) is not BudgetPreference:
            raise ValueError("Invalid Space")
        if (
            type(self.display_name) is not str
            or not self.display_name.strip()
            or len(self.display_name) > 120
            or any(category(char).startswith("C") for char in self.display_name)
        ):
            raise ValueError("Invalid Space display name")
        object.__setattr__(self, "id", SpaceId(self.id.value))
        object.__setattr__(
            self, "budget", BudgetPreference(self.budget.currency, self.budget.limit_minor)
        )
