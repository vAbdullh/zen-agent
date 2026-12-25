"""Wake-word engines. Pick one with `create(cfg, ...)`.

- "openwakeword": an openWakeWord ONNX model (a custom-trained
  models/wakeword/hey_zen.onnx, or a pre-trained name such as "hey_jarvis").
- "whisper": phrase spotting for "Hey ZEN" with no custom model: VAD-gated
  short utterances are transcribed by a tiny local Whisper model and matched.
- "auto" (default): openwakeword when hey_zen.onnx exists, else whisper.
"""
from __future__ import annotations

import logging
from pathlib import Path

from ..config import Config
from .base import Detection, DetectCallback, WakeWordEngine

log = logging.getLogger(__name__)

__all__ = ["Detection", "WakeWordEngine", "create", "resolve_engine"]


def resolve_engine(cfg: Config) -> str:
    engine = cfg.wake.engine
    if engine == "auto":
        engine = "openwakeword" if Path(cfg.wake.model).exists() else "whisper"
    return engine


def create(cfg: Config, on_detect: DetectCallback) -> WakeWordEngine:
    engine = resolve_engine(cfg)
    if engine == "openwakeword":
        from .oww import OpenWakeWordEngine

        return OpenWakeWordEngine(cfg.wake.model, cfg.wake.threshold, on_detect)
    if engine == "whisper":
        from .whisper_kws import WhisperPhraseEngine

        return WhisperPhraseEngine(cfg.wake.phrase, cfg.wake.kws_model, on_detect)
    raise ValueError(f"unknown wake engine {engine!r}")
