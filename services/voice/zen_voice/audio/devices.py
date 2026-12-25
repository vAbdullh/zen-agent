"""Audio device discovery (WASAPI on Windows, PortAudio default elsewhere)."""
from __future__ import annotations

import logging
import sys
import threading

import sounddevice as sd

log = logging.getLogger(__name__)

_com = threading.local()


def ensure_com() -> None:
    """WASAPI needs COM on every thread that opens or starts a stream. Without
    it, starting a stream from a worker thread fails with "Unanticipated host
    error" once PortAudio has been used on another thread."""
    if sys.platform != "win32" or getattr(_com, "ready", False):
        return
    import ctypes

    ctypes.windll.ole32.CoInitializeEx(None, 0)  # COINIT_MULTITHREADED; S_FALSE if already done
    _com.ready = True


def refresh() -> None:
    """PortAudio only enumerates devices at init; re-init to see plug/unplug."""
    try:
        sd._terminate()  # noqa: SLF001 - documented workaround
        sd._initialize()  # noqa: SLF001
    except Exception as e:  # pragma: no cover - best effort
        log.warning("could not refresh audio devices: %s", e)


def _wasapi() -> int | None:
    for i, api in enumerate(sd.query_hostapis()):
        if "WASAPI" in api["name"]:
            return i
    return None


def list_devices() -> dict:
    """Input/output device names for the preferred host API, plus defaults."""
    api = _wasapi()
    inputs, outputs = [], []
    for dev in sd.query_devices():
        if api is not None and dev["hostapi"] != api:
            continue
        if dev["max_input_channels"] > 0:
            inputs.append(dev["name"])
        if dev["max_output_channels"] > 0:
            outputs.append(dev["name"])
    default_in = default_out = None
    if api is not None:
        info = sd.query_hostapis(api)
        if info["default_input_device"] >= 0:
            default_in = sd.query_devices(info["default_input_device"])["name"]
        if info["default_output_device"] >= 0:
            default_out = sd.query_devices(info["default_output_device"])["name"]
    return {"inputs": inputs, "outputs": outputs, "defaultInput": default_in, "defaultOutput": default_out}


def resolve(name: str | None, kind: str) -> tuple[int | None, object | None]:
    """(device index, extra_settings) for a device name (None = default).

    Uses WASAPI with auto-conversion so any device works at our sample rates;
    falls back to the default device if the name is not found (unplugged)."""
    api = _wasapi()
    if api is None:
        return None, None
    channels = "max_input_channels" if kind == "input" else "max_output_channels"
    extra = sd.WasapiSettings(auto_convert=True)
    if name:
        for i, dev in enumerate(sd.query_devices()):
            if dev["hostapi"] == api and dev[channels] > 0 and dev["name"] == name:
                return i, extra
        log.warning("%s device %r not found; using the default", kind, name)
    info = sd.query_hostapis(api)
    idx = info["default_input_device" if kind == "input" else "default_output_device"]
    return (idx if idx >= 0 else None), extra
