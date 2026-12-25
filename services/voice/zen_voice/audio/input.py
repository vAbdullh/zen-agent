"""Microphone capture: 16 kHz mono int16 frames of 80 ms, delivered to a callback.

A supervisor thread (re)opens the stream, so unplugging/replugging the device
or a driver hiccup recovers by itself. `FileSource` feeds a WAV file instead
(used by tests and for debugging without speaking)."""
from __future__ import annotations

import logging
import threading
import time
from typing import Callable

import numpy as np
import sounddevice as sd

from . import devices
from .permissions import microphone_denied

log = logging.getLogger(__name__)

SAMPLE_RATE = 16_000
FRAME = 1280  # 80 ms: openWakeWord's native frame size

FrameCallback = Callable[[np.ndarray], None]
StatusCallback = Callable[[str, str], None]  # (status, detail)


class MicSource:
    def __init__(self, device: str | None, on_frame: FrameCallback, on_status: StatusCallback):
        self.device = device
        self.on_frame = on_frame
        self.on_status = on_status
        self._stop = threading.Event()
        self._reopen = threading.Event()
        self._last_frame = 0.0
        self._zero_since: float | None = None

    def start(self) -> None:
        threading.Thread(target=self._supervise, name="mic", daemon=True).start()

    def stop(self) -> None:
        self._stop.set()
        self._reopen.set()

    def set_device(self, device: str | None) -> None:
        self.device = device
        self._reopen.set()

    def _callback(self, data, _frames, _time, _status) -> None:
        frame = data[:, 0].copy()
        self._last_frame = time.monotonic()
        # Digital zeros for seconds = muted by privacy settings or a hardware switch.
        if not frame.any():
            if self._zero_since is None:
                self._zero_since = self._last_frame
        else:
            self._zero_since = None
        self.on_frame(frame)

    def _supervise(self) -> None:
        devices.ensure_com()
        status = None

        def report(new: str, detail: str) -> None:
            nonlocal status
            if new != status:
                status = new
                self.on_status(new, detail)

        while not self._stop.is_set():
            if microphone_denied():
                report("denied", "Windows is blocking microphone access for desktop apps.")
                self._stop.wait(3)
                continue
            devices.refresh()
            index, extra = devices.resolve(self.device, "input")
            try:
                stream = sd.InputStream(
                    samplerate=SAMPLE_RATE, channels=1, dtype="int16", blocksize=FRAME,
                    device=index, extra_settings=extra, callback=self._callback,
                )
            except Exception as e:  # PortAudioError, ValueError (no device)
                report("missing", f"No usable microphone ({e}).")
                self._stop.wait(3)
                continue
            name = sd.query_devices(stream.device)["name"]
            self._reopen.clear()
            self._zero_since = None
            with stream:
                self._last_frame = time.monotonic()
                report("ok", name)
                log.info("microphone open: %s", name)
                while not self._stop.is_set() and not self._reopen.is_set():
                    self._reopen.wait(0.5)
                    now = time.monotonic()
                    if not stream.active or now - self._last_frame > 2.0:
                        log.warning("microphone stream stalled; reopening")
                        break
                    if self._zero_since is not None and now - self._zero_since > 3.0:
                        report("silent", "The microphone delivers only silence (muted or blocked).")
                    elif self._zero_since is None and status == "silent":
                        report("ok", name)
            log.info("microphone closed")
            if not self._stop.is_set() and not self._reopen.is_set():
                report("missing", "Microphone disconnected; retrying.")
                self._stop.wait(1)


class FileSource:
    """Feeds WAV audio into the pipeline in real time, with quiet room noise
    in between. `path` may be a file, or ":inject:" to start with noise only
    and receive clips later via `inject()` (used by the end-to-end test)."""

    def __init__(self, path: str, on_frame: FrameCallback, on_status: StatusCallback):
        self.path = path
        self.on_frame = on_frame
        self.on_status = on_status
        self._stop = threading.Event()
        self._lock = threading.Lock()
        self._pending = np.zeros(0, dtype=np.int16)
        if path != ":inject:":
            self.inject(path)

    @staticmethod
    def _load(path: str) -> np.ndarray:
        import soundfile as sf
        from scipy.signal import resample_poly

        audio, sr = sf.read(path, dtype="float32", always_2d=True)
        audio = audio.mean(axis=1)
        if sr != SAMPLE_RATE:
            audio = resample_poly(audio, SAMPLE_RATE, sr).astype(np.float32)
        return (np.clip(audio, -1, 1) * 32767).astype(np.int16)

    def inject(self, path: str) -> float:
        samples = self._load(path)
        with self._lock:
            self._pending = np.concatenate([self._pending, samples])
        log.info("injecting %s (%.1fs)", path, len(samples) / SAMPLE_RATE)
        return len(samples) / SAMPLE_RATE

    def start(self) -> None:
        threading.Thread(target=self._run, name="file-source", daemon=True).start()

    def stop(self) -> None:
        self._stop.set()

    def set_device(self, _device: str | None) -> None:
        pass

    def _run(self) -> None:
        self.on_status("ok", f"file:{self.path}")
        rng = np.random.default_rng(0)
        t = time.monotonic()
        while not self._stop.is_set():
            with self._lock:
                chunk, self._pending = self._pending[:FRAME], self._pending[FRAME:]
            if len(chunk) < FRAME:  # room noise, like a real microphone
                noise = rng.integers(-20, 20, FRAME - len(chunk), dtype=np.int16)
                chunk = np.concatenate([chunk, noise])
            self.on_frame(chunk)
            t += FRAME / SAMPLE_RATE
            self._stop.wait(max(0.0, t - time.monotonic()))
