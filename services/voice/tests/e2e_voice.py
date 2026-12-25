"""End-to-end test of the voice service, driven through its real stdio protocol.

Speech clips (synthesized with Kokoro into test_audio/) are injected into the
pipeline in place of the microphone; replies play on the real output device.

    .venv\\Scripts\\python tests\\e2e_voice.py
"""
from __future__ import annotations

import json
import os
import queue
import subprocess
import sys
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
AUDIO = ROOT / "test_audio"
PY = sys.executable


def make_clips() -> None:
    needed = {
        "wake": ("Hey Zen.", "am_michael"),
        "cmd": ("What time is it?", "am_michael"),
        "oneshot": ("Hey Zen, what's the date today?", "am_michael"),
        "long": ("Tell me a long story.", "am_michael"),
        "jarvis": ("Hey Jarvis.", "am_michael"),
        "other": ("I was reading about meditation yesterday.", "am_michael"),
        "cmd2": ("What's the date today?", "am_michael"),
        "bye": ("Okay, bye.", "am_michael"),
    }
    missing = {k: v for k, v in needed.items() if not (AUDIO / f"{k}.wav").exists()}
    if not missing:
        return
    import soundfile as sf

    sys.path.insert(0, str(ROOT))
    from zen_voice.config import load
    from zen_voice.tts.kokoro_tts import KokoroTts

    tts = KokoroTts("am_michael", 1.0)
    AUDIO.mkdir(exist_ok=True)
    for name, (text, voice) in missing.items():
        tts.voice = voice
        sf.write(AUDIO / f"{name}.wav", tts.synthesize(text), tts.sample_rate)


class Service:
    def __init__(self, config: dict):
        env = dict(os.environ, ZEN_VOICE_CONFIG=json.dumps(config), PYTHONUNBUFFERED="1")
        self.proc = subprocess.Popen(
            [PY, "-m", "zen_voice"], cwd=ROOT, env=env, stdin=subprocess.PIPE,
            stdout=subprocess.PIPE, stderr=open(ROOT / "test_audio" / "service.log", "w"),
            text=True, encoding="utf-8",
        )
        self.events: queue.Queue[dict] = queue.Queue()
        self.log: list[dict] = []
        threading.Thread(target=self._read, daemon=True).start()

    def _read(self) -> None:
        for line in self.proc.stdout:
            try:
                ev = json.loads(line)
            except ValueError:
                print("  !! non-JSON on stdout:", line.strip())
                continue
            ev["_t"] = time.monotonic()
            self.log.append(ev)
            self.events.put(ev)

    def send(self, **cmd) -> None:
        self.proc.stdin.write(json.dumps(cmd) + "\n")
        self.proc.stdin.flush()

    def wait(self, pred, timeout: float, what: str) -> dict:
        end = time.monotonic() + timeout
        while time.monotonic() < end:
            try:
                ev = self.events.get(timeout=max(0.01, end - time.monotonic()))
            except queue.Empty:
                break
            if pred(ev):
                return ev
        raise AssertionError(f"timed out waiting for {what}")

    def state(self, name: str, timeout: float = 20) -> dict:
        return self.wait(lambda e: e["type"] == "state" and e["state"] == name, timeout, f"state={name}")

    def drain(self) -> None:
        while not self.events.empty():
            self.events.get_nowait()

    def inject(self, clip: str) -> None:
        self.send(cmd="inject", path=str(AUDIO / f"{clip}.wav"))


results: list[tuple[str, bool, str]] = []


def check(name: str, fn) -> None:
    started = time.monotonic()
    try:
        detail = fn() or ""
        results.append((name, True, detail))
        print(f"PASS  {name}  ({time.monotonic() - started:.1f}s) {detail}")
    except Exception as e:
        results.append((name, False, str(e)))
        print(f"FAIL  {name}: {e}")


