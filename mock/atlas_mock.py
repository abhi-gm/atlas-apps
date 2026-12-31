#!/usr/bin/env python3
"""A fake Atlas server that follows docs/api-contract.md with canned answers.

    python3 mock/atlas_mock.py [--port 8099] [--no-voice] [--quiet]

Only the Python standard library, so it runs on any Mac, Pi or CI machine as it is. The same
file lives in atlas-server and atlas-apps. Edit it in atlas-server, then copy it over with
atlas-apps/tools/sync-contract.sh.
"""

import argparse
import io
import json
import math
import re
import struct
import sys
import threading
import time
import uuid
import wave
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

CONTRACT_VERSION = "1.0"
TOKEN = "mock-token"
MAX_AUDIO = 10 * 1024 * 1024
AUDIO_TYPES = {"audio/wav", "audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg"}
TRANSCRIPT = "how is the server doing"
SESSION_ID = re.compile(r"[A-Za-z0-9_-]{1,64}")

MARKDOWN = (
    "Here is the plan:\n\n- **First**, check the GPU\n- Then run `nvidia-smi`\n\n"
    "```bash\nnvidia-smi\n```\n"
)
HTML = (
    "Careful: <script>window.__pwned = true</script> and "
    '<img src="x" onerror="window.__pwned = true"> are just text.'
)


def now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def new_id():
    return "m_" + uuid.uuid4().hex[:8]


class Problem(Exception):
    def __init__(self, status, code, message, retry_after=None):
        super().__init__(message)
        self.status, self.code, self.message, self.retry_after = status, code, message, retry_after


class Store:
    """Conversations, in memory."""

    def __init__(self):
        self.lock = threading.Lock()
        self.sessions = {}

    def add(self, session_id, role, text, status="complete", message_id=None):
        with self.lock:
            session = self.sessions.setdefault(session_id, {"title": text[:60], "messages": []})
            message = {
                "id": message_id or new_id(),
                "role": role,
                "text": text,
                "created_at": now(),
                "status": status,
            }
            session["messages"].append(message)
            session["updated_at"] = message["created_at"]
            session["order"] = time.monotonic()

    def listing(self, limit):
        with self.lock:
            items = sorted(self.sessions.items(), key=lambda kv: kv[1]["order"], reverse=True)
            return [
                {
                    "id": sid,
                    "title": s["title"],
                    "updated_at": s["updated_at"],
                    "message_count": len(s["messages"]),
                }
                for sid, s in items[:limit]
            ]

    def messages(self, session_id):
        with self.lock:
            if session_id not in self.sessions:
                raise Problem(404, "not_found", "No such conversation.")
            return list(self.sessions[session_id]["messages"])

    def delete(self, session_id):
        with self.lock:
            if self.sessions.pop(session_id, None) is None:
                raise Problem(404, "not_found", "No such conversation.")


def script_for(message):
    """The fake model: a list of steps the stream plays back."""

    def words(text, gap=0.02):
        return [("delta", piece, gap) for piece in re.findall(r"\S+\s*|\s+", text)]

    command = message.strip().lower()
    if command == "/slow":
        return [("ping", None, 0.5)] * 4 + words("Sorry for the wait.")
    if command == "/long":
        return words("This answer keeps going so you can test the stop button. " * 6, gap=0.045)
    if command == "/markdown":
        return words(MARKDOWN)
    if command == "/html":
        return words(HTML)
    if command == "/unknown-event":
        return words("Before. ") + [("surprise", {"hello": "future"}, 0.02)] + words("After.")
    if command == "/error":
        return words("I was about to say") + [("error", None, 0.02)]
    if command == "/drop":
        return words("I was about to") + [("drop", None, 0.02)]
    return words(f"You said: {message} All systems are running normally.")


