# Atlas API contract, version 1.1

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
{"status": "ok", "contract": "1.1"}
```

## `GET /v1/status`

The first call every client makes. It proves the token works and says which features to show.

```json
{
  "status": "ok",
  "contract": "1.1",
  "version": "0.1.0",
  "device": "mac",
  "model": "qwen3:8b",
  "capabilities": {"chat": true, "stt": false, "tts": false}
}
```

`chat` is true when Ollama answers. `stt` and `tts` are true when the voice engines are loaded.

Version 1.1 adds more names. A client treats a missing name as `false`, so a 1.0 server keeps working.

| Name | True when |
|---|---|
| `tools` | The chat can use tools, for example search the web |
| `system` | `GET /v1/system` works |
| `board` | `GET /v1/board` works |
| `memory` | Single memories can be read, added, changed and deleted |
| `memory_search` | `GET /v1/memory?q=` works, and answers can carry `recall` |
| `memory_map` | `GET /v1/memory/map` works |
| `feedback`, `reviews`, `jobs` | Those routes work |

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
6. Ignore event names you don't know. 1.1 adds four, see below.
7. The model's private thinking never appears, not in `delta` and not in history.
8. To stop an answer, close the connection. The server stops the model and keeps the partial answer in history.

### Events added in 1.1

All are optional, and can come anywhere between `start` and the last event. An answer without any of them is normal.

```
event: recall
data: {"items": [{"id": "f_91", "text": "Prefers Celsius", "score": 0.83}]}

event: tool
data: {"id": "t1", "name": "web_search", "status": "start", "label": "Searching the web"}

event: tool
data: {"id": "t1", "name": "web_search", "status": "ok", "label": "Searching the web"}

event: show
data: {"id": "c1", "kind": "steps", "title": "How an engine works", "data": {"steps": [{"title": "Intake", "body": "Air comes in."}]}}

event: focus
data: {"id": "c1", "item": 0}
```

- `recall`: the memories used for this answer, best first. At most once, and before the first `delta`.
- `tool`: `status` is `start`, then exactly one `ok` or `error` with the same `id`. `label` is a few words to show. A failed tool doesn't end the answer.
- `show`: put a card on the screen. A second `show` with the same `id` replaces the first, which is how a card fills in over time.
- `focus`: the next words are about item `item` (from 0) of card `id`. It comes just before those `delta` events. A client that speaks highlights the item when it *says* those words, not when they arrive.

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

In 1.1 an assistant message can also have `"cards": [...]`, the last state of every card that answer showed.

## Cards

A card is one thing to look at: `id` (1 to 64 characters), `kind`, `title` (plain text, can be empty) and `data`. The server checks every card before sending it and drops a bad one. At most 32 KB.

| `kind` | `data` |
|---|---|
| `sources` | `query`, `items`: `[{title, url, site, snippet, published_at or null}]` |
| `steps` | `steps`: `[{title, body}]`. `body` can be `""` at first and fill in later |
| `diagram` | `nodes`: `[{id, label}]`, `edges`: `[{from, to, label}]`. Every edge joins known nodes |
| `chart` | `type` (`line`, `area`, `bar`), `x_label`, `unit`, `series`: `[{name, points: [[x, y]]}]` |
| `table` | `columns`: `[text]`, `rows`: `[[text]]`, each row as long as `columns` |
| `timeline` | `items`: `[{when, title, body}]` |
| `stats` | `items`: `[{label, value, unit}]`. `value` is text |
| `code` | `language`, `code`. Shown, never run |
| `quiz` | `question`, `options`: `[text]`, `answer` (index from 0), `why` |
| `weather` | `city`, `temp_c`, `summary`, `icon`, `days`: `[{day, hi_c, lo_c, icon}]`. Icons: `clear`, `cloud`, `rain`, `snow`, `storm`, `fog`, `night` |
| `note` | `markdown`, and optionally `sources` with the same items as above |

For the client:

- **Everything in a card is text from a stranger.** Only `note.markdown` is markdown, under the same rules as an answer: no raw HTML and no images from other sites. Everything else is plain text.
- Open a `url` only when it starts with `https://` or `http://`, only after a click, and in a new tab.
- Ignore a `kind` you don't know, and a card whose `data` doesn't fit this table. Keep the answer.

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

## The machine, the board and jobs (1.1)

### `GET /v1/system`

