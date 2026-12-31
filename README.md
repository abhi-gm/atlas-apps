# atlas-apps

Everything that talks to the Atlas server's API: web UI (chat, HUD, wall display, orb), the Raspberry Pi voice satellite, ESP32 firmware, and printable CAD parts. The brain lives in the separate `atlas-server` repo and runs only on the home server.

- Guide for Claude Code and other coding agents: [CLAUDE.md](CLAUDE.md)
- Roadmap: [docs/plan.md](docs/plan.md)

- Working on several tracks at once: [docs/parallel-tracks.md](docs/parallel-tracks.md)
- What the server promises: [docs/api-contract.md](docs/api-contract.md)

Status: V1 is being built. Track B is the chat page and Track E the Raspberry Pi. Both work against a fake server, so you can start without the real one:

```bash
python3 mock/atlas_mock.py      # http://127.0.0.1:8099, token: mock-token
```
