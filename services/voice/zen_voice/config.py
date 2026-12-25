"""Service configuration: defaults <- config.json (optional) <- app `configure`."""
from __future__ import annotations

import json
import logging
from dataclasses import asdict, dataclass, field
from pathlib import Path

log = logging.getLogger(__name__)

ROOT = Path(__file__).resolve().parent.parent
MODELS = ROOT / "models"


@dataclass
class WakeConfig:
    # "auto": openWakeWord if models/wakeword/hey_zen.onnx exists, else "whisper".
    engine: str = "auto"
    phrase: str = "hey zen"
    threshold: float = 0.5  # openWakeWord score threshold (0..1)
    # openWakeWord model: a path, or a pre-trained name such as "hey_jarvis".
    model: str = str(MODELS / "wakeword" / "hey_zen.onnx")
    kws_model: str = "tiny.en"  # whisper model used by the "whisper" engine


@dataclass
class SttConfig:
    # small.en: clearly more accurate than base.en on unclear speech
    # (~1.5-2 s per command on CPU instead of ~0.7 s, ~400 MB more RAM).
    model: str = "small.en"
    language: str = "en"
    beam_size: int = 3
    # Vocabulary hint: Whisper doesn't know the name "ZEN" and turns it into
    # "then" / "Dean" / "is in" without it. Same hint as the wake spotter.
    prompt: str = "Hey ZEN."


@dataclass
class TtsConfig:
    provider: str = "kokoro"  # "kokoro" | "piper"
    voice: str = "af_heart"  # kokoro voice id
    speed: float = 1.0
    piper_voice: str = "en_US-lessac-medium"


@dataclass
class AudioConfig:
    input_device: str | None = None  # device name; None = system default
    output_device: str | None = None
    # Test hook: feed a WAV file instead of the microphone.
    input_file: str | None = None


@dataclass
class ListenConfig:
    no_speech_timeout: float = 6.0  # back to wake listening if nobody speaks
    end_silence: float = 1.0  # end of utterance after this much silence
    max_utterance: float = 15.0
    speech_threshold: float = 0.5  # VAD probability
    # Conversation: after a spoken answer, keep listening for a follow-up
    # (no wake word needed) until this much silence, or "bye" / "that's all".
    conversation: bool = True
    follow_up_timeout: float = 8.0
    # Talking over ZEN interrupts it (not only the wake phrase). The mic must be
    # this many times louder than ZEN's own echo; raise it if ZEN interrupts itself.
    barge_in_speech: bool = True
    barge_in_margin: float = 2.5


@dataclass
class Config:
    wake: WakeConfig = field(default_factory=WakeConfig)
    stt: SttConfig = field(default_factory=SttConfig)
    tts: TtsConfig = field(default_factory=TtsConfig)
    audio: AudioConfig = field(default_factory=AudioConfig)
    listen: ListenConfig = field(default_factory=ListenConfig)

    def to_dict(self) -> dict:
        return asdict(self)

    def apply(self, patch: dict) -> set[str]:
        """Merge a nested patch; returns the changed section names."""
        changed: set[str] = set()
        for section, values in (patch or {}).items():
            target = getattr(self, section, None)
            if target is None or not isinstance(values, dict):
                log.warning("ignoring unknown config section %r", section)
                continue
            for key, value in values.items():
                if not hasattr(target, key):
                    log.warning("ignoring unknown config key %s.%s", section, key)
                elif getattr(target, key) != value:
                    setattr(target, key, value)
                    changed.add(section)
        return changed


def load() -> Config:
    cfg = Config()
    path = ROOT / "config.json"
    if path.exists():
        try:
            cfg.apply(json.loads(path.read_text(encoding="utf-8-sig")))
            log.info("loaded %s", path)
        except (OSError, ValueError) as e:
            log.warning("ignoring invalid %s: %s", path, e)
    return cfg
