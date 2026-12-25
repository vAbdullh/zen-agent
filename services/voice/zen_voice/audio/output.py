"""Speech playback with immediate stop (barge-in) and a live level meter.

One output stream per spoken reply. Audio chunks are queued as they are
synthesized (sentence by sentence). The level reported to the UI is computed
inside the audio callback from the exact block being played, so the mouth is
synchronized with what the user hears."""
from __future__ import annotations

import collections
import logging
import threading
from typing import Callable

import numpy as np
import sounddevice as sd

from . import devices

log = logging.getLogger(__name__)

BLOCK_SECONDS = 0.02


class Player:
    def __init__(self, device: str | None, on_level: Callable[[float], None]):
        self.device = device
        self.on_level = on_level
        self._lock = threading.Lock()
        self._chunks: collections.deque[np.ndarray] = collections.deque()
        self._current: np.ndarray | None = None
        self._pos = 0
        self._stream: sd.OutputStream | None = None
        self._finished = False
        self._done = threading.Event()
        self._done.set()
        self._level = 0.0
        # Raw RMS of the block just played (echo reference for barge-in).
        self.out_rms = 0.0

    def begin(self, sample_rate: int) -> None:
        """Open the output stream for a new reply."""
        self.stop()
        with self._lock:
            self._chunks.clear()
            self._current, self._pos, self._finished = None, 0, False
            self._level = 0.0
        self._done.clear()
        devices.ensure_com()
        index, extra = devices.resolve(self.device, "output")
        stream = sd.OutputStream(
            samplerate=sample_rate, channels=1, dtype="float32",
            blocksize=int(sample_rate * BLOCK_SECONDS), latency="low",
            device=index, extra_settings=extra, callback=self._callback,
            finished_callback=self._on_finished,
        )
        self._stream = stream
        stream.start()

    def push(self, samples: np.ndarray) -> None:
        with self._lock:
            self._chunks.append(np.asarray(samples, dtype=np.float32))

    def finish(self) -> None:
        """No more audio for this reply; the stream ends after draining."""
        with self._lock:
            self._finished = True

    def wait(self, timeout: float | None = None) -> bool:
        return self._done.wait(timeout)

    @property
    def playing(self) -> bool:
        return not self._done.is_set()

    def stop(self) -> None:
        """Barge-in: drop everything and silence the device right now."""
        stream, self._stream = self._stream, None
        with self._lock:
            self._chunks.clear()
            self._current = None
            self._finished = True
        if stream is not None:
            try:
                stream.abort()  # discards buffered audio (unlike stop())
                stream.close()
            except Exception as e:  # pragma: no cover
                log.warning("closing output stream: %s", e)
        if not self._done.is_set():
            self._done.set()
            self.on_level(0.0)

    def _callback(self, out, frames, _time, _status) -> None:
        written = 0
        with self._lock:
            while written < frames:
                if self._current is None or self._pos >= len(self._current):
                    if not self._chunks:
                        break
                    self._current, self._pos = self._chunks.popleft(), 0
                n = min(frames - written, len(self._current) - self._pos)
                out[written:written + n, 0] = self._current[self._pos:self._pos + n]
                self._pos += n
                written += n
            drained = self._finished and not self._chunks and (
                self._current is None or self._pos >= len(self._current))
        out[written:, 0] = 0.0
        block = out[:written, 0]
        rms = float(np.sqrt(np.mean(block * block))) if written else 0.0
        self.out_rms = rms
        # Speech RMS (~0.02-0.25) -> 0..1, fast attack, slower release.
        target = min(1.0, max(0.0, (rms - 0.01) * 5.0))
        self._level += (target - self._level) * (0.6 if target > self._level else 0.25)
        self.on_level(self._level)
        if drained and written == 0:
            raise sd.CallbackStop

    def _on_finished(self) -> None:
        self.out_rms = 0.0
        self.on_level(0.0)
        self._done.set()
