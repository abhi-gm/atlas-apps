import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AtlasApi, AtlasError, type Message as Stored, type Session } from "../lib/api";
import { newSessionId, readSession, saveSession } from "../lib/storage";
import { ChatList } from "./ChatList";
import { Composer } from "./Composer";
import type { Entry } from "./Message";
import { MessageList } from "./MessageList";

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

  const refresh = useCallback(() => {
    api.status().then(
      (s) =>
        setStatus(
          s.capabilities.chat === false
            ? { text: "The language model isn't responding.", ok: false }
            : { text: s.model, ok: true },
        ),
      (error) => setStatus({ text: explain(error), ok: false }),
    );
    api.sessions().then(setSessions, explain);
  }, [api, explain]);

  const open = useCallback(
    (id: string, isNew: boolean) => {
      current.current?.abort();
      const controller = new AbortController();
      current.current = controller;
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
    [api, explain],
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
  async function ask(question: string, key: string) {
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
    try {
      await api.chat(question, {
        sessionId,
        signal: controller.signal,
        onDelta: (piece) => update((e) => ({ text: e.text + piece })),
      });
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

  function send(question: string) {
    const key = crypto.randomUUID();
    setEntries((all) => [
      ...all,
      { key: `${key}-q`, role: "user", text: question, state: "done" },
      { key, role: "assistant", text: "", state: "streaming" },
    ]);
    void ask(question, key);
  }

  function retry(key: string) {
    const at = entries.findIndex((e) => e.key === key);
    const question = entries[at - 1];
    if (question?.role !== "user") return;
    setEntries((all) =>
      all.map((e) => (e.key === key ? { ...e, text: "", state: "streaming", error: undefined } : e)),
    );
    void ask(question.text, key);
  }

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
        <MessageList
          key={sessionId}
          entries={entries}
          turn={turn}
          onRetry={busy ? undefined : retry}
        />
        <Composer
          busy={busy}
          disabled={loading}
          onSend={send}
          onStop={() => current.current?.abort()}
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
