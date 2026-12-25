"""Response providers ("brains"). Phase 2 ships only a mock.

The interface is streaming on purpose: a future LLM brain yields text as it is
generated, and the orchestrator starts speaking at the first full sentence."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Iterator, Protocol


@dataclass
class Turn:
    user: str
    assistant: str


class Brain(Protocol):
    name: str

    def respond(self, text: str, history: list[Turn]) -> Iterator[str]:
        """Yield the reply in chunks (any size; sentences are assembled downstream)."""


def create() -> Brain:
    from .mock import MockBrain

    return MockBrain()
