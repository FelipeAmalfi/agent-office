"""Budget preferences only; no spend accounting, exchange or billing."""

from dataclasses import dataclass
from enum import StrEnum

# Signed 32-bit upper bound for exact minor-unit round-tripping across clients/storage.
# This is a representation bound, not spending authority or a recommended limit.
MAX_BUDGET_MINOR = 2_147_483_647


class Currency(StrEnum):
    """Supported denominations; both have two decimal places."""

    BRL = "BRL"
    USD = "USD"


@dataclass(frozen=True, slots=True)
class BudgetPreference:
    """Nonnegative exact minor units; zero denotes no allowed spend, not unlimited."""

    currency: Currency
    limit_minor: int

    def __post_init__(self) -> None:
        if self.currency is not Currency.BRL and self.currency is not Currency.USD:
            raise ValueError("Unsupported budget currency")
        if type(self.limit_minor) is not int or not 0 <= self.limit_minor <= MAX_BUDGET_MINOR:
            raise ValueError("Invalid budget limit in minor units")
