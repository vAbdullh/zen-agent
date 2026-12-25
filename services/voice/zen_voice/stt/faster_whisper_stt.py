"""Faster-Whisper (CTranslate2, int8 on CPU)."""
from __future__ import annotations

import logging
import os
import time

import numpy as np

from ..models import whisper_dir

log = logging.getLogger(__name__)

# Whisper's classic hallucinations on near-silence.
_HALLUCINATIONS = {"", "you", "thank you.", "thank you", "thanks for watching!", "bye.", "."}


class FasterWhisperStt:
    def __init__(self, model: str, language: str, beam_size: int, prompt: str = ""):
        from faster_whisper import WhisperModel

        threads = max(2, (os.cpu_count() or 4) // 2)
        self._model = WhisperModel(str(whisper_dir(model)), device="cpu", compute_type="int8", cpu_threads=threads)
        self.language = language or None
        self.beam_size = beam_size
        self.prompt = prompt or None
        log.info("faster-whisper ready (%s, %d threads, hint %r)", model, threads, prompt)

    def transcribe(self, audio: np.ndarray) -> str:
        started = time.monotonic()
        segments, _ = self._model.transcribe(
            audio.astype(np.float32) / 32768.0, language=self.language, beam_size=self.beam_size,
            condition_on_previous_text=False, without_timestamps=True, vad_filter=False,
            initial_prompt=self.prompt,
        )
        # Drop segments Whisper itself rates as "no speech". With the name hint,
        # silence/noise comes back as a confident-looking "ZEN." (logprob ~-0.7,
        # no_speech >= 0.7) while real speech scores no_speech <= 0.1.
        kept = [s.text for s in segments if not (s.no_speech_prob > 0.6 and s.avg_logprob < -0.3)]
        text = " ".join(kept).strip()
        if text.lower() in _HALLUCINATIONS:
            text = ""
        log.info("transcribed %.1fs of audio in %.0f ms: %r",
                 len(audio) / 16000, (time.monotonic() - started) * 1000, text)
        return text
