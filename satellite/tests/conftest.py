import importlib.util
import math
import struct
import threading
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
RATE, FRAME = 16000, 1280  # 80 ms, the size openWakeWord expects


def frames(ms: float, level: int, hz: int = 220) -> list[bytes]:
    """`ms` of sound in 80 ms frames. Level 0 is digital silence, about 40 is a quiet room."""
    out = []
    for n in range(round(ms / 80)):
        samples = (
            int(level * math.sin(2 * math.pi * hz * (n * FRAME + i) / RATE)) for i in range(FRAME)
        )
        out.append(struct.pack(f"<{FRAME}h", *samples))
    return out


ROOM, WAKE = 40, b"\x07\x00" * FRAME


def quiet(ms: float) -> list[bytes]:
    return frames(ms, ROOM)


def speech(ms: float) -> list[bytes]:
    return frames(ms, 6000)


class FakeMic:
    """Plays back a list of frames. `None` from read() means the microphone is gone."""

    def __init__(self, sound: list[bytes]):
        self.sound, self.flushes, self.on_read = list(sound), 0, lambda left: None

    def read(self) -> bytes | None:
        self.on_read(len(self.sound))
        return self.sound.pop(0) if self.sound else None

    def flush(self) -> None:
        self.flushes += 1


class FakeWake:
    """Wakes on the special WAKE frame, and remembers everything it was allowed to hear."""

    def __init__(self):
        self.heard_frames, self.resets = [], 0

    def heard(self, frame: bytes) -> bool:
        self.heard_frames.append(frame)
        return frame == WAKE

    def reset(self) -> None:
        self.resets += 1


@pytest.fixture
def mock():
    """The fake Atlas server, running for real on a free port."""
    path = REPO / "mock" / "atlas_mock.py"
    spec = importlib.util.spec_from_file_location("atlas_mock", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    server = module.make_server()
    threading.Thread(target=server.serve_forever, args=(0.02,), daemon=True).start()
    server.url = f"http://127.0.0.1:{server.server_address[1]}"
    server.token = module.TOKEN
    yield server
    server.shutdown()


@pytest.fixture
def settings(mock):
    from atlas_satellite.config import Settings

    return Settings(atlas_url=mock.url, atlas_token=mock.token)


@pytest.fixture
def make(mock, settings):
    """make(sound) builds a satellite around that sound. Run it with .run()."""
    from atlas_satellite.client import Atlas
    from atlas_satellite.machine import Satellite

    def build(sound, atlas=None, play=None, clock=None):
        played, lights = [], []
        mic, wake = FakeMic(sound), FakeWake()
        atlas = atlas or Atlas(settings.atlas_url, settings.atlas_token)
        extra = {"clock": clock} if clock else {}
        satellite = Satellite(
            atlas, mic, wake, play or played.append, lights.append, settings, **extra
        )
        satellite.played, satellite.lights = played, lights
        return satellite

    return build
