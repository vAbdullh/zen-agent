"""ZEN voice service entry point: `python -m zen_voice`.

Started by the desktop app as a child process. Exits when stdin closes (the
app quit or crashed), on `{"cmd": "shutdown"}`, or on Ctrl+C."""
from __future__ import annotations

import json
import logging
import os
import sys
import threading

from . import protocol
from .protocol import Throttle, emit

log = logging.getLogger("zen_voice")


def main() -> int:
    protocol.take_over_stdout()
    logging.basicConfig(
        level=logging.DEBUG if os.environ.get("ZEN_VOICE_DEBUG") else logging.INFO,
        stream=sys.stderr, format="%(levelname)s %(name)s: %(message)s",
    )
    for noisy in ("faster_whisper", "urllib3", "huggingface_hub", "phonemizer"):
        logging.getLogger(noisy).setLevel(logging.WARNING)

    from . import brain, config, models, stt, tts, wakeword
    from .audio import devices
    from .audio.input import FileSource, MicSource
    from .audio.output import Player
    from .orchestrator import Orchestrator
    from .vad import Vad

    cfg = config.load()
    if initial := os.environ.get("ZEN_VOICE_CONFIG"):  # settings from the app
        cfg.apply(json.loads(initial))

    emit("state", state="starting", reason="loading models")
    try:
        models.ensure(cfg, lambda msg: emit("status", phase="downloading", message=msg))
    except Exception as e:
        log.exception("model download failed")
        emit("error", code="models_unavailable", fatal=True,
             message=f"Could not download voice models: {e}")
        return 2

    try:
        emit("status", phase="loading", message="Loading voice models")
        vad = Vad()
        recognizer = stt.create(cfg)
        speech = tts.create(cfg)
        speech.synthesize("Ready.")  # warm-up: the first synthesis is slow
    except Exception as e:
        log.exception("model load failed")
        emit("error", code="models_failed", fatal=True, message=f"Could not load voice models: {e}")
        return 3

    out_level = Throttle(0.04)

    def on_level(value: float) -> None:
        if value == 0.0 or out_level.ready():
            emit("level", source="output", value=round(value, 3))

    player = Player(cfg.audio.output_device, on_level)
    orch = Orchestrator(cfg, vad, recognizer, speech, brain.create(), player)

    def build_wake() -> None:
        try:
            old, orch.wake = orch.wake, wakeword.create(cfg, orch.on_wake)
            if old is not None:
                old.close()
            emit("wake_engine", engine=orch.wake.name, phrase=cfg.wake.phrase)
        except Exception as e:
            log.exception("wake word engine failed")
            emit("error", code="wake_failed", message=f"Wake word unavailable: {e}")

    build_wake()

    def on_mic(status: str, detail: str) -> None:
        log.info("microphone %s: %s", status, detail)
        emit("mic", status=status, detail=detail)
        if status in ("denied", "missing", "silent"):
            emit("error", code=f"mic_{status}", message=detail)

    source_cls = FileSource if cfg.audio.input_file else MicSource
    source = source_cls(cfg.audio.input_file or cfg.audio.input_device, orch.feed, on_mic)

    def handle(msg: dict) -> bool:
        cmd = msg.get("cmd")
        if cmd == "listen":
            orch.listen()
        elif cmd == "interrupt":
            orch.interrupt()
        elif cmd == "cancel":
            orch.cancel()
        elif cmd == "ask":
            orch.ask(str(msg.get("text", "")))
        elif cmd == "say":
            orch.say(str(msg.get("text", "")))
        elif cmd == "pause":
            orch.set_paused(bool(msg.get("paused", True)))
        elif cmd == "list_devices":
            devices.refresh()
            emit("devices", **devices.list_devices())
        elif cmd == "configure":
            changed = cfg.apply(msg.get("config") or {})
            if "audio" in changed:
                source.set_device(cfg.audio.input_device)
                player.device = cfg.audio.output_device
            if "wake" in changed:
                build_wake()
            emit("config", config=cfg.to_dict())
        elif cmd == "inject" and hasattr(source, "inject"):  # tests only
            emit("injected", seconds=round(source.inject(str(msg["path"])), 2))
        elif cmd == "ping":
            emit("pong", state=orch.state)
        elif cmd == "shutdown":
            return False
        else:
            emit("error", code="unknown_command", message=f"Unknown command {cmd!r}")
        return True

    def read_stdin() -> None:
        for line in sys.stdin:
            line = line.strip()
            if not line:
                continue
            try:
                msg = json.loads(line)
            except ValueError:
                log.warning("ignoring malformed command: %r", line[:200])
                continue
            try:
                if not handle(msg):
                    break
            except Exception:
                log.exception("command %r failed", msg.get("cmd"))
        log.info("stdin closed; shutting down")
        orch.stop()

    threading.Thread(target=read_stdin, name="stdin", daemon=True).start()
    source.start()
    emit("ready", wakeEngine=orch.wake.name if orch.wake else None, tts=speech.name,
         stt=cfg.stt.model, devices=devices.list_devices(), config=cfg.to_dict())
    orch._set_state("idle", reason="ready")  # noqa: SLF001
    try:
        orch.run()
    except KeyboardInterrupt:
        pass
    finally:
        source.stop()
        player.stop()
        emit("state", state="stopped", reason="shutdown")
    return 0


if __name__ == "__main__":
    sys.exit(main())
