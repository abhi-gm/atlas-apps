// Scenario B1: reading the stream, however the network cuts it up.
import { describe, expect, it } from "vitest";
import { parseSse, type SseEvent } from "../../src/lib/sse";

const bytes = (text: string) => new TextEncoder().encode(text);

function streamOf(chunks: Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
}

async function read(chunks: Uint8Array[]): Promise<SseEvent[]> {
  const events: SseEvent[] = [];
  for await (const event of parseSse(streamOf(chunks))) events.push(event);
  return events;
}

const WIRE =
  'event: start\ndata: {"session_id":"s1"}\n\n: ping\n\n' +
  'event: delta\ndata: {"text":"Café 🙂\\n"}\n\n' +
  'event: done\ndata: {"finish_reason":"stop"}\n\n';
const EXPECTED = [
  { event: "start", data: { session_id: "s1" } },
  { event: "delta", data: { text: "Café 🙂\n" } },
  { event: "done", data: { finish_reason: "stop" } },
];

describe("B1 parseSse", () => {
  it("reads a whole stream", async () => {
    expect(await read([bytes(WIRE)])).toEqual(EXPECTED);
  });

  it("gives the same result when cut at any byte, even inside an emoji", async () => {
    const all = bytes(WIRE);
    for (let cut = 1; cut < all.length; cut++) {
      expect(await read([all.slice(0, cut), all.slice(cut)]), `cut at ${cut}`).toEqual(EXPECTED);
    }
  });

  it("works one byte at a time", async () => {
    expect(await read([...bytes(WIRE)].map((b) => new Uint8Array([b])))).toEqual(EXPECTED);
  });

  it("accepts Windows line endings", async () => {
    expect(await read([bytes(WIRE.replaceAll("\n", "\r\n"))])).toEqual(EXPECTED);
  });

  it("ignores heartbeats", async () => {
    expect(await read([bytes(": ping\n\n: ping\n\n")])).toEqual([]);
  });

  it("drops an event the connection cut in half", async () => {
    const half = 'event: delta\ndata: {"text":"Hi"}\n\nevent: delta\ndata: {"te';
    expect(await read([bytes(half)])).toEqual([{ event: "delta", data: { text: "Hi" } }]);
  });

  it("passes on events it doesn't know", async () => {
    const future = 'event: surprise\ndata: {"a":1}\n\n';
    expect(await read([bytes(future)])).toEqual([{ event: "surprise", data: { a: 1 } }]);
  });

  it("lets go of the connection when you stop reading early", async () => {
    let released = false;
    const stream = new ReadableStream<Uint8Array>({
      pull: (controller) => controller.enqueue(bytes('event: delta\ndata: {"text":"x"}\n\n')),
      cancel: () => void (released = true),
    });
    for await (const _event of parseSse(stream)) break;
    expect(released).toBe(true);
  });
});
