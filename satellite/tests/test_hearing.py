"""Scenarios E1 to E3: knowing when you're talking, and hearing "Hey Jarvis"."""

import io
import os
import wave
from pathlib import Path

import pytest

from .conftest import FRAME, frames, quiet, speech


def feed(ear, sound):
    """Feeds frames until the ear decides. Returns its answer and how many frames it took."""
    for count, frame in enumerate(sound, 1):
        if (answer := ear.feed(frame)) != "listening":
            return answer, count
    return "listening", len(sound)


def make_ear(**options):
    from atlas_satellite.audio import Endpointer

    return Endpointer(
        **{"silence_ms": 800, "start_timeout_ms": 4000, "longest_ms": 10000, **options}
    )


def test_e_1_stops_shortly_after_you_stop():
    ear = make_ear()
    answer, count = feed(ear, quiet(400) + speech(1600) + quiet(4000))
    assert answer == "done"
    assert 2700 <= count * 80 <= 3000, "about 800 ms after the last word"
    with wave.open(io.BytesIO(ear.wav())) as sound:
        assert (sound.getframerate(), sound.getnchannels(), sound.getsampwidth()) == (16000, 1, 2)
        assert sound.getnframes() == count * FRAME, "nothing may be cut off the start or end"


def test_e_1_a_short_pause_in_a_sentence_is_fine():
    answer, count = feed(make_ear(), speech(800) + quiet(560) + speech(800) + quiet(4000))
    assert answer == "done"
    assert count * 80 >= 2160 + 800


def test_e_1_saying_nothing_gives_up_politely():
    answer, count = feed(make_ear(), quiet(8000))
    assert (answer, count * 80) == ("nothing", 4000)


def test_e_1_a_click_is_not_speech():
    assert feed(make_ear(), quiet(400) + speech(80) + quiet(8000))[0] == "nothing"


def test_e_1_you_can_talk_right_away_and_for_a_while():
    """If the ear takes the first sound it hears for background noise, it goes deaf to you."""
    answer, count = feed(make_ear(), speech(6000) + quiet(4000))
    assert answer == "done"
    assert 6800 <= count * 80 <= 7000


def test_e_1_endless_noise_is_cut_off():
    answer, count = feed(make_ear(), speech(20000))
    assert answer == "done"
    assert count * 80 <= 10080


def test_e_1_works_with_a_loud_fan_in_the_room():
    fan = 500  # louder than quiet speech in a silent room
    sound = frames(800, fan) + speech(1600) + frames(4000, fan)
    answer, count = feed(make_ear(), sound)
    assert answer == "done"
    assert count * 80 <= 3500, "the fan was mistaken for talking"


# --- the real wake word model -------------------------------------------------------

SOUNDS = Path(__file__).parent / "sounds"
MODELS = Path(os.environ.get("SATELLITE_MODELS", Path(__file__).parents[1] / "models"))
needs_models = pytest.mark.skipif(
    not (MODELS / "hey_jarvis_v0.1.onnx").exists(),
    reason="run first: uv run python -m atlas_satellite.fetch_models",
)


def wake_count(name: str, wake) -> int:
    with wave.open(str(SOUNDS / name)) as sound:
        data = sound.readframes(sound.getnframes())
    size = FRAME * 2
    whole = len(data) - len(data) % size
    return sum(wake.heard(data[i : i + size]) for i in range(0, whole, size))


@needs_models
def test_e_2_hears_hey_jarvis_and_ignores_other_talk():
    from atlas_satellite.wake import WakeWord

    wake = WakeWord(MODELS, threshold=0.5)
    assert wake_count("hey_jarvis.wav", wake) >= 1
    wake.reset()
    assert wake_count("good_morning.wav", wake) == 0


@needs_models
def test_e_2_reset_forgets_what_it_just_heard():
    """Otherwise the last "Hey Jarvis" wakes it again right after the answer."""
    from atlas_satellite.wake import WakeWord

    wake = WakeWord(MODELS, threshold=0.5)
    assert wake_count("hey_jarvis.wav", wake) >= 1
    wake.reset()
    assert not any(wake.heard(frame) for frame in quiet(1600))


@needs_models
def test_e_3_fast_enough_for_the_pi():
    import time

    from atlas_satellite.wake import WakeWord

    wake = WakeWord(MODELS, threshold=0.5)
    sound = quiet(8000)
    began = time.monotonic()
    for frame in sound:
        wake.heard(frame)
    per_frame = 1000 * (time.monotonic() - began) / len(sound)
    assert per_frame < 40, f"{per_frame:.0f} ms for every 80 ms of sound"
