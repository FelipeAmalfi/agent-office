"""Liveness of this process only; readiness of dependencies is a later concern."""

from typing import Literal


def liveness() -> Literal["ok"]:
    return "ok"
