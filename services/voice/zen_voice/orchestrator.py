"""Voice state machine.

    idle ──wake──▶ listening ──end of speech──▶ transcribing ──▶ thinking ──▶ speaking ─┐
      ▲               │ no speech                                                         │
      └───────────────┘◀── follow-up silence / "bye" ── listening (follow-up) ◀──────────┘
    wake phrase / talking over ZEN / `interrupt` while busy ── stop audio now ──▶ listening

Conversation: once woken, ZEN keeps listening for a follow-up after every
spoken answer, so the wake phrase is needed only once per conversation.
Talking over ZEN interrupts it; an echo gate (bargein.py) keeps ZEN's own
voice from the speakers from interrupting itself.

One audio thread feeds every 80 ms frame through VAD and either the wake-word
engine (idle and while busy, for barge-in) or the utterance collector
(listening). Each user turn runs in its own worker thread with a cancel flag;
starting a new turn or interrupting cancels the old one and stops playback
immediately. Only the current turn may change the state."""
from __future__ import annotations

import logging
import queue
import re
import threading
import time
from typing import Iterable, Iterator

import numpy as np

from .audio.input import FRAME, SAMPLE_RATE
from .audio.output import Player
from .bargein import EchoGate
from .brain import Brain, Turn
from .config import Config
from .protocol import Throttle, emit
from .stt import SpeechToText
from .tts import TextToSpeech
from .vad import Vad, rms_level
from .wakeword import Detection, WakeWordEngine
from .wakeword.whisper_kws import match as match_wake

log = logging.getLogger(__name__)

IDLE, LISTENING, TRANSCRIBING, THINKING, SPEAKING, PAUSED = (
    "idle", "listening", "transcribing", "thinking", "speaking", "paused")
BUSY = {TRANSCRIBING, THINKING, SPEAKING}
FRAME_S = FRAME / SAMPLE_RATE
_SENTENCE_END = re.compile(r"(?<=[.!?])\s+")
# Ends a conversation (the brain still answers, then ZEN goes back to idle).
_END_CONVERSATION = re.compile(
    r"\b(bye|goodbye|that's all|that is all|that's it|never mind|nevermind|stop listening)\b", re.I)


def sentences(chunks: Iterable[str]) -> Iterator[str]:
    """Re-assemble streamed text into sentences (speak as soon as one is complete)."""
    buf = ""
    for chunk in chunks:
        buf += chunk
        *done, buf = _SENTENCE_END.split(buf)
        yield from (s.strip() for s in done if s.strip())
    if buf.strip():
        yield buf.strip()


