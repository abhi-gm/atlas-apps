# Talk button: speak to JARVIS from your phone (V1.3)

| | |
|---|---|
| Branch | `feature/talk-button` |
| Depends on | the chat page (done) and voice on the server (done, `VOICE_ENABLED=true`) |
| You edit | `ui/src/` only |
| Done when | `tracks/talk/check.sh` prints `DONE`, and you've talked to JARVIS from your phone |

## Start

```bash
cd ~/Desktop/Projects/AGI/atlas/atlas-apps
git fetch && git switch feature/talk-button
tracks/talk/check.sh        # red at first
claude
```

Paste this into Claude Code:

> Read tracks/talk/TRACK.md and the tests ui/tests/unit/sentences.test.ts, ui/tests/unit/voice-api.test.ts and ui/tests/e2e/talk.spec.ts. Build the talk button it describes, in the order given. Edit only ui/src/. Don't change any test or config to get a pass, and add no packages. Finish when tracks/talk/check.sh prints DONE, then commit and push.

The server needs nothing new: `/v1/voice/stt` and `/v1/voice/tts` are in `docs/api-contract.md`.

## What it does

1. Tap the mic. The page says it's recording. Tap again to send, or Cancel to throw it away.
2. Your words appear as your message, and JARVIS answers in text and aloud, sentence by sentence while the answer is still arriving.
3. Hush stops the voice. So do tapping the mic, a new chat, switching chats, signing out and privacy mode.
4. A **Privacy** switch in the header turns the microphone off completely, and stays that way.

Typed messages are never read aloud. No wake word and no talking over JARVIS (that's later).

## Step 1. `src/lib/sentences.ts` (test T1)

`export class SentenceCutter` with `constructor(longest = 240)`, `feed(piece): string[]` and `flush(): string[]`. Port `atlas/voice/text.py` from atlas-server, class `SentenceCutter` with `_is_real_end` and `_pause`. Don't port `speakable()`: the server already cleans the text.

## Step 2. `src/lib/api.ts` (test T2)

| Method | Rule |
|---|---|
| `transcribe(audio: Blob, signal?): Promise<string>` | POST the blob itself to `/v1/voice/stt`, `Content-Type: audio.type`. Returns `text` |
| `speak(text, signal?): Promise<ArrayBuffer>` | POST `{"text": ...}` to `/v1/voice/tts` |
| `chat(..., { mode })` | `"text"` by default, `"voice"` for spoken questions |

## Step 3. Recording (tests T3 to T5)

Put it in its own file, for example `src/lib/recorder.ts`.

- `getUserMedia({ audio: true })` only after a tap. Use `MediaRecorder` and don't force a type: iPhone records `audio/mp4`, Chrome `audio/webm`. The server takes both. Send the recorder's `mimeType` as the blob type.
- **Stop every track** when recording ends, is cancelled, or the page moves on. The orange dot on the phone must go away. This includes a permission answer that arrives after you've already cancelled.
- Stop and send by itself after 60 seconds (use `setTimeout`).

## Step 4. Speaking (tests T6 and T7)

For example `src/lib/speaker.ts`, playing with the Web Audio API (`AudioContext.decodeAudioData`).

- **Create or `resume()` the AudioContext inside the tap**, before any `await`. Otherwise Safari stays silent.
- Feed every `delta` to the cutter, `flush()` at the end. Ask for one sentence at a time and play them in order.
- A `hush` call aborts pending requests, stops the sound and forgets the queue. The answer's text keeps streaming.
- Don't use `<audio src>` with remote addresses. The page's security policy stays as it is.

## Step 5. The page (tests T8 to T10)

| `data-testid` | What | Shown |
|---|---|---|
| `mic` | Button named "Talk" (while recording it sends) | `capabilities.stt` is true and privacy mode is off |
| `recording` | A clear red "Recording" indicator | while the microphone is open |
| `mic-cancel` | Cancel | while recording |
| `speaking` | "Speaking" indicator | while there's sound playing or waiting |
| `hush` | Stops the voice | with `speaking` |
| `privacy` | Toggle with `aria-pressed` | always, in the header |

- Keep privacy mode in `localStorage` under `atlas.privacy`, written only when someone switches it. Signing out keeps it.
- If `capabilities.tts` is false, talking still works and nothing is read aloud.
- Messages use `role="alert"`: "I didn't hear anything.", a blocked microphone (say how to allow it), a failed recording upload (the server's message), and "Couldn't speak the answer." The text answer stays.
- While an answer is streaming or a recording is being turned into text, don't start a second one.
- On a phone, the mic button is the one you'll use most: make it easy to hit with a thumb.

## Scenarios and tests

| # | Scenario | File |
|---|---|---|
| T1 | A streamed answer is cut into sentences | `tests/unit/sentences.test.ts` |
| T2 | The voice requests are right | `tests/unit/voice-api.test.ts` |
| T3 | The button appears only when it can work, and the mic isn't touched before a tap | `tests/e2e/talk.spec.ts` |
| T4 | Tap, speak, tap: words and answer appear. Cancel. One-minute limit | |
| T5 | The microphone is released | |
| T6 | Spoken answers, in order. Typed ones stay quiet | |
| T7 | Hush, new chat, tap to interrupt | |
| T8 | Privacy mode | |
| T9 | Silence, blocked mic, server errors | |
| T10 | Security policy holds | |

## After it's green

```bash
cd ui && ./deploy.sh        # from your Mac. No server restart needed
```

Then on your phone, reload the page and check what no test can: the iPhone asks for the microphone, you hear JARVIS through the speaker (and with the silent switch on, note what happens), and the orange dot goes away after you stop.
