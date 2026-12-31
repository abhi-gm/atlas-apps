# Track E: "Hey Jarvis" on the Raspberry Pi 5 (V1.5)

| | |
|---|---|
| Branch | `feature/trackE` in `atlas-apps` |
| Depends on | Track 0 merged in `atlas-apps`. The code is written and tested on the Mac, no Pi needed |
| You own | `satellite/` |
| Done when | `tracks/trackE/check.sh` prints `DONE`, and you say "Hey Jarvis, how's the server doing?" across the room and hear the answer |

## Start

```bash
git switch feature/trackE && git pull
git merge origin/main              # brings in Track 0
cd satellite && uv sync
uv run pytest                      # red at first
```

Paste this into Claude Code:

> Read CLAUDE.md, docs/api-contract.md and tracks/trackE/TRACK.md. Build the Pi satellite in satellite/ in the order given, and run the named tests after each step. Edit only files in satellite/, and don't change satellite/tests, pyproject.toml, the fake server or the contract to get a pass. If a test looks wrong, stop and explain. Finish when tracks/trackE/check.sh prints DONE, then commit and push.

## What already exists

`satellite/pyproject.toml` with its lock file, and all the tests, including two short sound files made with a computer voice ("Hey Jarvis!", and a sentence without it).

The lock file solves a known problem: openWakeWord asks for `tflite-runtime` on Linux, which was never released for Python 3.12 or newer, so installing it fails on a current Pi. We use its ONNX models and leave `tflite-runtime` out. The real model was tested this way on Python 3.12: it scored 0.997 for "Hey Jarvis" and 0.0 for the other sentence. Your own voice and room are what the live test on the Pi is for. Don't undo that part of `pyproject.toml`.

## What you're building

A small program that waits for "Hey Jarvis", records your question, and plays Atlas's answer. The Pi only recognizes the wake word. Speech, thinking and voice all happen on the server.

**Until it hears the wake word, no sound leaves the Pi.**

## Design

### One loop, five states

```
          "Hey Jarvis"          you stop talking        first sound          finished
  idle ----------------> listening ------------> thinking --------> speaking ---------> idle
   ^                        | you say nothing       | nothing heard, or any problem      |
   +------------------------+-----------------------+------------------------------------+
  private: from any state. Frames are read and thrown away, unheard
```

```python
class Satellite:                                   # atlas_satellite/machine.py
    def __init__(self, atlas, mic, wake, play, light, settings, clock=time.monotonic): ...
    def run(self) -> None: ...                     # until mic.read() returns None
    def set_privacy(self, on: bool) -> None: ...
```

Everything it needs is passed in, so the tests use a pretend microphone, speaker and light:

| Part | Shape |
|---|---|
| `mic` | `read() -> bytes \| None`: 80 ms of 16 kHz mono 16-bit sound (2,560 bytes), `None` when it's gone. `flush()`: throw away what's waiting |
| `wake` | `heard(frame) -> bool`, `reset()` |
| `play` | `play(wav: bytes)`, returns when the sound has finished |
| `light` | `light(state: str)`, called only when the state changes |

A plain blocking loop is right here. The microphone keeps filling its own queue in the background, and `flush()` empties it.

### It must not hear itself

The microphone picks up the speaker. Without care, JARVIS answers his own beep, or wakes himself up.

- After the "I'm listening" beep: `mic.flush()`, then record.
- After an answer: `mic.flush()` and `wake.reset()`. The model remembers the last couple of seconds, so without the reset the old "Hey Jarvis" wakes it again.

You can't interrupt an answer yet. That needs echo cancellation, which a USB speakerphone does well. It's a later step.

### Knowing when you've finished talking

```python
class Endpointer:                                  # atlas_satellite/audio.py
    def __init__(self, silence_ms=900, start_timeout_ms=4000, longest_ms=15000): ...
    def feed(self, frame: bytes) -> str: ...       # "listening", "done" or "nothing"
    def wav(self) -> bytes: ...                    # everything recorded so far
```

Measure the loudness (RMS) of each frame and compare it with the background.

- The background level follows the quietest recent sound: drop to it at once, rise slowly (about 2% per frame).
- Start it at `min(first frame, 300)`. If you take the first frame as it is and the person is already talking, their voice becomes the "background" and the Pi goes deaf. The tests found this one.
- Loud means over three times the background, and over 300.
- Two loud frames in all make it speech. One is a click.
- `done` after `silence_ms` of quiet, or at `longest_ms`. `nothing` when no speech came within `start_timeout_ms`.

### The wake word

