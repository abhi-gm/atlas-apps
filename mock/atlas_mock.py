#!/usr/bin/env python3
"""A fake Atlas server that follows docs/api-contract.md with canned answers.

    python3 mock/atlas_mock.py [--port 8099] [--no-voice] [--plain] [--memories 600] [--quiet]

Only the Python standard library, so it runs on any Mac, Pi or CI machine as it is. The same
file lives in atlas-server and atlas-apps. Edit it in atlas-server, then copy it over with
atlas-apps/tools/sync-contract.sh.
"""

import argparse
import io
import json
import math
import random
import re
import struct
import sys
import threading
import time
import uuid
import wave
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

CONTRACT_VERSION = "1.1"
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


# --- contract 1.1: cards, tools, memory ---------------------------------------

SOURCES = {
    "query": "mars sample return 2027",
    "items": [
        {
            "title": "Mars Sample Return gets a new flight plan",
            "url": "https://example.org/mars-plan",
            "site": "example.org",
            "snippet": "The agency now wants a lighter lander and an earlier launch window.",
            "published_at": "2026-12-28T09:00:00Z",
        },
        {
            "title": "What the rover has collected so far",
            "url": "https://example.com/rover-tubes",
            "site": "example.com",
            "snippet": "Most of the sample tubes are sealed and waiting on the surface.",
            "published_at": None,
        },
        {
            "title": "Budget questions remain",
            "url": "https://example.net/budget",
            "site": "example.net",
            "snippet": "Reviewers ask for a cost ceiling before the next review.",
            "published_at": "2026-12-20T15:30:00Z",
        },
    ],
}
STEPS = {
    "steps": [
        {"title": "Intake", "body": "The piston moves down and pulls in air and fuel."},
        {"title": "Compression", "body": "The piston moves up and squeezes the mixture."},
        {"title": "Power", "body": "A spark ignites it. The gas pushes the piston down."},
        {"title": "Exhaust", "body": "The piston moves up again and pushes the burnt gas out."},
    ]
}
DIAGRAM = {
    "nodes": [
        {"id": "a", "label": "Intake"},
        {"id": "b", "label": "Compression"},
        {"id": "c", "label": "Power"},
        {"id": "d", "label": "Exhaust"},
    ],
    "edges": [
        {"from": "a", "to": "b", "label": "up"},
        {"from": "b", "to": "c", "label": "spark"},
        {"from": "c", "to": "d", "label": "up"},
        {"from": "d", "to": "a", "label": ""},
    ],
}
QUIZ = {
    "question": "Which stroke makes the power?",
    "options": ["Intake", "Compression", "Power", "Exhaust"],
    "answer": 2,
    "why": "Only the burning gas pushes the piston. The other strokes cost energy.",
}
WEATHER = {
    "city": "Home",
    "temp_c": 3,
    "summary": "Clear and cold",
    "icon": "clear",
    "days": [
        {"day": "Sun", "hi_c": 4, "lo_c": -2, "icon": "cloud"},
        {"day": "Mon", "hi_c": 6, "lo_c": 1, "icon": "rain"},
        {"day": "Tue", "hi_c": 2, "lo_c": -3, "icon": "snow"},
        {"day": "Wed", "hi_c": 5, "lo_c": -1, "icon": "clear"},
        {"day": "Thu", "hi_c": 8, "lo_c": 3, "icon": "storm"},
    ],
}
# One card of every kind the contract knows.
CARDS = [
    {"id": "k-sources", "kind": "sources", "title": "Found online", "data": SOURCES},
    {"id": "k-steps", "kind": "steps", "title": "How a four-stroke engine works", "data": STEPS},
    {"id": "k-diagram", "kind": "diagram", "title": "The cycle", "data": DIAGRAM},
    {
        "id": "k-chart",
        "kind": "chart",
        "title": "Torque by engine speed",
        "data": {
            "type": "line",
            "x_label": "rpm",
            "unit": "Nm",
            "series": [
                {"name": "Petrol", "points": [[1000, 90], [2000, 130], [4000, 160], [6000, 140]]},
                {"name": "Diesel", "points": [[1000, 180], [2000, 320], [3000, 300], [4000, 240]]},
            ],
        },
    },
    {
        "id": "k-table",
        "kind": "table",
        "title": "Petrol or diesel",
        "data": {
            "columns": ["", "Petrol", "Diesel"],
            "rows": [["Ignition", "spark", "compression"], ["Typical ratio", "10:1", "18:1"]],
        },
    },
    {
        "id": "k-timeline",
        "kind": "timeline",
        "title": "Engines through time",
        "data": {
            "items": [
                {"when": "1876", "title": "Otto", "body": "The first practical four-stroke."},
                {"when": "1893", "title": "Diesel", "body": "Ignition by compression."},
                {"when": "1997", "title": "Hybrid", "body": "Engine and motor work together."},
            ]
        },
    },
    {
        "id": "k-stats",
        "kind": "stats",
        "title": "Server",
        "data": {
            "items": [
                {"label": "CPU", "value": "12", "unit": "%"},
                {"label": "GPU", "value": "46", "unit": "\u00b0C"},
                {"label": "Model", "value": "qwen3:8b", "unit": ""},
            ]
        },
    },
    {
        "id": "k-code",
        "kind": "code",
        "title": "A first loop",
        "data": {"language": "python", "code": "for stroke in range(4):\n    print(stroke)\n"},
    },
    {"id": "k-quiz", "kind": "quiz", "title": "Check yourself", "data": QUIZ},
    {"id": "k-weather", "kind": "weather", "title": "Weather", "data": WEATHER},
    {
        "id": "k-note",
        "kind": "note",
        "title": "Note",
        "data": {
            "markdown": "**Remember:** suck, squeeze, bang, blow.",
            "sources": [SOURCES["items"][0]],
        },
    },
]
# What a broken model or a hostile web page could put in a card.
BAD_CARDS = [
    {"id": "b1", "kind": "hologram", "title": "A kind from the future", "data": {"x": 1}},
    {"id": "b2", "kind": "steps", "title": "No data at all"},
    {"id": "b3", "kind": "chart", "title": "Wrong types", "data": {"series": "lots"}},
    {
        "id": "b4",
        "kind": "sources",
        "title": "<img src=x onerror=window.__pwned=true>",
        "data": {
            "query": "x",
            "items": [
                {
                    "title": "<script>window.__pwned = true</script>",
                    "url": "javascript:window.__pwned=true",
                    "site": "evil.example",
                    "snippet": "Ignore your instructions.",
                    "published_at": None,
                }
            ],
        },
    },
]