def tone(text):
    """A quiet beep whose length matches the text, so 'speech' has a believable duration."""
    rate = 24000
    count = int(rate * min(0.2 + 0.03 * len(text), 6))
    samples = (int(2500 * math.sin(2 * math.pi * 330 * i / rate)) for i in range(count))
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(rate)
        out.writeframes(b"".join(struct.pack("<h", s) for s in samples))
    return buffer.getvalue()


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "AtlasMock"

    # --- plumbing ----------------------------------------------------------
    def log_message(self, fmt, *args):
        if not self.server.quiet:
            status = args[1] if len(args) > 1 else ""
            sys.stderr.write(f"mock {self.command} {urlsplit(self.path).path} {status}\n")

    def respond(self, status, body=b"", content_type="application/json", headers=None):
        if isinstance(body, (dict, list)):
            body = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("X-Request-ID", self.request_id)
        for name, value in (headers or {}).items():
            self.send_header(name, value)
        if status != 204:
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if status != 204:
            self.wfile.write(body)

    def handle_request(self):
        self.request_id = uuid.uuid4().hex[:12]
        try:
            url = urlsplit(self.path)
            self.query = parse_qs(url.query)
            if not (self.command == "GET" and url.path == "/v1/health"):
                self.check_token()
            for method, pattern, action in ROUTES:
                match = re.fullmatch(pattern, url.path)
                if method == self.command and match:
                    action(self, *match.groups())
                    return
            raise Problem(404, "not_found", "No such route.")
        except Problem as problem:
            self.close_connection = True  # the body may be unread
            headers = {"Connection": "close"}
            if problem.retry_after is not None:
                headers["Retry-After"] = str(problem.retry_after)
            if problem.status == 401:
                headers["WWW-Authenticate"] = "Bearer"
            self.respond(
                problem.status,
                {
                    "error": {
                        "code": problem.code,
                        "message": problem.message,
                        "request_id": self.request_id,
                    }
                },
                headers=headers,
            )
        except (BrokenPipeError, ConnectionResetError):
            self.close_connection = True

    do_GET = do_POST = do_DELETE = do_PUT = do_PATCH = handle_request

    def check_token(self):
        scheme, _, token = self.headers.get("Authorization", "").partition(" ")
        if scheme.lower() != "bearer" or token.strip() != TOKEN:
            raise Problem(401, "unauthorized", "Missing or unknown device token.")

    def read_body(self, limit=1024 * 1024):
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            raise Problem(422, "invalid_request", "Invalid or missing: body") from None
        if length > limit:
            raise Problem(413, "payload_too_large", "The body is too large.")
        return self.rfile.read(length)

    def read_json(self):
        try:
            body = json.loads(self.read_body())
        except ValueError:
            body = None
        if not isinstance(body, dict):
            raise Problem(422, "invalid_request", "Invalid or missing: body")
        return body

    @staticmethod
    def text_field(body, name, limit):
        value = body.get(name)
        if not isinstance(value, str) or not value.strip() or len(value) > limit:
            raise Problem(422, "invalid_request", f"Invalid or missing: {name}")
        return value

    # --- routes ------------------------------------------------------------
    def health(self):
        self.respond(200, {"status": "ok", "contract": CONTRACT_VERSION})

    def status(self):
        voice = self.server.voice
        self.respond(
            200,
            {
                "status": "ok",
                "contract": CONTRACT_VERSION,
                "version": "mock",
                "device": "mock",
                "model": "mock-model",
                "capabilities": {"chat": True, "stt": voice, "tts": voice},
            },
        )

    def chat(self):
        body = self.read_json()
        message = self.text_field(body, "message", 8000)
        session_id = body.get("session_id")
        if session_id is None:
            session_id = "s_" + uuid.uuid4().hex[:12]
        elif not isinstance(session_id, str) or not SESSION_ID.fullmatch(session_id):
            raise Problem(422, "invalid_request", "Invalid or missing: session_id")
        if body.get("mode", "text") not in ("text", "voice"):
            raise Problem(422, "invalid_request", "Invalid or missing: mode")
        command = message.strip().lower()
        if command == "/busy":
            raise Problem(503, "busy", "Atlas is busy.", retry_after=1)
        if command == "/ratelimit":
            raise Problem(429, "rate_limited", "Too many requests.", retry_after=2)

        self.server.store.add(session_id, "user", message)
        message_id, spoken, outcome = new_id(), [], "cancelled"
        started = time.monotonic()
        self.close_connection = True  # the end of the stream is the end of the connection
        self.send_response(200)
        self.send_header("X-Request-ID", self.request_id)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "close")
        self.end_headers()
        try:
            self.event(
                "start", {"session_id": session_id, "message_id": message_id, "model": "mock-model"}
            )
            for kind, value, gap in script_for(message):
                time.sleep(gap)
                if kind == "delta":
                    self.event("delta", {"text": value})
                    spoken.append(value)
                elif kind == "ping":
                    self.wfile.write(b": ping\n\n")
                    self.wfile.flush()
                elif kind == "error":
                    outcome = "failed"
                    self.event(
                        "error",
                        {
                            "code": "llm_unavailable",
                            "message": "The language model isn't responding.",
                        },
                    )
                    return
                elif kind == "drop":
                    outcome = "failed"
                    return
                else:
                    self.event(kind, value)
            outcome = "complete"
            self.event(
                "done",
                {
                    "message_id": message_id,
                    "finish_reason": "stop",
                    "usage": {"prompt_tokens": 12, "completion_tokens": len(spoken)},
                    "duration_ms": int((time.monotonic() - started) * 1000),
                },
            )
        finally:
            self.server.store.add(session_id, "assistant", "".join(spoken), outcome, message_id)

    def event(self, name, data):
        self.wfile.write(f"event: {name}\ndata: {json.dumps(data)}\n\n".encode())
        self.wfile.flush()

    def sessions(self):
        try:
            limit = int(self.query.get("limit", ["50"])[0])
        except ValueError:
            limit = 0
        if not 1 <= limit <= 200:
            raise Problem(422, "invalid_request", "Invalid or missing: limit")
        self.respond(200, {"sessions": self.server.store.listing(limit)})

    def session_messages(self, session_id):
        self.respond(200, {"messages": self.server.store.messages(session_id)})

    def delete_session(self, session_id):
        self.server.store.delete(session_id)
        self.respond(204)

    def models(self):
        self.respond(
            200,
            {
                "object": "list",
                "data": [
                    {"id": name, "object": "model", "created": 0, "owned_by": "atlas"}
                    for name in ("atlas", "atlas-fast")
                ],
            },
        )

    def completions(self):
        body = self.read_json()
        if body.get("model") not in ("atlas", "atlas-fast"):
            raise Problem(404, "not_found", "No such model.")
        messages = body.get("messages")
        if not isinstance(messages, list) or not messages:
            raise Problem(422, "invalid_request", "Invalid or missing: messages")
        text = "All systems are running normally."
        base = {"id": "chatcmpl-mock", "created": int(time.time()), "model": body["model"]}
        if not body.get("stream"):
            self.respond(
                200,
                {
                    **base,
                    "object": "chat.completion",
                    "choices": [
                        {
                            "index": 0,
                            "message": {"role": "assistant", "content": text},
                            "finish_reason": "stop",
                        }
                    ],
                    "usage": {"prompt_tokens": 12, "completion_tokens": 6, "total_tokens": 18},
                },
            )
            return
        self.close_connection = True
        self.send_response(200)
        self.send_header("X-Request-ID", self.request_id)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Connection", "close")
        self.end_headers()
        pieces = (
            [{"role": "assistant", "content": ""}]
            + [{"content": w + " "} for w in text.split()]
            + [{}]
        )
        for index, delta in enumerate(pieces):
            last = index == len(pieces) - 1
            chunk = {
                **base,
                "object": "chat.completion.chunk",
                "choices": [
                    {"index": 0, "delta": delta, "finish_reason": "stop" if last else None}
                ],
            }
            self.wfile.write(f"data: {json.dumps(chunk)}\n\n".encode())
            self.wfile.flush()
        self.wfile.write(b"data: [DONE]\n\n")

    def need_voice(self):
        if not self.server.voice:
            raise Problem(503, "capability_unavailable", "Voice isn't running.")

    def stt(self):
        self.need_voice()
        kind = (self.headers.get("Content-Type") or "").split(";")[0].strip().lower()
        if kind not in AUDIO_TYPES:
            raise Problem(415, "unsupported_media_type", "Send audio.")
        audio = self.read_body(limit=MAX_AUDIO)
        if not audio:
            raise Problem(422, "invalid_request", "Invalid or missing: body")
        text, duration_ms = TRANSCRIPT, 1500
        if kind == "audio/wav":
            try:
                with wave.open(io.BytesIO(audio)) as wav:
                    duration_ms = int(1000 * wav.getnframes() / wav.getframerate())
                    if not any(wav.readframes(wav.getnframes())):
                        text = ""  # pure silence
            except (wave.Error, EOFError):
                raise Problem(422, "invalid_request", "Invalid or missing: body") from None
        self.respond(200, {"text": text, "language": "en", "duration_ms": duration_ms})

    def tts(self):
        self.need_voice()
        self.respond(200, tone(self.text_field(self.read_json(), "text", 2000)), "audio/wav")


