from __future__ import annotations

import logging
import time

import numpy as np

from ..models import kokoro_files

log = logging.getLogger(__name__)


class KokoroTts:
    name = "kokoro"
    sample_rate = 24_000

    def __init__(self, voice: str, speed: float):
        from kokoro_onnx import Kokoro

        model, voices = kokoro_files()
        self._kokoro = Kokoro(str(model), str(voices))
        self.voice, self.speed = voice, speed
        log.info("Kokoro ready (voice %s)", voice)

    def synthesize(self, text: str) -> np.ndarray:
        started = time.monotonic()
        samples, rate = self._kokoro.create(text, voice=self.voice, speed=self.speed, lang="en-us")
        self.sample_rate = rate
        log.info("kokoro %d chars -> %.1fs audio in %.0f ms",
                  len(text), len(samples) / rate, (time.monotonic() - started) * 1000)
        return np.asarray(samples, dtype=np.float32)
