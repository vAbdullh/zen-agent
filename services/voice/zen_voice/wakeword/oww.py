"""openWakeWord engine (ONNX, CPU): ~1-2% of one core, continuous."""
from __future__ import annotations

import logging
import time
from pathlib import Path

import numpy as np

from ..models import OWW_DIR
from .base import DetectCallback, Detection

log = logging.getLogger(__name__)

COOLDOWN = 1.5  # seconds between detections


class OpenWakeWordEngine:
    name = "openwakeword"

    def __init__(self, model: str, threshold: float, on_detect: DetectCallback):
        from openwakeword.model import Model

        path = Path(model)
        if not path.exists():  # pre-trained name, e.g. "hey_jarvis"
            matches = sorted(OWW_DIR.glob(f"{model}*.onnx"))
            if not matches:
                raise FileNotFoundError(f"openWakeWord model {model!r} not found")
            path = matches[0]
        self._model = Model(
            wakeword_models=[str(path)],
            inference_framework="onnx",
            melspec_model_path=str(OWW_DIR / "melspectrogram.onnx"),
            embedding_model_path=str(OWW_DIR / "embedding_model.onnx"),
        )
        self.threshold = threshold
        self.on_detect = on_detect
        self._quiet_until = 0.0
        log.info("openWakeWord ready: %s (threshold %.2f)", path.name, threshold)

    def process(self, frame: np.ndarray, speech_prob: float) -> None:
        scores = self._model.predict(frame)
        now = time.monotonic()
        if now < self._quiet_until:
            return
        name, score = max(scores.items(), key=lambda kv: kv[1])
        if score >= self.threshold:
            self._quiet_until = now + COOLDOWN
            log.info("wake word %s (score %.2f)", name, score)
            self.reset()
            self.on_detect(Detection(engine=self.name, score=float(score)))

    def reset(self) -> None:
        self._model.reset()

    def close(self) -> None:
        pass