```json
{
  "at": "2027-01-02T18:30:00Z", "host": "abhi-home", "uptime_s": 86400,
  "cpu": {"percent": 14.2, "cores": 12},
  "ram": {"used_gb": 11.4, "total_gb": 32.0},
  "gpu": {"name": "RTX 2070", "percent": 3, "vram_used_gb": 5.2, "vram_total_gb": 8.0, "temp_c": 46},
  "disk": {"used_gb": 121, "total_gb": 460},
  "net": {"down_kbps": 12.4, "up_kbps": 3.1},
  "llm": {"model": "qwen3:8b", "loaded": true, "tokens_per_s": 48.7}
}
```

`gpu` is `null` on a machine without one, and `tokens_per_s` is `null` before the first answer. Ask at most every 2 seconds.

### `GET /v1/board`

Cards that are there without being asked for: the weather, the morning brief, a finished piece of research.

```json
{"cards": [{"id": "weather", "kind": "weather", "title": "Weather", "data": {}, "updated_at": "2027-01-02T18:30:00Z"}]}
```

`DELETE /v1/board/{id}` takes one away: `204`, or 404.

### `GET /v1/jobs` and `POST /v1/jobs/{name}/run`

```json
{"jobs": [{"name": "morning-brief", "at": "07:00", "last_run_at": null, "last_status": null, "running": false}]}
```

Running one by hand answers `202`. 404 for an unknown name.

### `POST /v1/feedback`

`{"message_id": "m_8c1f", "rating": "up", "note": "..."}`. `rating` is `up` or `down`, `note` is optional. `204`, or 404 for an unknown answer.

### `POST /v1/reviews/{card_id}`

After a quiz card: `{"result": "right"}` or `"wrong"`. Answers `{"due_at": "2027-01-05T18:30:00Z"}`, when Atlas will ask again.

## Memory (1.1)

A memory is a **fact** (`f_...`) or a line of a conversation, a **message** (`m_...`).

```json
{
  "id": "f_91", "kind": "fact", "text": "Prefers Celsius", "trust": "confirmed", "current": true,
  "created_at": "2026-12-31T18:30:00Z", "last_used_at": null, "uses": 3, "group": 4, "near": ["f_12", "m_377"],
  "source": {"session_id": "couch-1", "message_id": "m_8c1e"}, "valid_from": "2026-12-31T18:30:00Z", "valid_to": null
}
```

| Field | Meaning |
|---|---|
| `trust` | `confirmed` (you said or approved it), `inferred` (Atlas worked it out), `quarantined` (came from a source that can't be trusted, and isn't used) |
| `current` | `false` when something newer replaced it |
| `near` | Up to 5 ids of the most similar memories. Some may be outside the list you asked for |
| `group` | Which group it belongs to, or `null` |
| `source` | Where it came from, or `null` |

| Route | Answer |
|---|---|
| `GET /v1/memory?limit=50` | `{"items": [...]}`, newest first. `limit` 1 to 200 |
| `GET /v1/memory?q=words` | The same, best match first, each item with a `score` from 0 to 1. `q` up to 200 characters |
| `POST /v1/memory` with `{"text": "..."}` | `201` and the new fact, `confirmed` |
| `GET /v1/memory/{id}` | One item |
| `PATCH /v1/memory/{id}` with `{"text": "..."}` or `{"confirm": true}` | The changed item, now `confirmed`, same id. Facts only: a message answers 422 |
| `DELETE /v1/memory/{id}` | `204`, and it is really gone |
| `GET /v1/memory/map?limit=5000` | `{"points": [...], "groups": [{"id": 4, "label": "Home"}], "total": 812}`. Points are items without `source`, `valid_from` and `valid_to`. The newest come if there are more than `limit` (1 to 20000) |

There are no coordinates in the map. The client places the points itself: near ones pull together.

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
| `/cards` | One card of every kind |
| `/badcards` | Cards with an unknown kind, missing or wrong data, and hostile text and links |
| `/search ...`, or a message with "search", "look up", "latest" or "news" | A tool runs for a second, then a `sources` card and an answer |
| `/teach ...`, or "teach", "explain", "how does", "how do" | A `steps` card and a diagram, with `focus` moving along, then a quiz |
| `/recall`, or "recall", "about me" | `recall` with memories that exist in the map |
| `/toolfail` | A tool that fails, and an answer anyway |

`--no-voice` starts it with voice switched off. `--plain` switches off everything that is new in 1.1. `--memories 5000` changes how many memories it invents (600).