def main() -> int:
    make_clips()
    # Short follow-up window so each conversation ends quickly in tests.
    svc = Service({"audio": {"input_file": ":inject:"}, "listen": {"follow_up_timeout": 2.5}})
    ready = svc.wait(lambda e: e["type"] == "ready", 120, "ready")
    print(f"service ready: wake={ready['wakeEngine']} tts={ready['tts']} stt={ready['stt']}")
    svc.state("idle")

    def full_turn():
        svc.drain()
        svc.inject("wake")
        svc.wait(lambda e: e["type"] == "wake", 10, "wake")
        svc.state("listening", 5)
        svc.inject("cmd")
        tr = svc.wait(lambda e: e["type"] == "transcript", 15, "transcript")
        assert "time" in tr["text"].lower(), tr["text"]
        resp = svc.wait(lambda e: e["type"] == "response", 10, "response")
        t0 = tr["_t"]
        svc.state("idle", 20)
        states = [e["state"] for e in svc.log if e["type"] == "state" and e["_t"] >= svc.log[0]["_t"] and e["_t"] >= t0 - 15]
        for expected in ("listening", "transcribing", "thinking", "speaking", "idle"):
            assert expected in states, f"missing state {expected}: {states}"
        levels = [e["value"] for e in svc.log if e["type"] == "level" and e["source"] == "output" and e["_t"] >= t0]
        assert max(levels, default=0) > 0.2, f"mouth level never rose: {levels[:10]}"
        return f"heard {tr['text']!r} -> {resp['text']!r}; {len(levels)} level events, peak {max(levels):.2f}"

    def one_breath():
        svc.drain()
        svc.inject("oneshot")
        svc.wait(lambda e: e["type"] == "wake", 10, "wake")
        tr = svc.wait(lambda e: e["type"] == "transcript", 15, "transcript")
        assert "date" in tr["text"].lower() and "zen" not in tr["text"].lower(), tr["text"]
        resp = svc.wait(lambda e: e["type"] == "response", 10, "response")
        svc.state("idle", 20)
        return f"command {tr['text']!r} -> {resp['text']!r}"

    def barge_in_voice():
        svc.drain()
        svc.inject("wake")
        svc.state("listening", 10)
        svc.inject("long")
        svc.state("speaking", 20)
        time.sleep(1.5)
        t_say = time.monotonic()
        svc.inject("wake")
        intr = svc.wait(lambda e: e["type"] == "interrupted", 10, "interrupted")
        svc.state("listening", 2)
        assert intr["audioStoppedMs"] < 150, intr
        total_ms = (intr["_t"] - t_say) * 1000
        stop_ms = intr["audioStoppedMs"]
        svc.inject("cmd")
        tr = svc.wait(lambda e: e["type"] == "transcript", 15, "transcript after barge-in")
        svc.state("idle", 20)
        return (f"audio stopped {stop_ms:.0f} ms after detection, {total_ms:.0f} ms after 'Hey ZEN' began "
                f"(0.9 s clip); then heard {tr['text']!r}")

    def barge_in_ui():
        svc.drain()
        svc.send(cmd="ask", text="tell me a long story")
        svc.state("speaking", 20)
        time.sleep(1.0)
        t0 = time.monotonic()
        svc.send(cmd="interrupt")
        intr = svc.wait(lambda e: e["type"] == "interrupted", 2, "interrupted")
        listening = svc.state("listening", 2)
        assert intr["audioStoppedMs"] < 150, intr
        svc.send(cmd="cancel")
        svc.state("idle", 3)
        return (f"audio stopped in {intr['audioStoppedMs']:.0f} ms; listening "
                f"{(listening['_t'] - t0) * 1000:.0f} ms after the command")

    def no_speech_timeout():
        svc.drain()
        svc.send(cmd="listen")
        svc.state("listening", 3)
        t0 = time.monotonic()
        svc.wait(lambda e: e["type"] == "no_speech", 10, "no_speech")
        svc.state("idle", 2)
        return f"back to idle after {time.monotonic() - t0:.1f}s of silence"

    def no_false_wake():
        svc.drain()
        svc.inject("other")
        svc.inject("jarvis")
        time.sleep(6)
        wakes = [e for e in svc.log if e["type"] == "wake" and e["_t"] > time.monotonic() - 6]
        assert not wakes, wakes
        return "unrelated speech and 'Hey Jarvis' ignored"

    def typed_ask():
        svc.drain()
        svc.send(cmd="ask", text="hello there")
        resp = svc.wait(lambda e: e["type"] == "response", 10, "response")
        idle = svc.state("idle", 20)
        follow = [e for e in svc.log if e["type"] == "state" and e.get("reason") == "follow-up" and e["_t"] >= resp["_t"]]
        assert not follow, "typed question opened the mic"
        return f"-> {resp['text']!r} (back to idle, mic not opened)"

    def conversation():
        svc.drain()
        svc.inject("wake")
        svc.state("listening", 10)
        svc.inject("cmd")
        svc.wait(lambda e: e["type"] == "response", 20, "first response")
        svc.wait(lambda e: e["type"] == "state" and e.get("reason") == "follow-up", 20, "follow-up listening")
        t_follow = time.monotonic()
        svc.inject("cmd2")  # no wake word
        tr2 = svc.wait(lambda e: e["type"] == "transcript", 15, "follow-up transcript")
        assert "date" in tr2["text"].lower(), tr2["text"]
        r2 = svc.wait(lambda e: e["type"] == "response", 10, "second response")
        svc.wait(lambda e: e["type"] == "state" and e.get("reason") == "follow-up", 20, "second follow-up")
        svc.inject("bye")
        tr3 = svc.wait(lambda e: e["type"] == "transcript", 15, "bye transcript")
        svc.wait(lambda e: e["type"] == "response", 10, "bye response")
        idle = svc.state("idle", 20)
        assert idle.get("reason") == "done", idle
        wakes = [e for e in svc.log if e["type"] == "wake" and e["_t"] >= t_follow]
        assert not wakes, "wake word was needed again"
        return f"follow-up {tr2['text']!r} -> {r2['text']!r} without the wake word; {tr3['text']!r} ended it"

    def conversation_timeout():
        svc.drain()
        svc.inject("wake")
        svc.state("listening", 10)
        svc.inject("cmd")
        svc.wait(lambda e: e["type"] == "state" and e.get("reason") == "follow-up", 30, "follow-up listening")
        t0 = time.monotonic()
        idle = svc.state("idle", 10)
        assert idle.get("reason") == "conversation over", idle
        return f"quiet follow-up ended the conversation after {time.monotonic() - t0:.1f}s"

    def barge_in_speech():
        svc.drain()
        svc.inject("wake")
        svc.state("listening", 10)
        svc.inject("long")
        svc.state("speaking", 20)
        time.sleep(2.0)  # let the echo gate learn the speaker level
        t_say = time.monotonic()
        svc.inject("cmd")  # just talk over it, no wake word
        intr = svc.wait(lambda e: e["type"] == "interrupted", 10, "interrupted")
        assert intr["by"] == "speech", intr
        tr = svc.wait(lambda e: e["type"] == "transcript", 15, "transcript after barge-in")
        assert "time" in tr["text"].lower(), tr["text"]
        svc.state("idle", 25)
        return (f"stopped {(intr['_t'] - t_say) * 1000:.0f} ms after the user started talking "
                f"(audio off in {intr['audioStoppedMs']:.0f} ms); heard {tr['text']!r}")

    check("wake word -> listen -> transcribe -> reply -> speak", full_turn)
    check("wake word + command in one breath", one_breath)
    check("barge-in by voice while speaking", barge_in_voice)
    check("barge-in from the UI (interrupt command)", barge_in_ui)
    check("no-speech timeout", no_speech_timeout)
    check("no false wake on other speech", no_false_wake)
    check("typed question (ask)", typed_ask)
    check("conversation: follow-up without the wake word, 'bye' ends it", conversation)
    check("conversation ends after a quiet follow-up window", conversation_timeout)
    check("barge-in by talking over ZEN (no wake word)", barge_in_speech)

    def shutdown_on_stdin_close():
        t0 = time.monotonic()
        svc.proc.stdin.close()
        svc.proc.wait(timeout=10)
        return f"exited in {time.monotonic() - t0:.1f}s (code {svc.proc.returncode})"

    check("exits when the app closes the pipe", shutdown_on_stdin_close)

    def openwakeword_engine():
        oww = Service({"audio": {"input_file": ":inject:"}, "wake": {"engine": "openwakeword", "model": "hey_jarvis"}})
        try:
            ready = oww.wait(lambda e: e["type"] == "ready", 120, "ready")
            assert ready["wakeEngine"] == "openwakeword", ready["wakeEngine"]
            oww.state("idle")
            oww.inject("jarvis")
            wake = oww.wait(lambda e: e["type"] == "wake", 10, "wake")
            oww.state("listening", 3)
            return f"openWakeWord detected 'hey jarvis' (score {wake['score']})"
        finally:
            oww.send(cmd="shutdown")
            oww.proc.wait(timeout=10)

    check("openWakeWord engine (pre-trained model)", openwakeword_engine)

    failed = [r for r in results if not r[1]]
    print(f"\n{len(results) - len(failed)}/{len(results)} passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
