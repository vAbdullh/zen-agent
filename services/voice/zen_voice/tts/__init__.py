"""Text-to-speech providers: Kokoro (default, most natural) and Piper (light)."""
from __future__ import annotations

import logging
from typing import Protocol

import numpy as np

from ..config import Config

log = logging.getLogger(__name__)


class TextToSpeech(Protocol):
    name: str
    sample_rate: int

    def synthesize(self, text: str) -> np.ndarray:
        """Text -> mono float32 samples at `sample_rate`."""


def create(cfg: Config) -> TextToSpeech:
    """The configured provider, falling back to Piper if it cannot load."""
    if cfg.tts.provider == "kokoro":
        try:
            from .kokoro_tts import KokoroTts

            return KokoroTts(cfg.tts.voice, cfg.tts.speed)
        except Exception as e:
            log.error("Kokoro unavailable (%s); falling back to Piper", e)
    from .piper_tts import PiperTts

    return PiperTts(cfg.tts.piper_voice, cfg.tts.speed)