```python
class WakeWord:                                    # atlas_satellite/wake.py
    def __init__(self, models_dir: Path, threshold: float = 0.5): ...
```

`openwakeword.model.Model(wakeword_models=[".../hey_jarvis_v0.1.onnx"], inference_framework="onnx", melspec_model_path=".../melspectrogram.onnx", embedding_model_path=".../embedding_model.onnx")`. Feed it `int16` arrays of 1,280 samples with `predict()`.

`atlas_satellite/fetch_models.py` downloads three files to `${SATELLITE_MODELS:-models}` and checks them. They come from `https://github.com/dscripka/openWakeWord/releases/download/v0.5.1/`:

| File | SHA-256 |
|---|---|
| `hey_jarvis_v0.1.onnx` | `94a13cfe60075b132f6a472e7e462e8123ee70861bc3fb58434a73712ee0d2cb` |
| `melspectrogram.onnx` | `ba2b0e0f8b7b875369a2c89cb13360ff53bac436f2895cced9f479fa65eb176f` |
| `embedding_model.onnx` | `70d164290c1d095d1d4ee149bc5e00543250a7316b59f31d056cff7bd3075c1f` |

The `models/` folder is already in `.gitignore`. The models' license allows personal use but not selling, so remember that if Atlas ever becomes a product.

### Talking to Atlas

```python
class AtlasProblem(Exception): code: str           # atlas_satellite/client.py
class Atlas:
    def __init__(self, url: str, token: str): ...
    def status(self) -> dict: ...
    def transcribe(self, wav: bytes) -> str: ...
    def speech(self, text: str) -> bytes: ...
    def say_answer(self, message, session_id, play, on_first_sound=lambda: None) -> None: ...
```

`say_answer` is the same idea as Track D's `tools/talk.py`: one thread reads the chat stream and cuts sentences, one fetches speech, one plays, joined by queues. The first sentence plays while the rest is still being written. Use `"mode": "voice"`. `atlas_satellite/text.py` holds `SentenceCutter`. If Track D is done, copy `atlas/voice/text.py`.

Every failure becomes an `AtlasProblem` with a `code`: the server's own code, `offline` when it can't be reached (connect timeout 5 seconds), or `connection_lost` when the stream ends without `done`. Stop the threads before raising.

### When something breaks

The Pi has no screen, so sound is all you get. If Atlas is down it can't speak for you either, so the error sound is made on the Pi: `tone("error")` and `tone("listening")` in `audio.py` build short WAV files with plain Python.

Any problem in a turn: light `error`, play the error sound, back to `idle`. The loop itself never ends because of a problem, not even when the speaker is unplugged.

### Conversations

One conversation id (`"pi-" + random`) for follow-up questions. Start a new one when more than `new_conversation_after_s` (600) has passed since the last turn.

### Privacy

- `set_privacy(True)` works from any state, even in the middle of a question. Frames are still read, so the queue doesn't fill up, but nothing hears them, not even the wake word model. The light shows `private`.
- In `__main__.py`, switch it with the `SIGUSR1` signal for now (`systemctl --user kill -s USR1 atlas-satellite`). A button on the Pi can call the same function later.
- The microphone's own mute button is the one you can trust completely. Buy one that has it.
- Never write sound to disk. Never log what was said or the answer. Log states, codes and times.

### Settings

`atlas_satellite/config.py`, a dataclass `Settings` with `from_env()`:

| Setting | From | Default |
|---|---|---|
| `atlas_url` | `ATLAS_URL` | required, must be `https://`. `http://` only for `127.0.0.1` and `localhost` |
| `atlas_token` | `ATLAS_TOKEN` | required, hidden from `repr` |
| `wake_threshold` | `WAKE_THRESHOLD` | `0.5` |
| `models_dir` | `SATELLITE_MODELS` | `models` |
| `mic_device`, `speaker_device` | `MIC_DEVICE`, `SPEAKER_DEVICE` | the system's default |
| `silence_ms`, `start_timeout_ms`, `longest_ms`, `new_conversation_after_s` | | `900`, `4000`, `15000`, `600` |

### Sound hardware, and the doctor

- `Microphone` and `play` in `audio.py` use `sounddevice`. Import it **inside** them, because importing it fails on machines without PortAudio, and the tests don't need it. `Microphone` uses a callback that puts frames in a queue.
- `atlas_satellite/doctor.py`, run with `uv run atlas-doctor`, tells you what's wrong in plain words. `check_atlas(settings)` returns a list of `Check(name, ok, hint)` for `Atlas`, `chat`, `stt` and `tts`, or a single failed `Atlas` check when it can't get in. `check_mic(frames)` spots silence (muted, or the wrong device) and a level that's too low.

