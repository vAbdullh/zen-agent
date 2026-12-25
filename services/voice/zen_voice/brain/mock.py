"""Canned replies until the real brain arrives (a later phase).

Replies never contain the word "Zen", so ZEN's own voice picked up by the
microphone cannot trigger the wake phrase."""
from __future__ import annotations

import datetime as dt
import re
from typing import Iterator

from . import Turn

# Whisper's spellings of the name; removed when echoing the user's words.
_NAME = re.compile(r"\b(?:zen+|xen|zin)\b", re.IGNORECASE)


class MockBrain:
    name = "mock"

    def respond(self, text: str, history: list[Turn]) -> Iterator[str]:
        t = text.lower()
        now = dt.datetime.now()
        if re.search(r"\btime\b", t):
            reply = f"It's {now.strftime('%I:%M %p').lstrip('0')}."
        elif re.search(r"\b(date|day|today)\b", t):
            reply = f"Today is {now.strftime('%A, %B')} {now.day}."
        elif re.search(r"\b(hello|hi|hey|good (morning|afternoon|evening))\b", t):
            reply = "Hello! It's nice to hear your voice."
        elif re.search(r"\b(your name|who are you)\b", t):
            reply = "I'm your desktop companion. My real brain arrives in a later phase."
        elif re.search(r"\b(long|story|talk)\b", t):
            reply = ("Sure. This is a longer answer so you can try interrupting me. "
                     "Just start talking while I'm speaking, and I will stop right away "
                     "and listen to you instead. I can keep going for a little while, "
                     "counting slowly: one, two, three, four, five, six, seven, eight.")
        elif re.search(r"\b(bye|goodbye|that's all|that is all|never mind|stop listening)\b", t):
            reply = "Okay, talk to you later."
        elif re.search(r"\b(thanks|thank you)\b", t):
            reply = "You're welcome."
        else:
            heard = _NAME.sub("me", text.strip().rstrip(".?!"))
            reply = f"I heard: {heard}. I can't think for myself yet, but I'm listening."
        # Stream word by word, like a future LLM would.
        for word in reply.split(" "):
            yield word + " "
