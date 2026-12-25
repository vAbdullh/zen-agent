"""stdio JSON-lines protocol between ZEN (Tauri) and the voice service.

stdout carries *only* protocol messages (one JSON object per line). Everything
else — Python logging, library prints, native warnings — is redirected to
stderr, which ZEN forwards into its log file.

Service -> app: {"type": "...", ...}        (see docs in README.md)
App -> service: {"cmd": "...", ...}
"""
from __future__ import annotations

import json
import os
import sys
import threading
import time
from typing import Any, TextIO

_out: TextIO | None = None
_lock = threading.Lock()


def take_over_stdout() -> None:
    """Reserve the real stdout for protocol messages; point fd 1 at stderr so
    stray prints (Python or native) can never corrupt the stream."""
    global _out
    sys.stdout.flush()
    proto_fd = os.dup(1)
    os.dup2(2, 1)
    _out = os.fdopen(proto_fd, "w", encoding="utf-8", buffering=1, newline="\n")
    sys.stdout = sys.stderr


def emit(type_: str, **fields: Any) -> None:
    line = json.dumps({"type": type_, "ts": round(time.time() * 1000), **fields}, ensure_ascii=False)
    out = _out or sys.stdout
    with _lock:
        try:
            out.write(line + "\n")
            out.flush()
        except (BrokenPipeError, OSError, ValueError):
            pass  # parent went away; the stdin reader will shut us down


class Throttle:
    """Emit at most once per `interval` seconds (plus always the final value)."""

    def __init__(self, interval: float):
        self.interval = interval
        self._last = 0.0

    def ready(self) -> bool:
        now = time.monotonic()
        if now - self._last >= self.interval:
            self._last = now
            return True
        return False
