"""Model files: where they live and how to fetch them (first run only).

Everything goes under services/voice/models/ (git-ignored). Run
`python -m zen_voice.models` to pre-download; the service also calls
`ensure()` at startup and reports progress to the app."""
from __future__ import annotations

import logging
import os
import shutil
import sys
import urllib.request
from pathlib import Path
from typing import Callable

from .config import MODELS, Config

log = logging.getLogger(__name__)

# Public models only: never send a (possibly stale) stored Hugging Face token.
os.environ.setdefault("HF_HUB_DISABLE_IMPLICIT_TOKEN", "1")

OWW_DIR = MODELS / "openwakeword"
WHISPER_DIR = MODELS / "whisper"
KOKORO_DIR = MODELS / "kokoro"
PIPER_DIR = MODELS / "piper"

KOKORO_BASE = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/"
KOKORO_MODEL = "kokoro-v1.0.onnx"
KOKORO_VOICES = "voices-v1.0.bin"
PIPER_BASE = "https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/"

Progress = Callable[[str], None]


def kokoro_files() -> tuple[Path, Path]:
    return KOKORO_DIR / KOKORO_MODEL, KOKORO_DIR / KOKORO_VOICES


def piper_file(voice: str) -> Path:
    return PIPER_DIR / f"{voice}.onnx"


def whisper_dir(name: str) -> Path:
    return WHISPER_DIR / name


def _download(url: str, dest: Path, progress: Progress) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    progress(f"Downloading {dest.name}")
    log.info("downloading %s", url)
    req = urllib.request.Request(url, headers={"User-Agent": "zen-voice"})
    with urllib.request.urlopen(req, timeout=60) as resp, open(tmp, "wb") as out:
        shutil.copyfileobj(resp, out, length=1 << 20)
    tmp.replace(dest)


def _ensure_oww(cfg: Config, progress: Progress) -> None:
    from openwakeword.utils import download_models

    names = []
    model = cfg.wake.model
    if not model.endswith(".onnx"):  # a pre-trained name such as "hey_jarvis"
        names.append(model)
    wanted = ["melspectrogram.onnx", "embedding_model.onnx", "silero_vad.onnx"]
    wanted += [f"{n}_v0.1.onnx" for n in names]
    if all((OWW_DIR / f).exists() for f in wanted) and all(
        any(OWW_DIR.glob(f"{n}*.onnx")) for n in names
    ):
        return
    progress("Downloading wake-word models")
    OWW_DIR.mkdir(parents=True, exist_ok=True)
    download_models(model_names=names, target_directory=str(OWW_DIR))
    for tflite in OWW_DIR.glob("*.tflite"):  # we only use ONNX
        tflite.unlink()


def _ensure_whisper(name: str, progress: Progress) -> None:
    target = whisper_dir(name)
    if (target / "model.bin").exists():
        return
    from faster_whisper.utils import download_model

    progress(f"Downloading speech recognition model ({name})")
    download_model(name, output_dir=str(target))


def ensure(cfg: Config, progress: Progress = lambda _msg: None) -> None:
    _ensure_oww(cfg, progress)
    _ensure_whisper(cfg.stt.model, progress)
    if cfg.wake.engine in ("auto", "whisper"):
        _ensure_whisper(cfg.wake.kws_model, progress)
    if cfg.tts.provider == "kokoro":
        model, voices = kokoro_files()
        for path in (model, voices):
            if not path.exists():
                _download(KOKORO_BASE + path.name, path, progress)
    voice = cfg.tts.piper_voice  # fallback voice, small (~60 MB)
    if not piper_file(voice).exists():
        lang, name, quality = voice.split("-")
        base = f"{PIPER_BASE}{name}/{quality}/{voice}"
        _download(base + ".onnx.json", PIPER_DIR / f"{voice}.onnx.json", progress)
        _download(base + ".onnx", piper_file(voice), progress)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, stream=sys.stderr, format="%(message)s")
    from .config import load

    config = load()
    if len(sys.argv) > 1:  # e.g. extra pre-trained wake models for testing
        for extra in sys.argv[1:]:
            config.wake.model = extra
            _ensure_oww(config, print)
        config = load()
    ensure(config, print)
    print("models ready in", MODELS)
