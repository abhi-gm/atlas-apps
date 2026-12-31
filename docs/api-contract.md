# Atlas API contract, version 1.0

This is the one document every track builds against. The server (tracks A and D) promises to behave like this. The clients (tracks B and E) may rely on this and nothing else.

- **Changing it:** only in a pull request of its own, which updates this file, `mock/atlas_mock.py` and `tests/contract/` together, and bumps the version. Adding an optional field or a new event is a minor bump (1.1). Anything that could break a client is a major bump (2.0).
- **Proof:** `tests/contract/` checks these rules against any server. By default it checks the fake server in `mock/`. Set `ATLAS_URL` and `ATLAS_TOKEN` to check the real one.

## Basics

| Topic | Rule |
|---|---|
| Base URL | `http://127.0.0.1:8080` on the server itself. Everywhere else, the `https://` address that `tailscale serve` prints (track C). Clients read it from `ATLAS_URL` and never hard-code it. |
| Auth | `Authorization: Bearer <device token>` on every route except `GET /v1/health`. Each device has its own token. |
| Bodies | JSON, UTF-8, unless a route says otherwise. |
| Request id | Every response has an `X-Request-ID` header. Quote it when reporting a bug. |
| Unknown fields | Clients ignore response fields and event types they don't know. That is what makes 1.1 safe. |
| Times | ISO 8601 in UTC, for example `2026-12-31T18:30:00Z`. |

## Errors

Every error that isn't inside a stream has this body:

```json
{"error": {"code": "unauthorized", "message": "Missing or unknown device token.", "request_id": "3f9c1b2a7d10"}}
```

Clients decide what to do from `code`, never from `message`.

| Status | `code` | Meaning | What the client does |
|---|---|---|---|
| 401 | `unauthorized` | Token missing, wrong or revoked | Ask for a token. Don't retry. |
| 404 | `not_found` | No such route or session | Show it. Don't retry. |
| 413 | `payload_too_large` | Audio over 10 MB | Record something shorter |
| 415 | `unsupported_media_type` | Not an audio type | Bug in the client |
| 422 | `invalid_request` | A field is missing or out of range. `message` names the field, never its value | Bug in the client |
| 429 | `rate_limited` | Over 120 requests a minute for this device | Wait `Retry-After` seconds |
| 503 | `busy` | Too many people waiting for the GPU | Wait `Retry-After` seconds, then retry once |
| 503 | `capability_unavailable` | That feature isn't running, for example voice | Hide the feature |
| 500 | `internal` | Bug in Atlas | Show it with the request id |

## `GET /v1/health` (no token)

For "is it alive" checks. Says nothing else on purpose.

```json
{"status": "ok", "contract": "1.0"}
```

## `GET /v1/status`

The first call every client makes. It proves the token works and says which features to show.

```json
{
  "status": "ok",
  "contract": "1.0",
  "version": "0.1.0",
  "device": "mac",
  "model": "qwen3:8b",
  "capabilities": {"chat": true, "stt": false, "tts": false}
}
```

`chat` is true when Ollama answers. `stt` and `tts` are true when the voice engines are loaded.

## `POST /v1/chat` (the main one)

```json
{"message": "How's the server doing?", "session_id": "couch-1", "mode": "text"}
```

| Field | Rule |
|---|---|
| `message` | Required. 1 to 8000 characters, not only spaces |
| `session_id` | Optional. 1 to 64 letters, digits, `-` or `_`. Leave it out and the server makes one. An id the server hasn't seen starts a new conversation |
| `mode` | `"text"` (default) or `"voice"`. Voice means short spoken sentences, no markdown, lists or emoji |

Problems found before work starts (401, 422, 429, 503 `busy`) come back as normal HTTP errors. Otherwise the answer is `200` with `Content-Type: text/event-stream` and these events, in this order:

```
event: start
data: {"session_id": "couch-1", "message_id": "m_8c1f", "model": "qwen3:8b"}

event: delta
data: {"text": "All systems "}

: ping

event: delta
data: {"text": "are running normally."}

event: done
data: {"message_id": "m_8c1f", "finish_reason": "stop", "usage": {"prompt_tokens": 212, "completion_tokens": 9}, "duration_ms": 840}
```

Rules for the stream:

1. `start` comes first and right away, before the model has said anything.
2. The full answer is every `delta` text joined together, in order, with nothing added or trimmed.
3. The stream ends with exactly one `done` or exactly one `error`. If the connection closes without either, the client treats it as an error.
4. `finish_reason` is `stop` or `length`. Numbers inside `usage` may be `null`.
5. Lines starting with `:` are heartbeats, sent at least every 15 seconds while the model is silent. Ignore them.
6. Ignore event names you don't know. `tool` is reserved for V1.4.
7. The model's private thinking never appears, not in `delta` and not in history.
8. To stop an answer, close the connection. The server stops the model and keeps the partial answer in history.

When something breaks after `start`:

```
event: error
data: {"code": "llm_unavailable", "message": "The language model isn't responding."}
```

Codes here: `llm_unavailable` (Ollama is down, or stopped mid-answer), `timeout`, `internal`.

> Browsers: `EventSource` can't send a POST or an `Authorization` header. Read the stream with `fetch()` and a parser. One network chunk can hold half an event or several, so buffer until a blank line.

## Conversations

Conversations belong to the person, not to one device, so a chat started on the phone continues on the Mac.

`GET /v1/sessions?limit=50`: newest first, `limit` 1 to 200.

```json
{"sessions": [{"id": "couch-1", "title": "How's the server doing?", "updated_at": "2026-12-31T18:30:00Z", "message_count": 2}]}
```

`GET /v1/sessions/{id}/messages`: oldest first. 404 for an unknown id.

```json
{"messages": [
  {"id": "m_8c1e", "role": "user", "text": "How's the server doing?", "created_at": "2026-12-31T18:30:00Z", "status": "complete"},
  {"id": "m_8c1f", "role": "assistant", "text": "All systems are running normally.", "created_at": "2026-12-31T18:30:01Z", "status": "complete"}
]}
```

`status` is `complete`, `cancelled` (the client hung up) or `failed` (the model broke mid-answer).

`DELETE /v1/sessions/{id}`: `204`, and the conversation is really gone. 404 for an unknown id.

## OpenAI-compatible routes

For Continue.dev, LangChain, or any code that uses the OpenAI SDK. Point it at `<ATLAS_URL>/v1` with the device token as the API key.

- `GET /v1/models` lists two models: `atlas` (JARVIS on the main model) and `atlas-fast` (JARVIS on the small one).
- `POST /v1/chat/completions` works with and without `"stream": true`. An unknown model name is 404 `not_found`.
- These calls are stateless. The caller sends the whole history, and nothing is saved.

## Voice

### `POST /v1/voice/stt`: speech in, text out

The body is the raw audio file, not a form. `Content-Type` is `audio/wav`, `audio/webm`, `audio/ogg`, `audio/mp4` or `audio/mpeg`. A suffix such as `;codecs=opus` is fine. Up to 10 MB.

```json
{"text": "How's the server doing?", "language": "en", "duration_ms": 1840}
```

Silence gives `"text": ""` with status 200, not an error. `duration_ms` is the length of the audio.

### `POST /v1/voice/tts`: text in, speech out

```json
{"text": "All systems are running normally.", "voice": null}
```

`text` is 1 to 2000 characters. `voice` is optional, and `null` means the server's default. The answer is `audio/wav`, 16-bit mono PCM. Read the sample rate from the file header, because it depends on the voice engine.

For a fast first word, send one sentence at a time while the chat stream is still running, and play the results in order.

If voice isn't running, both routes answer 503 `capability_unavailable`.

## The fake server

`python3 mock/atlas_mock.py` starts a server that follows this contract with canned answers. It needs nothing installed, listens only on `127.0.0.1:8099`, and accepts one token, `mock-token`. These messages trigger the hard cases on purpose:

| Send this message | What happens |
|---|---|
| anything else | A normal streamed answer that repeats your text |
| `/slow` | Two seconds of silence with heartbeats, then an answer |
| `/long` | A long answer, about 3 seconds, for testing the Stop button |
| `/markdown` | An answer with a list and a code block |
| `/html` | An answer containing a `<script>` and an `<img onerror>`, to prove the UI shows them as text |
| `/unknown-event` | Includes an event type clients have never seen |
| `/error` | Breaks halfway with an `error` event |
| `/drop` | The connection closes halfway without `done` or `error` |
| `/busy` | 503 `busy` with `Retry-After: 1` |
| `/ratelimit` | 429 `rate_limited` with `Retry-After: 2` |

`--no-voice` starts it with voice switched off.
