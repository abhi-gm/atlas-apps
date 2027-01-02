// Scenario T2: the two voice calls, with a pretend network.
import { afterEach, describe, expect, it, vi } from "vitest";
import { AtlasApi, AtlasError } from "../../src/lib/api";

type Call = { url: string; init: RequestInit };

function network(...responses: Response[]): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", (url: string, init: RequestInit = {}) => {
    calls.push({ url: String(url), init });
    const next = responses.shift();
    if (!next) throw new Error("the test didn't expect another request");
    return Promise.resolve(next);
  });
  return calls;
}

const json = (status: number, body: unknown, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers });
const header = (call: Call | undefined, name: string) => new Headers(call?.init.headers).get(name);
const api = () => new AtlasApi("tok");

afterEach(() => vi.unstubAllGlobals());

describe("T2 voice requests", () => {
  it("sends the recording as it is, with its type and the token", async () => {
    const calls = network(json(200, { text: "hello there", language: "en", duration_ms: 900 }));
    const recording = new Blob(["sound"], { type: "audio/mp4" });
    expect(await api().transcribe(recording)).toBe("hello there");
    expect(calls[0]?.url).toBe("/v1/voice/stt");
    expect(calls[0]?.init.method).toBe("POST");
    expect(calls[0]?.init.body).toBe(recording);
    expect(header(calls[0], "content-type")).toBe("audio/mp4");
    expect(header(calls[0], "authorization")).toBe("Bearer tok");
  });

  it("asks for speech and gets the bytes back", async () => {
    const calls = network(new Response(new Uint8Array([1, 2, 3])));
    const sound = await api().speak("Good evening.");
    expect([...new Uint8Array(sound)]).toEqual([1, 2, 3]);
    expect(calls[0]?.url).toBe("/v1/voice/tts");
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ text: "Good evening." });
  });

  it("can ask for a spoken style of answer", async () => {
    const calls = network(
      new Response(
        'event: start\ndata: {"session_id":"s1","message_id":"m1","model":"x"}\n\n' +
          'event: done\ndata: {"message_id":"m1","finish_reason":"stop","usage":{},"duration_ms":1}\n\n',
      ),
    );
    await api().chat("hello", { sessionId: "s1", mode: "voice" });
    expect(JSON.parse(String(calls[0]?.init.body)).mode).toBe("voice");
  });

  it("keeps the reason when voice isn't running", async () => {
    network(json(503, { error: { code: "capability_unavailable", message: "Voice isn't running." } }));
    const error = await api().speak("hi").catch((e) => e);
    expect(error).toBeInstanceOf(AtlasError);
    expect(error.code).toBe("capability_unavailable");
  });
});
