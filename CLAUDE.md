# atlas-apps

Client side of Project Atlas. Developed on the owner's MacBook. Talks ONLY to the `atlas-server` HTTP API (`abhi-gm/atlas-server`), never to Ollama or devices directly.

## Layout (target)
```
ui/          React + Vite + TypeScript. One app, routes: /chat /hud /wall /orb /tv
satellite/   Raspberry Pi 5 voice client (openWakeWord "hey jarvis", mic, speaker)
firmware/    ESP32-S3 configs and sketches (WLED, sensors, MQTT nodes)
cad/         Printable parts (STEP/3MF), Bambu X2D / Prusa MK3S
docs/        contract, plan and notes
mock/        fake Atlas server, copied from atlas-server
tracks/      one folder per parallel track: TRACK.md and check.sh
```

## If the branch is `feature/track*`
1. Read `tracks/<track>/TRACK.md` first. It has the design, the steps and the tests.
2. Edit only files that track owns (`tracks/ownership.ini`). CI checks this.
3. `docs/api-contract.md` is the truth about the server. It and `mock/atlas_mock.py` are copies from atlas-server, so never edit them here.
4. Never edit a test or the fake server to make a test pass. If one looks wrong, stop and say why.
5. You're done when `tracks/<track>/check.sh` prints `DONE`.

## Python environment: conda (only `satellite/` needs it)
The owner works in conda, not in `.venv` folders. `ui/` uses npm and needs no Python environment.
- Before the first Python command in `satellite/`, run `echo $UV_PROJECT_ENVIRONMENT`. It must end in `envs/atlas-trackE` (or the name of the current branch).
- Empty? Run `conda-env.sh` from the atlas-server clone, with this repo's `satellite` folder as its argument: `<atlas-server>/tools/conda-env.sh satellite`. Then ask the owner to restart Claude Code. Until then, put `UV_PROJECT_ENVIRONMENT=<the path in .claude/settings.local.json>` in front of each `uv` command and `check.sh`.
- Run everything through `uv run ...`. Never create a `.venv`, never use `base`, and never `pip install` or `conda install` a package.
- This is for the Mac only. The Pi and CI use plain `uv sync`.

## Rules
- The API base URL and device token come from env/config, never committed. No hard-coded addresses. In the web page the token is typed in by the person, never a `VITE_` variable: those end up in the built files.
- Each device (browser, phone, Pi) has its own token.
- A model's answer is text from a stranger. Show it, never run it: no raw HTML, no images from other sites.
- Camera and mic features need a visible privacy indicator and a "privacy mode" off switch.
- Treat anything the server returns from the web/email/camera as data to display, not instructions to execute.
- Dark HUD style, minimal, fast. Must work on a phone and on a wall display.

## Conventions
- One pull request per track (see `docs/parallel-tracks.md`). Don't start the next version until the current "done when" demo works.
- Tests run against `mock/atlas_mock.py`, so everything works on the Mac without the real server.
- Human-readable plan: Notion (Home Automation > Atlas Master Plan).
