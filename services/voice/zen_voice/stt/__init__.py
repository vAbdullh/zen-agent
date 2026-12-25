"""Speech-to-text providers."""
from __future__ import annotations

from typing import Protocol

import numpy as np

from ..config import Config


class SpeechToText(Protocol):
    def transcribe(self, audio: np.ndarray) -> str:
        """16 kHz mono int16 audio -> text ('' if nothing intelligible)."""


def create(cfg: Config) -> SpeechToText:
    from .faster_whisper_stt import FasterWhisperStt

    return FasterWhisperStt(cfg.stt.model, cfg.stt.language, cfg.stt.beam_size, cfg.stt.prompt)
