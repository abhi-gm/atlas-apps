"""Scenarios E11 to E13: settings, the doctor, and the text rules shared with the server."""

from pathlib import Path

import pytest

from .conftest import FRAME, quiet, speech

ROOT = Path(__file__).resolve().parents[1]


@pytest.mark.parametrize(
    "url", ["", "http://abhi-home:8080", "http://192.168.1.20:8080", "abhi-home", "ftp://x"]
)
def test_e_11_the_token_never_travels_unencrypted(url):
    from atlas_satellite.config import Settings

    with pytest.raises(ValueError, match="https"):
        Settings(atlas_url=url, atlas_token="x")


def test_e_11_settings(monkeypatch):
    from atlas_satellite.config import Settings

    with pytest.raises(ValueError, match="atlas-token new"):
        Settings(atlas_url="https://abhi-home.example.ts.net", atlas_token="")
    monkeypatch.setenv("ATLAS_URL", "https://abhi-home.example.ts.net")
    monkeypatch.setenv("ATLAS_TOKEN", "atl_secret")
    monkeypatch.setenv("WAKE_THRESHOLD", "0.7")
    settings = Settings.from_env()
    assert settings.wake_threshold == 0.7
    assert "atl_secret" not in repr(settings)


def results(checks):
    return {check.name: check.ok for check in checks}


def test_e_12_doctor_all_good(settings):
    from atlas_satellite.doctor import check_atlas

    good = {"Atlas": True, "chat": True, "stt": True, "tts": True}
    assert results(check_atlas(settings)) == good


def test_e_12_doctor_explains_each_problem(mock, settings):
    from dataclasses import replace

    from atlas_satellite.doctor import check_atlas

    [wrong_token] = check_atlas(replace(settings, atlas_token="wrong"))
    assert not wrong_token.ok and "atlas-token new" in wrong_token.hint
    [offline] = check_atlas(replace(settings, atlas_url="http://127.0.0.1:9"))
    assert not offline.ok and "tailscale" in offline.hint.lower()
    mock.voice = False
    checks = check_atlas(settings)
    assert results(checks) == {"Atlas": True, "chat": True, "stt": False, "tts": False}
    assert all(check.hint for check in checks if not check.ok)


def test_e_12_doctor_checks_the_microphone():
    from atlas_satellite.doctor import check_mic

    assert check_mic(quiet(400) + speech(400)).ok
    for bad in ([], [b"\0\0" * FRAME] * 5, quiet(400)):
        result = check_mic(bad)
        assert not result.ok and result.hint


def test_e_13_sentences():
    """The same rules as atlas-server's Track D. Copy atlas/voice/text.py if it's done already."""
    from atlas_satellite.text import SentenceCutter

    text = "Good evening. It is 21.5 degrees. Dr. Banner called!\nAnything else"
    expected = ["Good evening.", "It is 21.5 degrees.", "Dr. Banner called!", "Anything else"]
    for size in (1, 4, 999):
        cutter, out = SentenceCutter(), []
        for start in range(0, len(text), size):
            out += cutter.feed(text[start : start + size])
        assert out + cutter.flush() == expected


def test_e_13_the_service_file():
    text = (ROOT / "atlas-satellite.service").read_text()
    for line in ("Restart=always", "NoNewPrivileges=yes", "WantedBy=default.target"):
        assert line in text
    assert "EnvironmentFile=" in text
    assert "ATLAS_TOKEN" not in text, "the token belongs in the .env file"


@pytest.mark.live
def test_e_14_the_real_microphone_and_speaker():
    """On the Pi:  uv run pytest -m live -s     (say something when it asks)"""
    from atlas_satellite.audio import Microphone, play, tone
    from atlas_satellite.doctor import check_mic

    play(tone("listening"))
    print("\nSay something for three seconds...")
    microphone = Microphone()
    recorded = [microphone.read() for _ in range(38)]
    result = check_mic(recorded)
    assert result.ok, result.hint
