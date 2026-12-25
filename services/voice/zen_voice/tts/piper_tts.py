from __future__ import annotations

import logging

import numpy as np

from ..models import piper_file

log = logging.getLogger(__name__)


class PiperTts:
    name = "piper"

    def __init__(self, voice: str, speed: float):
        try:
            from piper_tts import PiperVoice, SynthesisConfig
        except ImportError:  # older package layout
            from piper import PiperVoice, SynthesisConfig

        self._voice = PiperVoice.load(str(piper_file(voice)))
        self._config = SynthesisConfig(length_scale=1.0 / max(0.5, speed))
        self.sample_rate = self._voice.config.sample_rate
        log.info("Piper ready (voice %s)", voice)

    def synthesize(self, text: str) -> np.ndarray:
        chunks = [c.audio_float_array for c in self._voice.synthesize(text, syn_config=self._config)]
        return np.concatenate(chunks).astype(np.float32) if chunks else np.zeros(0, np.float32)
