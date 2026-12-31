// Scenarios B2 and B3: the API client, with a pretend network.
import { afterEach, describe, expect, it, vi } from "vitest";
import { AtlasApi, AtlasError } from "../../src/lib/api";

type Call = { url: string; init: RequestInit };

function network(...responses: (Response | Error)[]): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", (url: string, init: RequestInit = {}) => {
    calls.push({ url: String(url), init });
    const next = responses.shift();
    if (!next) throw new Error("the test didn't expect another request");
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
  });
  return calls;
}

const json = (status: number, body: unknown, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers });
const problem = (status: number, code: string, headers = {}) =>
  json(status, { error: { code, message: "Nope.", request_id: "abc123" } }, headers);
const events = (...lines: string[]) =>
  new Response(lines.join(""), { headers: { "Content-Type": "text/event-stream" } });
const START = 'event: start\ndata: {"session_id":"s1","message_id":"m1","model":"x"}\n\n';
const delta = (text: string) => `event: delta\ndata: ${JSON.stringify({ text })}\n\n`;
const DONE = 'event: done\ndata: {"message_id":"m1","finish_reason":"stop","usage":{},"duration_ms":1}\n\n';

const api = () => new AtlasApi("tok");
const header = (call: Call | undefined, name: string) => new Headers(call?.init.headers).get(name);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("B2 requests", () => {
  it("sends the token in the header, never in the address", async () => {
    const calls = network(json(200, { device: "mac", capabilities: {} }));
    await api().status();
    expect(calls[0]?.url).toBe("/v1/status");
    expect(header(calls[0], "authorization")).toBe("Bearer tok");
  });

  it("streams an answer", async () => {
    const calls = network(events(START, delta("Good "), delta("evening."), DONE));
    const seen: string[] = [];
    const result = await api().chat("hello", { sessionId: "s1", onDelta: (t) => seen.push(t) });
    expect(seen).toEqual(["Good ", "evening."]);
    expect(result).toEqual({ sessionId: "s1", messageId: "m1", text: "Good evening." });
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({
      message: "hello",
      session_id: "s1",
      mode: "text",
    });
  });

  it("escapes conversation ids in addresses", async () => {
    const calls = network(json(200, { messages: [] }));
    await api().messages("../status");
    expect(calls[0]?.url).toBe("/v1/sessions/..%2Fstatus/messages");
  });
});

describe("B3 problems", () => {
  const fails = async (promise: Promise<unknown>) => {
    const error = await promise.then(() => undefined, (e: unknown) => e);
    expect(error).toBeInstanceOf(AtlasError);
    return error as AtlasError;
  };

  it("turns an HTTP error into an AtlasError", async () => {
    network(problem(401, "unauthorized"));
    const error = await fails(api().status());
    expect(error).toMatchObject({ code: "unauthorized", status: 401, requestId: "abc123" });
  });

  it("copes with an error page that isn't JSON", async () => {
    network(new Response("<html>Bad gateway</html>", { status: 502 }));
    expect(await fails(api().status())).toMatchObject({ code: "unavailable", status: 502 });
  });

  it("says offline when nothing answers", async () => {
    network(new TypeError("Failed to fetch"));
    expect((await fails(api().status())).code).toBe("offline");
  });

  it("keeps what arrived before an error event", async () => {
    const broken = 'event: error\ndata: {"code":"llm_unavailable","message":"The model is down."}\n\n';
    network(events(START, delta("I was"), broken));
    const seen: string[] = [];
    const error = await fails(api().chat("hello", { onDelta: (t) => seen.push(t) }));
    expect(error).toMatchObject({ code: "llm_unavailable", message: "The model is down." });
    expect(seen).toEqual(["I was"]);
  });

  it("treats a stream that just ends as an error", async () => {
    network(events(START, delta("I was")));
    expect((await fails(api().chat("hello"))).code).toBe("connection_lost");
  });

  it("waits and tries once more when Atlas is busy", async () => {
    vi.useFakeTimers();
    const calls = network(
      problem(503, "busy", { "Retry-After": "2" }),
      events(START, delta("Hi"), DONE),
    );
    const promise = api().chat("hello");
    await vi.advanceTimersByTimeAsync(1900);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(200);
    expect((await promise).text).toBe("Hi");
    expect(calls).toHaveLength(2);
  });

  it("gives up after the second busy", async () => {
    vi.useFakeTimers();
    const calls = network(problem(503, "busy", { "Retry-After": "1" }), problem(503, "busy"));
    const failure = fails(api().chat("hello"));
    await vi.advanceTimersByTimeAsync(5000);
    expect((await failure).code).toBe("busy");
    expect(calls).toHaveLength(2);
  });

  it("never retries after the answer has started", async () => {
    const calls = network(events(START, delta("I was")));
    await fails(api().chat("hello"));
    expect(calls).toHaveLength(1);
  });

  it("stops when asked, without calling it an error of Atlas", async () => {
    const controller = new AbortController();
    vi.stubGlobal("fetch", (_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) =>
        init.signal?.addEventListener("abort", () => reject(init.signal?.reason)),
      ),
    );
    const promise = api().chat("hello", { signal: controller.signal });
    controller.abort();
    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
  });
});
