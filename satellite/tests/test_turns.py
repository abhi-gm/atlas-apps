"""Scenarios E4 to E10: whole conversations, against the fake Atlas server."""

import logging
import time

import pytest

from .conftest import WAKE, quiet, speech

ASK = [WAKE] + quiet(160) + speech(1200) + quiet(2000)


def messages(mock):
    return [m for s in mock.store.sessions.values() for m in s["messages"]]


def test_e_4_hey_jarvis_question_answer(make, mock):
    satellite = make(quiet(400) + ASK + quiet(400))
    satellite.run()
    said = messages(mock)
    assert [m["role"] for m in said] == ["user", "assistant"]
    assert said[0]["text"] == "how is the server doing"
    assert said[1]["status"] == "complete"
    assert len(satellite.played) >= 2, "a beep, then the answer"
    assert satellite.lights == ["idle", "listening", "thinking", "speaking", "idle"]


def test_e_4_without_the_wake_word_nothing_leaves_the_pi(make, mock):
    satellite = make(quiet(400) + speech(3000) + quiet(2000))
    satellite.run()
    assert messages(mock) == []
    assert satellite.played == []
    assert satellite.lights == ["idle"]


def test_e_4_waking_it_and_saying_nothing(make, mock):
    satellite = make([WAKE] + quiet(6000))
    satellite.run()
    assert messages(mock) == []
    assert satellite.lights == ["idle", "listening", "idle"]


def test_e_5_it_never_listens_to_itself(make):
    """What the microphone picked up while JARVIS was talking is thrown away."""
    satellite = make(ASK + quiet(400))
    events = []
    satellite.play = lambda _sound: events.append("play")
    original = satellite.mic.flush
    satellite.mic.flush = lambda: (events.append("flush"), original())
    satellite.run()
    assert events[0] == "play" and events[1] == "flush", "the beep must not be recorded"
    assert events[-1] == "flush", "the answer must not be heard as a new question"
    assert satellite.wake.resets >= 1


def test_e_6_a_second_question_continues_the_conversation(make, mock):
    make(ASK + quiet(400) + ASK + quiet(400)).run()
    [only] = mock.store.sessions.values()
    assert len(only["messages"]) == 4


def test_e_6_after_a_long_break_it_starts_a_new_one(make, mock):
    now = [0.0]

    def slow_clock():
        now[0] += 1000  # a quarter of an hour passes between any two looks at the clock
        return now[0]

    make(ASK + quiet(400) + ASK + quiet(400), clock=slow_clock).run()
    assert len(mock.store.sessions) == 2


def test_e_7_privacy_mode_hears_nothing(make, mock):
    satellite = make(ASK + quiet(400))
    satellite.set_privacy(True)
    satellite.run()
    assert satellite.wake.heard_frames == [], "not even the wake word model gets sound"
    assert messages(mock) == []
    assert satellite.lights[-1] == "private", "you must be able to see it"


def test_e_7_switching_it_on_stops_a_question_halfway(make, mock):
    satellite = make(ASK + quiet(400))
    satellite.mic.on_read = lambda left: left == 20 and satellite.set_privacy(True)
    satellite.run()
    assert messages(mock) == []
    assert satellite.lights[-1] == "private"


def test_e_7_switching_it_off_again_works(make, mock):
    sound = speech(800) + ASK + quiet(400)
    satellite = make(sound)
    satellite.set_privacy(True)
    satellite.mic.on_read = lambda left: left == len(sound) - 5 and satellite.set_privacy(False)
    satellite.run()
    assert len(messages(mock)) == 2


@pytest.mark.parametrize("message", ["/error", "/drop", "/busy", "/ratelimit"])
def test_e_8_problems_end_in_a_sound_and_it_keeps_working(make, mock, settings, message):
    from atlas_satellite.client import Atlas

    atlas = Atlas(settings.atlas_url, settings.atlas_token)
    heard = iter([message, "how is the server doing"])
    atlas.transcribe = lambda _wav: next(heard)
    satellite = make(ASK + quiet(400) + ASK + quiet(400), atlas=atlas)
    satellite.run()
    assert "error" in satellite.lights
    assert satellite.lights[-4:] == ["listening", "thinking", "speaking", "idle"]
    assert messages(mock)[-1]["status"] == "complete"


def test_e_8_atlas_is_off(make, settings):
    from atlas_satellite.client import Atlas

    satellite = make(ASK + quiet(400), atlas=Atlas("http://127.0.0.1:9", "x"))
    began = time.monotonic()
    satellite.run()
    assert time.monotonic() - began < 8
    assert satellite.lights == ["idle", "listening", "thinking", "error", "idle"]
    assert len(satellite.played) == 2, "one beep, one error sound made on the Pi itself"


def test_e_8_the_speaker_is_unplugged(make):
    def no_speaker(_sound):
        raise OSError("no such device")

    satellite = make(ASK + quiet(400) + ASK + quiet(400), play=no_speaker)
    satellite.run()  # must not crash
    assert satellite.lights[-1] == "idle"


def test_e_9_it_starts_talking_before_the_answer_is_finished(mock, settings):
    from atlas_satellite.client import Atlas

    times, began = [], time.monotonic()
    Atlas(settings.atlas_url, settings.atlas_token).say_answer(
        "/long", "early", lambda _sound: times.append(time.monotonic() - began)
    )
    finished = time.monotonic() - began
    assert len(times) >= 5
    assert times[0] < finished / 2


def test_e_10_nothing_private_in_the_logs_or_on_the_card(make, caplog, tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    caplog.set_level(logging.DEBUG)
    satellite = make(ASK + quiet(400))
    satellite.run()
    logs = "\n".join(record.getMessage() for record in caplog.records)
    for private in ("how is the server doing", "running normally", "mock-token"):
        assert private not in logs
    assert list(tmp_path.iterdir()) == []