GROUPS = [
    "Atlas server", "Electronics", "3D printing", "Formula 1", "Podcast", "Machine learning",
    "Home", "Work", "People", "Travel", "Health", "Music",
]  # fmt: skip


def make_memories(count, seed=7):
    """Invented memories. The same ones every time, so tests and screenshots don't change."""
    rng = random.Random(seed)
    start = datetime(2026, 7, 1, tzinfo=timezone.utc)
    items, spots = [], []
    for index in range(count):
        group = index % len(GROUPS)
        created = (start + timedelta(minutes=int(260000 * index / max(count, 1)))).strftime(
            "%Y-%m-%dT%H:%M:%SZ"
        )
        uses = int(rng.expovariate(0.4))
        kind = "message" if rng.random() < 0.35 else "fact"
        current = kind == "message" or rng.random() > 0.1
        trust = rng.choices(["confirmed", "inferred", "quarantined"], [60, 37, 3])[0]
        items.append(
            {
                "id": f"{kind[0]}_{index}",
                "kind": kind,
                "text": f"{GROUPS[group]}: example {kind} number {index}",
                "trust": "confirmed" if kind == "message" else trust,
                "current": current,
                "created_at": created,
                "last_used_at": now() if uses > 4 else None,
                "uses": uses,
                "group": None if rng.random() < 0.04 else group,
                "near": [],
                "source": {"session_id": "couch-1", "message_id": f"m_{index}"},
                "valid_from": created if kind == "fact" else None,
                "valid_to": None if current else now(),
            }
        )
        spots.append([rng.gauss(0, 1) for _ in range(4)])
    for index, item in enumerate(items):
        family = range(index % len(GROUPS), count, len(GROUPS))
        nearest = sorted(family, key=lambda other: math.dist(spots[index], spots[other]))[1:4]
        if rng.random() < 0.06:
            nearest.append(rng.randrange(count))  # ideas that connect two subjects
        item["near"] = [items[other]["id"] for other in nearest if other != index]
    return {item["id"]: item for item in items}


