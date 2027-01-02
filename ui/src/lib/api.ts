// Every call to Atlas. Addresses are relative, so the page and the API share one origin.
import { parseSse } from "./sse";

export type Status = {
  status: string;
  device: string;
  model: string;
  capabilities: Record<string, boolean>;
};
export type Session = { id: string; title: string; updated_at: string; message_count: number };
export type Message = {
  id: string;
  role: "user" | "assistant";
  text: string;
  created_at: string;
  status: "complete" | "cancelled" | "failed";
};

export class AtlasError extends Error {
  override name = "AtlasError";
  code: string;
  status: number;
  retryAfter: number;
  requestId: string;

  constructor(code: string, message: string, status = 0, retryAfter = 0, requestId = "") {
    super(message);
    this.code = code;
    this.status = status;
    this.retryAfter = retryAfter;
    this.requestId = requestId;
  }
}

const OFFLINE = "Can't reach Atlas. Check that Tailscale is on and the server is running.";
const LOST = "The connection to Atlas was lost before the answer finished.";

export class AtlasApi {
  #token: string;

  constructor(token: string) {
    this.#token = token;
  }

  async status(): Promise<Status> {
    return this.#json<Status>("/v1/status");
  }

  async sessions(): Promise<Session[]> {
    return (await this.#json<{ sessions: Session[] }>("/v1/sessions")).sessions;
  }

  async messages(sessionId: string): Promise<Message[]> {
    const path = `/v1/sessions/${encodeURIComponent(sessionId)}/messages`;
    return (await this.#json<{ messages: Message[] }>(path)).messages;
  }

  async deleteSession(sessionId: string): Promise<void> {
    await this.#request(`/v1/sessions/${encodeURIComponent(sessionId)}`, { method: "DELETE" });
  }

  /** The words in a recording. Empty for silence. */
  async transcribe(audio: Blob, signal?: AbortSignal): Promise<string> {
    const response = await this.#request("/v1/voice/stt", {
      method: "POST",
      headers: { "Content-Type": audio.type },
      body: audio,
      signal,
    });
    return (await readJson<{ text: string }>(response)).text;
  }

  /** Speech for one sentence, as a WAV file. */
  async speak(text: string, signal?: AbortSignal): Promise<ArrayBuffer> {
    const response = await this.#request("/v1/voice/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
      signal,
    });
    try {
      return await response.arrayBuffer();
    } catch {
      signal?.throwIfAborted();
      throw new AtlasError("connection_lost", "The connection to Atlas was lost.");
    }
  }

  async chat(
    message: string,
    options: {
      sessionId?: string;
      mode?: "text" | "voice";
      signal?: AbortSignal;
      onStart?: (sessionId: string) => void;
      onDelta?: (text: string) => void;
      /** Everything else in the stream: tool, recall, show, focus, and events we don't know yet. */
      onEvent?: (event: string, data: Record<string, unknown>) => void;
    } = {},
  ): Promise<{ sessionId: string; messageId: string; text: string }> {
    const { sessionId, mode = "text", signal, onStart, onDelta, onEvent } = options;
    const init: RequestInit = {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, session_id: sessionId, mode }),
      signal,
    };
    let response: Response;
    try {
      response = await this.#request("/v1/chat", init);
    } catch (error) {
      // Only before the answer has started, so the question is never asked twice.
      if (!(error instanceof AtlasError && error.code === "busy")) throw error;
      await wait(error.retryAfter * 1000, signal);
      response = await this.#request("/v1/chat", init);
    }
    if (!response.body) throw new AtlasError("connection_lost", LOST);

    let id = sessionId ?? "";
    let messageId = "";
    let text = "";
    try {
      for await (const { event, data } of parseSse(response.body)) {
        signal?.throwIfAborted();
        if (event === "start") {
          id = String(data.session_id);
          messageId = String(data.message_id);
          onStart?.(id);
        } else if (event === "delta") {
          const piece = String(data.text ?? "");
          text += piece;
          onDelta?.(piece);
        } else if (event === "error") {
          throw new AtlasError(String(data.code ?? "internal"), String(data.message ?? "Atlas failed."));
        } else if (event === "done") {
          return { sessionId: id, messageId, text };
        } else {
          onEvent?.(event, data);
        }
      }
    } catch (error) {
      signal?.throwIfAborted();
      if (error instanceof AtlasError) throw error;
      throw new AtlasError("connection_lost", LOST);
    }
    signal?.throwIfAborted();
    throw new AtlasError("connection_lost", LOST);
  }

  /** Any other route, with a JSON body if there is one. An empty answer gives undefined. */
  async call<T = unknown>(
    method: "GET" | "POST" | "PATCH" | "DELETE",
    path: string,
    body?: unknown,
    signal?: AbortSignal,
  ): Promise<T> {
    const response = await this.#request(path, {
      method,
      signal,
      ...(body === undefined
        ? {}
        : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
    return response.status === 204 ? (undefined as T) : readJson<T>(response);
  }

  async #json<T>(path: string): Promise<T> {
    return readJson<T>(await this.#request(path));
  }

  async #request(path: string, init: RequestInit = {}): Promise<Response> {
    init.signal?.throwIfAborted();
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${this.#token}`);
    let response: Response;
    try {
      response = await fetch(path, { ...init, headers });
    } catch {
      init.signal?.throwIfAborted(); // Stop is not a problem with Atlas
      throw new AtlasError("offline", OFFLINE);
    }
    if (!response.ok) throw await problem(response);
    return response;
  }
}

async function readJson<T>(response: Response): Promise<T> {
  try {
    return (await response.json()) as T;
  } catch {
    throw new AtlasError("unavailable", "Atlas sent something unreadable.", response.status);
  }
}

async function problem(response: Response): Promise<AtlasError> {
  const retryAfter = Number(response.headers.get("Retry-After")) || 0;
  const body = (await response.json().catch(() => null)) as {
    error?: { code?: string; message?: string; request_id?: string };
  } | null;
  return new AtlasError(
    body?.error?.code ?? "unavailable",
    body?.error?.message ?? `Atlas isn't available (HTTP ${response.status}).`,
    response.status,
    retryAfter,
    body?.error?.request_id ?? response.headers.get("X-Request-ID") ?? "",
  );
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const stop = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", stop);
      resolve();
    }, ms);
    signal?.addEventListener("abort", stop, { once: true });
  });
}
