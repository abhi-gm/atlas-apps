import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AtlasApi, AtlasError, type Message as Stored, type Session } from "../lib/api";
import {
  newSessionId,
  PRIVACY,
  readPrivacy,
  readSession,
  savePrivacy,
  saveSession,
} from "../lib/storage";
import { ChatList } from "./ChatList";
import { Composer } from "./Composer";
import type { Entry } from "./Message";
import { MessageList } from "./MessageList";
import { useVoice } from "./useVoice";

type Props = { token: string; onRevoked: () => void; onSignOut: () => void };

export function Chat({ token, onRevoked, onSignOut }: Props) {
  const api = useMemo(() => new AtlasApi(token), [token]);
  const [sessionId, setSessionId] = useState("");
  const [entries, setEntries] = useState<Entry[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [status, setStatus] = useState({ text: "connecting…", ok: true });
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [turn, setTurn] = useState(0);
  const [listOpen, setListOpen] = useState(false);
  const [can, setCan] = useState({ stt: false, tts: false });
  const [privacy, setPrivacy] = useState(readPrivacy);
  // The one request allowed to change the open conversation. Anything older is ignored.
  const current = useRef<AbortController | null>(null);

  /** Signs out on a refused token, and returns the words for everything else. */
  const explain = useCallback(
    (error: unknown): string => {
      if (error instanceof AtlasError && error.status === 401) onRevoked();
      if (!(error instanceof AtlasError)) return "Something went wrong in this page.";
      return error.requestId && error.code === "internal"
        ? `${error.message} (request ${error.requestId})`
        : error.message;
    },
    [onRevoked],
  );

  const voice = useVoice(api, explain, (text) => send(text, true));
  const { stop: stopVoice, hush, startSpeech, clearProblem } = voice;

  // Privacy switched on in another tab of this browser counts here too.
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key !== PRIVACY) return;
      const on = readPrivacy();
      setPrivacy(on);
      if (on) stopVoice();
    };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, [stopVoice]);

  const refresh = useCallback(() => {
    api.status().then(
      (s) => {
        setCan({ stt: s.capabilities.stt === true, tts: s.capabilities.tts === true });
        setStatus(
          s.capabilities.chat === false
            ? { text: "The language model isn't responding.", ok: false }
            : { text: s.model, ok: true },
        );
      },
      (error) => setStatus({ text: explain(error), ok: false }),
    );
    api.sessions().then(setSessions, explain);
  }, [api, explain]);

  const open = useCallback(
    (id: string, isNew: boolean) => {
      current.current?.abort();
      const controller = new AbortController();
      current.current = controller;
      stopVoice();
      saveSession(id);
      setSessionId(id);
      setEntries([]);
      setNotice("");
      setBusy(false);
      setListOpen(false);
      setLoading(!isNew);
      if (isNew) return;
      api.messages(id).then(
        (stored) => {
          if (current.current !== controller) return;
          setEntries(stored.map(fromStored));
          setLoading(false);
        },
        (error) => {
          if (current.current !== controller) return;
          setLoading(false);
          // 404 just means nothing has been said in it yet.
          if (!(error instanceof AtlasError && error.code === "not_found")) setNotice(explain(error));
        },
      );
    },
    [api, explain, stopVoice],
  );

  useEffect(() => {
    const stored = readSession();
    open(stored ?? newSessionId(), !stored);
    refresh();
    return () => {
      current.current?.abort();
      current.current = null;
    };
  }, [open, refresh]);

  /** Streams an answer into the entry with this key. */
  async function ask(question: string, key: string, spoken: boolean) {
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    const update = (change: (entry: Entry) => Partial<Entry>) => {
      if (current.current !== controller) return;
      setEntries((all) => all.map((e) => (e.key === key ? { ...e, ...change(e) } : e)));
    };
    setBusy(true);
    setNotice("");
    setTurn((n) => n + 1);
    hush();
    clearProblem();
    const speech = spoken && can.tts ? startSpeech() : undefined;
    try {
      await api.chat(question, {
        sessionId,
        mode: spoken ? "voice" : "text",
        signal: controller.signal,
        onDelta: (piece) => {
          update((e) => ({ text: e.text + piece }));
          speech?.feed(piece);
        },
      });
      speech?.finish();
      update(() => ({ state: "done" }));
    } catch (error) {
      if (controller.signal.aborted) update(() => ({ state: "stopped" }));
      else if (current.current === controller) {
        const message = explain(error);
        update(() => ({ state: "failed", error: message }));
      }
    }
    if (current.current !== controller) return;
    setBusy(false);
    refresh();
  }

  function send(question: string, spoken = false) {
    const key = crypto.randomUUID();
    setEntries((all) => [
      ...all,
      { key: `${key}-q`, role: "user", text: question, state: "done", spoken },
      { key, role: "assistant", text: "", state: "streaming" },
    ]);
    void ask(question, key, spoken);
  }

  function retry(key: string) {
    const at = entries.findIndex((e) => e.key === key);
    const question = entries[at - 1];
    if (question?.role !== "user") return;
    setEntries((all) =>
      all.map((e) => (e.key === key ? { ...e, text: "", state: "streaming", error: undefined } : e)),
    );
    if (question.spoken) voice.unlock();
    void ask(question.text, key, question.spoken ?? false);
  }

  function togglePrivacy() {
    const on = !privacy;
    savePrivacy(on);
    setPrivacy(on);
    if (on) stopVoice();
  }

  const recording = voice.phase === "recording";
  // A question is on its way from the microphone, so nothing else may start one.
  const listening = voice.phase !== "idle";

  async function remove(id: string) {
    try {
      await api.deleteSession(id);
    } catch (error) {
      if (!(error instanceof AtlasError && error.code === "not_found")) {
        setNotice(explain(error));
        return;
      }
    }
    setSessions((all) => all.filter((s) => s.id !== id));
    if (id === sessionId) {
      open(newSessionId(), true);
      setListOpen(listOpen); // stay in the list after deleting
    }
  }

  return (
    <div className="app">
      <header>
        <button
          className="toggle"
          data-testid="toggle-chats"
          aria-expanded={listOpen}
          onClick={() => {
            if (!listOpen) refresh();
            setListOpen(!listOpen);
          }}
        >
          Chats
        </button>
        <h1>ATLAS</h1>
        <span className={status.ok ? "status" : "status error"} data-testid="status" role="status">
          {status.text}
        </span>
        <button data-testid="privacy" aria-pressed={privacy} onClick={togglePrivacy}>
          Privacy
        </button>
        <button data-testid="sign-out" onClick={onSignOut}>
          Sign out
        </button>
      </header>
      <ChatList
        sessions={sessions}
        activeId={sessionId}
        open={listOpen}
        onNew={() => open(newSessionId(), true)}
        onOpen={(id) => open(id, false)}
        onDelete={remove}
      />
      <main>
        {notice && (
          <p className="notice error" role="alert">
            {notice} <button onClick={() => open(sessionId, false)}>Reload</button>
          </p>
        )}
        {voice.problem && (
          <p className="notice error" role="alert">
            {voice.problem}
          </p>
        )}
        <MessageList
          key={sessionId}
          entries={entries}
          turn={turn}
          onRetry={busy || listening ? undefined : retry}
        />
        {(listening || voice.speaking) && (
          <div className="voice">
            {recording && (
              <>
                <span className="recording" data-testid="recording" role="status">
                  ● Recording
                </span>
                <button data-testid="mic-cancel" onClick={stopVoice}>
                  Cancel
                </button>
              </>
            )}
            {voice.phase === "transcribing" && <span role="status">Writing it down…</span>}
            {voice.speaking && (
              <>
                <span className="speaking" data-testid="speaking" role="status">
                  Speaking
                </span>
                <button data-testid="hush" onClick={hush}>
                  Hush
                </button>
              </>
            )}
          </div>
        )}
        <Composer
          busy={busy}
          disabled={loading || listening}
          onSend={send}
          onStop={() => {
            current.current?.abort();
            hush();
          }}
          mic={
            can.stt &&
            !privacy && (
              <button
                type="button"
                className={recording ? "mic live" : "mic"}
                data-testid="mic"
                aria-label={recording ? "Send recording" : "Talk"}
                // While it talks the button stays usable, to make it stop.
                disabled={
                  !recording && !voice.speaking && (busy || loading || voice.phase !== "idle")
                }
                onClick={() => voice.tap(busy || loading)}
              >
                {recording ? "Send" : "Talk"}
              </button>
            )
          }
        />
      </main>
    </div>
  );
}

function fromStored(message: Stored): Entry {
  const failed = message.role === "assistant" && message.status === "failed";
  return {
    key: message.id,
    role: message.role,
    text: message.text,
    state: failed ? "failed" : message.status === "cancelled" ? "stopped" : "done",
    error: failed ? "This answer broke off." : undefined,
  };
}