### The service

`satellite/atlas-satellite.service`, for `systemctl --user`. A normal user service, because that's who owns the sound devices. `EnvironmentFile=%h/atlas/atlas-apps/satellite/.env`, `Restart=always`, `NoNewPrivileges=yes`, `WantedBy=default.target`. The token goes in `.env` with mode `600`, never in this file.

## Steps

| Step | Write | Then run, in `satellite/` |
|---|---|---|
| 1 | `__init__.py`, `config.py` | `uv run pytest -k e_11` |
| 2 | `audio.py`: `to_wav`, `tone`, `Endpointer` | `-k e_1_` |
| 3 | `fetch_models.py`, `wake.py` | `uv run python -m atlas_satellite.fetch_models`, then `-k "e_2 or e_3"` |
| 4 | `text.py`, `client.py` | `-k "e_9 or e_13_sentences"` |
| 5 | `machine.py` | `uv run pytest tests/test_turns.py` |
| 6 | `doctor.py`, the service file | `uv run pytest tests/test_setup.py` |
| 7 | `Microphone` and `play` in `audio.py`, `__main__.py` | try it on the Mac, below |
| 8 | Everything | `tracks/trackE/check.sh` |

Try it on the Mac before touching the Pi:

```bash
python3 mock/atlas_mock.py &
cd satellite && ATLAS_URL=http://127.0.0.1:8099 ATLAS_TOKEN=mock-token uv run atlas-satellite
```

Say "Hey Jarvis", then anything. The fake server answers with beeps. If nothing happens, allow the microphone for your terminal under System Settings > Privacy & Security.

## Scenarios and tests

| # | Scenario | File |
|---|---|---|
| E1 | It knows when you've finished: pauses, clicks, a fan, talking right away, endless noise | `test_hearing.py` |
| E2 | The real model hears "Hey Jarvis" and ignores other talk | |
| E3 | It's fast enough to keep up | |
| E4 | A whole conversation. Without the wake word, nothing leaves the Pi | `test_turns.py` |
| E5 | It never listens to itself | |
| E6 | Follow-up questions continue the conversation, a long break starts a new one | |
| E7 | Privacy mode, also when switched on halfway through a question | |
| E8 | Atlas broken, busy or off, speaker unplugged: a sound, and it keeps working | |
| E9 | It starts talking before the answer is finished | |
| E10 | Nothing you say is logged or saved | |
| E11 | The token never travels unencrypted | `test_setup.py` |
| E12 | The doctor explains each problem | |
| E13 | Sentence rules and the service file | |
| E14 | Live: the real microphone and speaker | `-m live`, on the Pi |

## Setting up the Pi

You need the Pi 5, its official 27 W power supply, and a USB speakerphone or a USB microphone plus speaker. The Anker S330 stays on your work desk, so this is the one thing to buy. Look for a hardware mute button and echo cancellation.

1. Raspberry Pi Imager: Raspberry Pi OS (64-bit) Lite. In its settings, set the hostname `atlas-pi`, a user, Wi-Fi, and SSH with **your public key**, not a password.
2. On the Pi:

```bash
sudo apt update && sudo apt full-upgrade -y && sudo apt install -y git libportaudio2 alsa-utils
curl -fsSL https://tailscale.com/install.sh | sh && sudo tailscale up
curl -LsSf https://astral.sh/uv/install.sh | sh
mkdir -p ~/atlas && cd ~/atlas && git clone <atlas-apps, with its own read-only deploy key>
cd atlas-apps/satellite && uv sync --no-dev && uv run python -m atlas_satellite.fetch_models
```

3. Turn off key expiry for `atlas-pi` in the Tailscale console, like the server.
4. On the server: `uv run atlas-token new pi`. The Pi gets its own token, so you can revoke it alone.
5. On the Pi: write `ATLAS_URL` and `ATLAS_TOKEN` to `satellite/.env`, `chmod 600 .env`, then `uv run --env-file .env atlas-doctor`.
6. Start it for good:

```bash
mkdir -p ~/.config/systemd/user && cp atlas-satellite.service ~/.config/systemd/user/
systemctl --user daemon-reload && systemctl --user enable --now atlas-satellite
sudo loginctl enable-linger $USER      # keeps it running when you're not logged in
journalctl --user -u atlas-satellite -f
```

Wakes up on its own? Raise `WAKE_THRESHOLD` to 0.6 or 0.7. Doesn't hear you? Lower it to 0.4, and run the doctor.

## Not in this track

Interrupting an answer, several rooms, a status light on the Pi's pins, the round display (V3), and a wake word of your own.
