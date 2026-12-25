"""Barge-in by speech while ZEN talks, without acoustic echo cancellation.

The microphone also hears ZEN's own voice from the speakers, and the VAD
rightly calls that speech. So a frame only counts as the *user* when it is
speech AND clearly louder than the echo we expect:

    mic_rms > margin * coupling * speaker_rms (max over the last ~0.5 s)

`coupling` (mic level / speaker level for pure echo) is learned continuously
from frames that are not the user: it follows quiet frames quickly and loud
ones slowly, so the user's voice barely moves it. It carries over between
replies. With headphones the echo is ~0, so any speech interrupts at once.

Barge-in fires after enough user frames in a short window (~0.3 s), so a cough
or a clap doesn't stop ZEN. Recent frames are kept as pre-roll: the words that
triggered the interruption become the start of what we transcribe."""
from __future__ import annotations

import collections

import numpy as np


def _rms(frame: np.ndarray) -> float:
    x = frame.astype(np.float32) / 32768.0
    return float(np.sqrt(np.mean(x * x)))


class EchoGate:
    def __init__(self, margin: float = 2.5, speech_prob: float = 0.6, hits: int = 4, window: int = 6,
                 floor: float = 0.006, preroll_frames: int = 10):
        self.margin, self.speech_prob, self.need, self.floor = margin, speech_prob, hits, floor
        self.coupling = 1.0  # conservative until learned (first ~0.5 s of the first reply)
        self._speaker = collections.deque(maxlen=window)
        self._hits = collections.deque(maxlen=window)
        self._preroll = collections.deque(maxlen=preroll_frames)

    def reset(self) -> None:
        """New reply: forget the window and pre-roll, keep the learned coupling."""
        self._speaker.clear()
        self._hits.clear()
        self._preroll.clear()

    def process(self, frame: np.ndarray, prob: float, speaker_rms: float) -> bool:
        """One mic frame while speaking. True = the user is talking over ZEN."""
        self._preroll.append(frame)
        self._speaker.append(speaker_rms)
        mic = _rms(frame)
        echo_ref = max(self._speaker)  # covers output latency and room reverb
        is_user = prob >= self.speech_prob and mic > max(self.floor, self.margin * self.coupling * echo_ref)
        if echo_ref > 0.01 and not is_user:
            ratio = mic / echo_ref
            rate = 0.3 if ratio < self.coupling else 0.05
            self.coupling = min(4.0, max(0.002, self.coupling + (ratio - self.coupling) * rate))
        self._hits.append(is_user)
        return sum(self._hits) >= self.need

    def preroll(self) -> list[np.ndarray]:
        return list(self._preroll)
