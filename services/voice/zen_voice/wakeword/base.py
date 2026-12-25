from __future__ import annotations

from dataclasses import dataclass
from typing import Callable, Protocol

import numpy as np


@dataclass
class Detection:
    engine: str
    score: float
    # Audio of the whole utterance when the user kept talking after the wake
    # phrase ("Hey ZEN, what time is it?"), so the command is not lost.
    command_audio: np.ndarray | None = None


DetectCallback = Callable[[Detection], None]


class WakeWordEngine(Protocol):
    name: str

    def process(self, frame: np.ndarray, speech_prob: float) -> None:
        """Feed one 80 ms 16 kHz int16 frame; calls on_detect on a match."""

    def reset(self) -> None:
        """Forget buffered audio (after a detection or when re-armed)."""

    def close(self) -> None: ...