class Orchestrator:
    def __init__(self, cfg: Config, vad: Vad, stt: SpeechToText, tts: TextToSpeech, brain: Brain, player: Player):
        self.cfg, self.vad, self.stt, self.tts, self.brain, self.player = cfg, vad, stt, tts, brain, player
        self.wake: WakeWordEngine | None = None
        self.history: list[Turn] = []
        self.state = "starting"
        self._lock = threading.RLock()
        self._turn = 0
        self._cancel = threading.Event()
        self._frames: queue.Queue[np.ndarray] = queue.Queue(maxsize=64)
        self._stopped = threading.Event()
        self._in_level = Throttle(0.08)
        self.gate = EchoGate(margin=cfg.listen.barge_in_margin)
        self._conversation = False  # keep listening after each spoken answer
        self._follow_up = False  # current listening window is a follow-up
        self._listen_timeout = cfg.listen.no_speech_timeout
        self._empty_follow_ups = 0
        self._reset_listening()

    # -- state -------------------------------------------------------------
    def _set_state(self, new: str, turn: int | None = None, reason: str = "") -> bool:
        with self._lock:
            if turn is not None and turn != self._turn:
                return False  # a newer turn owns the state
            if new != self.state:
                log.info("state %s -> %s%s", self.state, new, f" ({reason})" if reason else "")
                self.state = new
                emit("state", state=new, reason=reason)
            return True

    def _cancel_turn(self) -> None:
        """Invalidate the running turn and silence playback immediately."""
        with self._lock:
            self._turn += 1
            self._cancel.set()
            self._cancel = threading.Event()
            self.player.stop()

    # -- audio thread ------------------------------------------------------
    def feed(self, frame: np.ndarray) -> None:
        """Called from the audio callback: never block it."""
        try:
            self._frames.put_nowait(frame)
        except queue.Full:
            try:
                self._frames.get_nowait()  # drop the oldest; stay real-time
            except queue.Empty:
                pass
            self._frames.put_nowait(frame)

    def run(self) -> None:
        while not self._stopped.is_set():
            try:
                frame = self._frames.get(timeout=0.5)
            except queue.Empty:
                continue
            try:
                self._process(frame)
            except Exception:
                log.exception("audio processing failed")

    def stop(self) -> None:
        self._stopped.set()
        self._cancel_turn()

    def _process(self, frame: np.ndarray) -> None:
        state = self.state
        if state == PAUSED:
            return
        prob = self.vad.speech_probability(frame)
        if state == LISTENING:
            if self._in_level.ready():
                emit("level", source="input", value=round(rms_level(frame), 3))
            self._collect(frame, prob)
        else:
            if (state == SPEAKING and self.cfg.listen.barge_in_speech
                    and self.gate.process(frame, prob, self.player.out_rms)):
                self._barge_in_by_speech()
                return
            if self.wake is not None:
                self.wake.process(frame, prob)  # idle, and while busy for barge-in

    def _barge_in_by_speech(self) -> None:
        """The user talked over ZEN: stop now and keep what they already said."""
        with self._lock:
            if self.state != SPEAKING:
                return
            preroll = self.gate.preroll()
            started = time.monotonic()
            self._cancel_turn()
            emit("interrupted", by="speech", audioStoppedMs=round((time.monotonic() - started) * 1000, 1))
            self.listen(reason="interrupted")
            # The words that triggered the interruption start the utterance.
            self._utt, self._heard, self._silence = preroll, True, 0.0

    # -- wake word ---------------------------------------------------------
    def on_wake(self, det: Detection) -> None:
        with self._lock:
            if self.state in (LISTENING, PAUSED):
                return
            barge_in = self.state in BUSY
            if barge_in:
                started = time.monotonic()
                self._cancel_turn()
                emit("interrupted", by="wake", audioStoppedMs=round((time.monotonic() - started) * 1000, 1))
            emit("wake", engine=det.engine, score=round(det.score, 3), bargeIn=barge_in)
            if det.command_audio is not None:  # "Hey ZEN, what time is it?" in one breath
                self._conversation = self.cfg.listen.conversation
                self._follow_up, self._empty_follow_ups = False, 0
                self._start_turn(audio=det.command_audio, strip_wake=True)
            else:
                self.listen(reason="interrupted" if barge_in else "wake")

    # -- listening ---------------------------------------------------------
    def _reset_listening(self) -> None:
        self._utt: list[np.ndarray] = []
        self._heard = False
        self._silence = 0.0
        self._listen_started = time.monotonic()

    def listen(self, reason: str = "manual") -> None:
        """Start listening (wake word, mic button, interruption): starts a conversation."""
        with self._lock:
            if self.state in BUSY:
                self._cancel_turn()
            self._reset_listening()
            self._conversation = self.cfg.listen.conversation
            self._follow_up, self._empty_follow_ups = False, 0
            self._listen_timeout = self.cfg.listen.no_speech_timeout
            if self.wake is not None:
                self.wake.reset()
            self._set_state(LISTENING, reason=reason)

    def _collect(self, frame: np.ndarray, prob: float) -> None:
        lc = self.cfg.listen
        self._utt.append(frame)
        if prob >= lc.speech_threshold:
            self._heard, self._silence = True, 0.0
        elif self._heard:
            self._silence += FRAME_S
        duration = len(self._utt) * FRAME_S
        if not self._heard:
            if time.monotonic() - self._listen_started > self._listen_timeout:
                if self._follow_up:  # quiet after an answer: the conversation is over
                    self._conversation = self._follow_up = False
                    self._set_state(IDLE, reason="conversation over")
                else:
                    emit("no_speech")
                    self._set_state(IDLE, reason="no speech")
            elif len(self._utt) > 5:  # keep ~0.4 s of lead-in only
                self._utt.pop(0)
        elif self._silence >= lc.end_silence or duration >= lc.max_utterance:
            audio = np.concatenate(self._utt)
            self._reset_listening()
            self._start_turn(audio=audio)

    # -- turns -------------------------------------------------------------
    def ask(self, text: str) -> None:
        self._conversation = False  # typed: don't open the mic afterwards
        self._start_turn(text=text)

    def say(self, text: str) -> None:
        self._conversation = False
        self._start_turn(text=text, speak_only=True)

    def interrupt(self) -> None:
        """Barge-in from the UI: stop talking now and listen."""
        with self._lock:
            if self.state in BUSY:
                started = time.monotonic()
                self._cancel_turn()
                emit("interrupted", by="user", audioStoppedMs=round((time.monotonic() - started) * 1000, 1))
            self.listen(reason="interrupted")

    def cancel(self) -> None:
        with self._lock:
            self._cancel_turn()
            self._reset_listening()
            self._set_state(IDLE, reason="cancelled")

    def set_paused(self, paused: bool) -> None:
        with self._lock:
            self._cancel_turn()
            self._set_state(PAUSED if paused else IDLE, reason="mic off" if paused else "mic on")

    def _start_turn(self, audio: np.ndarray | None = None, text: str | None = None,
                    strip_wake: bool = False, speak_only: bool = False) -> None:
        with self._lock:
            self._cancel_turn()
            turn, cancel = self._turn, self._cancel
        threading.Thread(target=self._run_turn, args=(turn, cancel, audio, text, strip_wake, speak_only),
                         name=f"turn-{turn}", daemon=True).start()

    def _run_turn(self, turn, cancel, audio, text, strip_wake, speak_only) -> None:
        try:
            if audio is not None:
                self._set_state(TRANSCRIBING, turn)
                text = self.stt.transcribe(audio)
                if strip_wake:
                    found, remainder = match_wake(text)
                    text = remainder if found else text
                if cancel.is_set():
                    return
                if not text:
                    if self._conversation and self._empty_follow_ups < 2:
                        self._empty_follow_ups += 1  # noise, a cough: keep listening
                        self._listen_follow_up(turn)
                        return
                    self._conversation = False
                    emit("no_speech")
                    self._set_state(IDLE, turn, "nothing understood")
                    return
                self._empty_follow_ups = 0
                if _END_CONVERSATION.search(text):
                    self._conversation = False
                emit("transcript", text=text, final=True)
            if speak_only:
                reply = text or ""
                emit("response", text=reply, final=True)
                self._speak(iter([reply]), turn, cancel)
            else:
                self._set_state(THINKING, turn)
                reply = self._speak(self._think(text, turn, cancel), turn, cancel)
                if not cancel.is_set():
                    self.history = (self.history + [Turn(text, reply)])[-20:]
            if not cancel.is_set():
                if self._conversation and not speak_only:
                    self._listen_follow_up(turn)
                else:
                    self._set_state(IDLE, turn, "done")
        except Exception as e:
            log.exception("turn %d failed", turn)
            emit("error", code="turn_failed", message=str(e))
            self._set_state(IDLE, turn, "error")

    def _listen_follow_up(self, turn: int) -> None:
        """After an answer: listen again without the wake word, for a while."""
        with self._lock:
            if turn != self._turn:
                return
            self._reset_listening()
            self._follow_up = True
            self._listen_timeout = self.cfg.listen.follow_up_timeout
            if self.wake is not None:
                self.wake.reset()
            self._set_state(LISTENING, turn, "follow-up")

    def _think(self, text: str, turn: int, cancel: threading.Event) -> Iterator[str]:
        """Stream the brain's reply to the UI while passing it on for speech."""
        parts: list[str] = []
        for chunk in self.brain.respond(text, self.history):
            if cancel.is_set():
                return
            parts.append(chunk)
            emit("response_delta", text=chunk)
            yield chunk
        emit("response", text="".join(parts).strip(), final=True)

    def _speak(self, chunks: Iterator[str], turn: int, cancel: threading.Event) -> str:
        spoken: list[str] = []
        started = False
        for sentence in sentences(chunks):
            spoken.append(sentence)
            audio = self.tts.synthesize(sentence)
            with self._lock:  # check-and-start atomically vs. _cancel_turn()
                if cancel.is_set():
                    return " ".join(spoken)
                if not started:
                    self.gate.reset()
                    self.player.begin(self.tts.sample_rate)
                    started = True
                    self._set_state(SPEAKING, turn)
                self.player.push(audio)
        if started:
            self.player.finish()
            while not self.player.wait(0.05):
                if cancel.is_set():
                    break
            log.info("reply played; echo coupling %.3f", self.gate.coupling)
        return " ".join(spoken)