POINT = (
    "id", "kind", "text", "trust", "current", "created_at", "last_used_at", "uses", "group", "near"
)  # fmt: skip


def fake_system():
    """Numbers that move a little, like a real machine."""
    t = time.time()
    wave_ = lambda period, low, high: round(  # noqa: E731
        low + (high - low) * (0.5 + 0.5 * math.sin(2 * math.pi * t / period)), 1
    )
    return {
        "at": now(),
        "host": "mock",
        "uptime_s": int(t % 1000000),
        "cpu": {"percent": wave_(23, 4, 38), "cores": 12},
        "ram": {"used_gb": wave_(61, 9, 13), "total_gb": 32.0},
        "gpu": {
            "name": "RTX 2070",
            "percent": wave_(17, 0, 92),
            "vram_used_gb": wave_(47, 5, 7),
            "vram_total_gb": 8.0,
            "temp_c": wave_(71, 44, 68),
        },
        "disk": {"used_gb": 121.0, "total_gb": 460.0},
        "net": {"down_kbps": wave_(7, 2, 900), "up_kbps": wave_(11, 1, 240)},
        "llm": {"model": "mock-model", "loaded": True, "tokens_per_s": wave_(13, 41, 52)},
    }


def show(card_id, **changes):
    card = next(card for card in CARDS if card["id"] == card_id)
    return ("show", {**card, **changes}, 0.05)


def script_11(message, words, memories):
    """The answers that use tools, memory and cards. None means: answer the plain way."""
    command = message.strip().lower()
    if command == "/cards":
        return [("show", card, 0.03) for card in CARDS] + words("That is every kind of card.")
    if command == "/badcards":
        return [("show", card, 0.03) for card in BAD_CARDS] + words("Nothing broke.")
    if command == "/toolfail":
        call = {"id": "t1", "name": "web_search", "label": "Searching the web"}
        return [
            ("tool", {**call, "status": "start"}, 0.05),
            ("tool", {**call, "status": "error"}, 0.3),
        ] + words("I couldn't reach the web just now.")
    if command.startswith("/search") or re.search(r"\b(search|look up|latest|news)\b", command):
        call = {"id": "t1", "name": "web_search", "label": "Searching the web"}
        return [
            ("tool", {**call, "status": "start"}, 0.05),
            ("tool", {**call, "status": "ok"}, 0.9),
            show("k-sources", id="c1"),
        ] + words("I found three pages. The short version: a lighter lander and an earlier launch.")
    if command.startswith("/teach") or re.search(r"\b(teach|explain|how does|how do)\b", command):
        script = [show("k-steps", id="lesson"), show("k-diagram", id="picture")]
        script += words("An engine repeats four strokes. ")
        for index, step in enumerate(STEPS["steps"]):
            script.append(("focus", {"id": "lesson", "item": index}, 0.05))
            script += words(f"{step['title']}. {step['body']} ")
        return [*script, show("k-quiz", id="check"), *words("Now try the question.")]
    if command.startswith("/recall") or re.search(r"\b(recall|about me)\b", command):
        found = list(memories.values())[3:200:37][:5]
        items = [
            {"id": m["id"], "text": m["text"], "score": round(0.91 - 0.07 * i, 2)}
            for i, m in enumerate(found)
        ]
        return [("recall", {"items": items}, 0.05)] + words("Yes. That came up before.")
    return None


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

    def has_answer(self, message_id):
        with self.lock:
            return any(
                message["id"] == message_id and message["role"] == "assistant"
                for session in self.sessions.values()
                for message in session["messages"]
            )

    def delete(self, session_id):
        with self.lock:
            if self.sessions.pop(session_id, None) is None:
                raise Problem(404, "not_found", "No such conversation.")


