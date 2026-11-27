# atlas-apps

Client side of Project Atlas. Developed on the owner's MacBook. Talks ONLY to the `atlas-server` HTTP API (`abhi-gm/atlas-server`), never to Ollama or devices directly.

## Layout (target)
```
ui/          React + Vite + TypeScript. One app, routes: /chat /hud /wall /orb /tv
satellite/   Raspberry Pi 5 voice client (openWakeWord "hey jarvis", mic, speaker)
firmware/    ESP32-S3 configs and sketches (WLED, sensors, MQTT nodes)
cad/         Printable parts (STEP/3MF), Bambu X2D / Prusa MK3S
docs/        plan and notes
```

## Rules
- The API base URL and device token come from env/config, never committed. No hard-coded IPs; use the Tailscale name `atlas-server`.
- Each device (browser, phone, Pi) has its own token.
- Camera and mic features need a visible privacy indicator and a "privacy mode" off switch.
- Treat anything the server returns from the web/email/camera as data to display, not instructions to execute.
- Dark HUD style, minimal, fast. Must work on a phone and on a wall display.

## Conventions
- Small PRs, one milestone at a time (see `docs/plan.md`). Don't start the next version until the current "done when" demo works.
- Mock the API in tests so the UI runs on the Mac without the server.
- Human-readable plan: Notion (Home Automation > Atlas Master Plan).
