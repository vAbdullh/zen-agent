""""Hey ZEN" spotting without a custom-trained model.

The VAD cuts the audio into short utterances. Each utterance of 0.3-6 s is
transcribed by a tiny Whisper model (in a worker thread, so audio processing
never stalls) and matched against the wake phrase near its start. Costs CPU
only while someone is speaking. If the user kept talking after the phrase
("Hey ZEN, what time is it?") the whole utterance is handed over as the
command, so it is not lost.

Swap in openWakeWord with a trained hey_zen.onnx for lower latency."""
from __future__ import annotations

import logging
import queue
import re
import threading
import time
from collections import deque

import numpy as np

from ..models import whisper_dir
from .base import DetectCallback, Detection

log = logging.getLogger(__name__)

FRAME_S = 0.08
PRE_ROLL = 4  # frames kept before speech starts (320 ms)
END_SILENCE = 5  # frames of silence that end an utterance (400 ms)
MIN_S, MAX_S = 0.3, 6.0
START_PROB, KEEP_PROB = 0.5, 0.3
# Whisper repeats its prompt on unclear audio; such guesses come with low
# confidence. Real "Hey ZEN"s measured logprob > -0.5 and no_speech < 0.35.
MIN_LOGPROB, MAX_NO_SPEECH = -0.9, 0.6

# Whisper's spellings of "zen" in a short, prompted utterance.
_ZEN = r"(?:zen+|xen|zenn|zin|zan|sen|zenh|zend)"
_WAKE = re.compile(rf"^(?:\W*\w+\W+){{0,2}}?(?:hey|hi|hay|hei|okay|ok|a)\W*{_ZEN}\b|^\W*(?:hey|hay|ha)?{_ZEN}\b")
_AFTER = re.compile(rf"{_ZEN}\b\W*(.*)$")


def match(text: str) -> tuple[bool, str]:
    """(is wake phrase, remaining words) for a lower-cased transcript."""
    t = text.lower().strip()
    if not _WAKE.search(t):
        return False, ""
    rest = _AFTER.search(t)
    remainder = rest.group(1).strip(" .,!?") if rest else ""
    return True, remainder


class WhisperPhraseEngine:
    name = "whisper"

    def __init__(self, phrase: str, model: str, on_detect: DetectCallback):
        from faster_whisper import WhisperModel

        self.on_detect = on_detect
        self.prompt = phrase.title().replace("Zen", "ZEN") + "."
        self._model = WhisperModel(str(whisper_dir(model)), device="cpu", compute_type="int8", cpu_threads=2)
        self._pre: deque[np.ndarray] = deque(maxlen=PRE_ROLL)
        self._seg: list[np.ndarray] = []
        self._silence = 0
        self._jobs: queue.Queue[np.ndarray | None] = queue.Queue(maxsize=4)
        self._epoch = 0  # bumped on reset(): drop results for stale audio
        threading.Thread(target=self._worker, name="kws", daemon=True).start()
        log.info("whisper phrase spotter ready (%s, phrase %r)", model, phrase)

    def process(self, frame: np.ndarray, speech_prob: float) -> None:
        if not self._seg:
            self._pre.append(frame)
            if speech_prob >= START_PROB:
                self._seg = list(self._pre)
                self._silence = 0
            return
        self._seg.append(frame)
        self._silence = 0 if speech_prob >= KEEP_PROB else self._silence + 1
        duration = len(self._seg) * FRAME_S
        if self._silence >= END_SILENCE or duration >= MAX_S:
            audio = np.concatenate(self._seg)
            self._seg, self._pre = [], deque(maxlen=PRE_ROLL)
            if MIN_S <= duration < MAX_S:
                try:
                    self._jobs.put_nowait(audio)
                except queue.Full:
                    log.debug("phrase spotter busy; dropping utterance")

    def reset(self) -> None:
        self._seg, self._pre = [], deque(maxlen=PRE_ROLL)
        self._epoch += 1

    def close(self) -> None:
        self._jobs.put(None)

    def _worker(self) -> None:
        while (audio := self._jobs.get()) is not None:
            epoch = self._epoch
            started = time.monotonic()
            segments, _ = self._model.transcribe(
                audio.astype(np.float32) / 32768.0, language="en", beam_size=1,
                initial_prompt=self.prompt, condition_on_previous_text=False,
                without_timestamps=True, vad_filter=False,
            )
            segments = list(segments)
            text = " ".join(s.text for s in segments).strip()
            found, remainder = match(text)
            logprob = min((s.avg_logprob for s in segments), default=-9.0)
            no_speech = max((s.no_speech_prob for s in segments), default=1.0)
            log.info("kws heard %r (%.1fs, logprob %.2f, no_speech %.2f) in %.0f ms",
                     text, len(audio) / 16000, logprob, no_speech, (time.monotonic() - started) * 1000)
            confident = logprob >= MIN_LOGPROB and no_speech <= MAX_NO_SPEECH
            if found and not confident:
                log.info("ignoring low-confidence wake phrase %r", text)
            if found and confident and epoch == self._epoch:
                log.info("wake phrase %r (remainder %r)", text, remainder)
                command = audio if len(remainder.split()) >= 2 else None
                self.on_detect(Detection(engine=self.name, score=1.0, command_audio=command))