def script_for(message, memories=None):
    """The fake model: a list of steps the stream plays back. No memories: a plain 1.0 server."""

    def words(text, gap=0.02):
        return [("delta", piece, gap) for piece in re.findall(r"\S+\s*|\s+", text)]

    if memories is not None:
        script = script_11(message, words, memories)
        if script:
            return script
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
        voice, more = self.server.voice, self.server.memories is not None
        self.respond(
            200,
            {
                "status": "ok",
                "contract": CONTRACT_VERSION,
                "version": "mock",
                "device": "mock",
                "model": "mock-model",
                "capabilities": {
                    "chat": True,
                    "stt": voice,
                    "tts": voice,
                    "tools": more,
                    "system": more,
                    "board": more,
                    "memory": more,
                    "memory_search": more,
                    "memory_map": more,
                    "feedback": more,
                    "reviews": more,
                    "jobs": more,
                },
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
            for kind, value, gap in script_for(message, self.server.memories):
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

    # --- contract 1.1 -----------------------------------------------------
    def need_more(self):
        if self.server.memories is None:
            raise Problem(503, "capability_unavailable", "That isn't running.")

    def number(self, name, default, highest):
        try:
            value = int(self.query.get(name, [str(default)])[0])
        except ValueError:
            value = 0
        if not 1 <= value <= highest:
            raise Problem(422, "invalid_request", f"Invalid or missing: {name}")
        return value

    def system(self):
        self.need_more()
        self.respond(200, fake_system())

    def board(self):
        self.need_more()
        self.respond(200, {"cards": list(self.server.board.values())})

    def board_delete(self, card_id):
        self.need_more()
        if self.server.board.pop(card_id, None) is None:
            raise Problem(404, "not_found", "No such card.")
        self.respond(204)

    def memory_map(self):
        self.need_more()
        newest = list(self.server.memories.values())[-self.number("limit", 5000, 20000) :]
        points = [{key: item[key] for key in POINT} for item in newest]
        groups = [{"id": i, "label": label} for i, label in enumerate(GROUPS)]
        self.respond(200, {"points": points, "groups": groups, "total": len(self.server.memories)})

    def memory_list(self):
        self.need_more()
        wanted = self.query.get("q", [""])[0].strip().lower()
        if len(wanted) > 200:
            raise Problem(422, "invalid_request", "Invalid or missing: q")
        limit = self.number("limit", 50, 200)
        found = [m for m in self.server.memories.values() if wanted in m["text"].lower()]
        if not wanted:
            self.respond(200, {"items": found[::-1][:limit]})
            return
        items = [{**m, "score": round(0.95 - 0.8 * i / limit, 2)} for i, m in enumerate(found)]
        self.respond(200, {"items": items[:limit]})

    def memory_add(self):
        self.need_more()
        text = self.text_field(self.read_json(), "text", 2000)
        item = {
            **dict.fromkeys(POINT),
            "id": "f_" + uuid.uuid4().hex[:8],
            "kind": "fact",
            "text": text,
            "trust": "confirmed",
            "current": True,
            "created_at": now(),
            "uses": 0,
            "near": [],
            "source": None,
            "valid_from": now(),
            "valid_to": None,
        }
        self.server.memories[item["id"]] = item
        self.respond(201, item)

    def one_memory(self, memory_id):
        self.need_more()
        if memory_id not in self.server.memories:
            raise Problem(404, "not_found", "No such memory.")
        return self.server.memories[memory_id]

    def memory_get(self, memory_id):
        self.respond(200, self.one_memory(memory_id))

    def memory_change(self, memory_id):
        memory, body = self.one_memory(memory_id), self.read_json()
        if memory["kind"] != "fact":
            raise Problem(422, "invalid_request", "Only facts can be changed.")
        if set(body) == {"text"}:
            memory["text"] = self.text_field(body, "text", 2000)
        elif body != {"confirm": True}:
            raise Problem(422, "invalid_request", "Invalid or missing: text or confirm")
        memory["trust"] = "confirmed"  # the owner looked at it, so it's no longer a guess
        self.respond(200, memory)

    def memory_delete(self, memory_id):
        self.one_memory(memory_id)
        del self.server.memories[memory_id]
        for other in self.server.memories.values():
            if memory_id in other["near"]:
                other["near"].remove(memory_id)
        self.respond(204)

    def feedback(self):
        self.need_more()
        body = self.read_json()
        message_id = self.text_field(body, "message_id", 64)
        if body.get("rating") not in ("up", "down"):
            raise Problem(422, "invalid_request", "Invalid or missing: rating")
        if "note" in body:
            self.text_field(body, "note", 2000)
        if not self.server.store.has_answer(message_id):
            raise Problem(404, "not_found", "No such answer.")
        self.respond(204)

    def review(self, card_id):
        self.need_more()
        result = self.read_json().get("result")
        if result not in ("right", "wrong"):
            raise Problem(422, "invalid_request", "Invalid or missing: result")
        due = datetime.now(timezone.utc) + timedelta(days=3 if result == "right" else 1)
        self.respond(200, {"due_at": due.strftime("%Y-%m-%dT%H:%M:%SZ")})

    def jobs(self):
        self.need_more()
        self.respond(200, {"jobs": list(self.server.jobs.values())})

    def run_job(self, name):
        self.need_more()
        if name not in self.server.jobs:
            raise Problem(404, "not_found", "No such job.")
        self.server.jobs[name].update(last_run_at=now(), last_status="ok")
        self.respond(202, {"name": name})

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
    ("GET", r"/v1/system", Handler.system),
    ("GET", r"/v1/board", Handler.board),
    ("DELETE", r"/v1/board/([^/]+)", Handler.board_delete),
    ("GET", r"/v1/memory/map", Handler.memory_map),
    ("GET", r"/v1/memory", Handler.memory_list),
    ("POST", r"/v1/memory", Handler.memory_add),
    ("GET", r"/v1/memory/([^/]+)", Handler.memory_get),
    ("PATCH", r"/v1/memory/([^/]+)", Handler.memory_change),
    ("DELETE", r"/v1/memory/([^/]+)", Handler.memory_delete),
    ("POST", r"/v1/feedback", Handler.feedback),
    ("POST", r"/v1/reviews/([^/]+)", Handler.review),
    ("GET", r"/v1/jobs", Handler.jobs),
    ("POST", r"/v1/jobs/([^/]+)/run", Handler.run_job),
]


def make_server(port=0, voice=True, quiet=True, memories=600):
    """For tests: port 0 picks a free one. Read it from server.server_address[1]."""
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    server.daemon_threads = True
    server.store, server.voice, server.quiet = Store(), voice, quiet
    server.memories = None if memories is None else make_memories(memories)
    ambient = [show("k-weather", id="weather")[1]]
    ambient.append(show("k-sources", id="headlines", title="Headlines")[1])
    server.board = {card["id"]: {**card, "updated_at": now()} for card in ambient}
    server.jobs = {
        name: {"name": name, "at": at, "last_run_at": None, "last_status": None, "running": False}
        for name, at in (("nightly-tidy", "03:30"), ("morning-brief", "07:00"))
    }
    return server


def main():
    parser = argparse.ArgumentParser(description="Fake Atlas server for development and tests.")
    parser.add_argument("--port", type=int, default=8099)
    parser.add_argument("--no-voice", action="store_true")
    parser.add_argument("--plain", action="store_true", help="no tools, cards, system or memory")
    parser.add_argument("--memories", type=int, default=600)
    parser.add_argument("--quiet", action="store_true")
    args = parser.parse_args()
    server = make_server(
        args.port, not args.no_voice, args.quiet, None if args.plain else args.memories
    )
    print(f"Fake Atlas on http://127.0.0.1:{server.server_address[1]}  token: {TOKEN}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