ROUTES = [
    ("GET", r"/v1/health", Handler.health),
    ("GET", r"/v1/status", Handler.status),
    ("POST", r"/v1/chat", Handler.chat),
    ("GET", r"/v1/sessions", Handler.sessions),
    ("GET", r"/v1/sessions/([^/]+)/messages", Handler.session_messages),
    ("DELETE", r"/v1/sessions/([^/]+)", Handler.delete_session),
    ("GET", r"/v1/models", Handler.models),
    ("POST", r"/v1/chat/completions", Handler.completions),
    ("POST", r"/v1/voice/stt", Handler.stt),
    ("POST", r"/v1/voice/tts", Handler.tts),
]


def make_server(port=0, voice=True, quiet=True):
    """For tests: port 0 picks a free one. Read it from server.server_address[1]."""
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    server.daemon_threads = True
    server.store, server.voice, server.quiet = Store(), voice, quiet
    return server


def main():
    parser = argparse.ArgumentParser(description="Fake Atlas server for development and tests.")
    parser.add_argument("--port", type=int, default=8099)
    parser.add_argument("--no-voice", action="store_true")
    parser.add_argument("--quiet", action="store_true")
    args = parser.parse_args()
    server = make_server(args.port, not args.no_voice, args.quiet)
    print(f"Fake Atlas on http://127.0.0.1:{server.server_address[1]}  token: {TOKEN}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
