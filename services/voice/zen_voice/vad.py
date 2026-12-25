"""Voice activity detection (Silero VAD, the ONNX model bundled with openWakeWord)."""
from __future__ import annotations

import numpy as np

from .models import OWW_DIR


class Vad:
    def __init__(self) -> None:
        from openwakeword.vad import VAD

        self._vad = VAD(model_path=str(OWW_DIR / "silero_vad.onnx"))

    def speech_probability(self, frame: np.ndarray) -> float:
        """Probability (0..1) that an 80 ms int16 frame contains speech."""
        return float(self._vad.predict(frame, frame_size=640))


def rms_level(frame: np.ndarray) -> float:
    """Loudness of an int16 frame mapped to 0..1 for UI animation."""
    x = frame.astype(np.float32) / 32768.0
    rms = float(np.sqrt(np.mean(x * x)))
    return min(1.0, max(0.0, (rms - 0.004) * 12.0))
