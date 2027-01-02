import { expect, test, vi } from "vitest";
import { type AtlasApi, AtlasError } from "../../../src/lib/api";
import type { AudioHub } from "../../../src/hud/audio";
import { Engine, plain } from "../../../src/hud/engine";
import { makeStore, phaseOf } from "../../../src/hud/store";

type Options = NonNullable<Parameters<AtlasApi["chat"]>[1]>;
const card = { id: "s", kind: "steps", title: "T", data: { steps: [{ title: "1" }, { title: "2" }] } };

/** An engine with a fake server whose answers the test drives. */
function setup(chat: (text: string, options: Options) => Promise<unknown>) {
  const store = makeStore();
  const onRevoked = vi.fn();
  const played: (() => void)[] = [];
  const context = {
    state: "running",
    decodeAudioData: async () => ({}),
    createBufferSource: () => {
      const source = { onended: null as null | (() => void), connect() {}, stop() {}, buffer: null };
      return { ...source, start() { played.push(() => this.onended?.()); } };
    },
  };
  const audio = { unlock: () => context, voice: {}, listenTo() {} } as unknown as AudioHub;
  const api = { chat, speak: async () => new ArrayBuffer(0) } as unknown as AtlasApi;
  const engine = new Engine({ api, store, audio, onRevoked });
  return { store, engine, onRevoked, played, state: () => store.getState() };
}
const done = { sessionId: "s", messageId: "m1", text: "" };
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test("an answer streams in with its tools, memories and cards", async () => {
  const { engine, state } = setup(async (_, o) => {
    o.onEvent?.("recall", { items: [{ id: "f_1", text: "a", score: 0.9 }, { broken: 1 }] });
    o.onEvent?.("tool", { id: "t1", name: "web_search", status: "start", label: "Searching" });
    expect(phaseOf(state())).toBe("thinking");
    o.onEvent?.("tool", { id: "t1", name: "web_search", status: "ok", label: "3 results" });
    o.onEvent?.("show", card);
    o.onEvent?.("something_new", {});
    o.onDelta?.("Hello ");
    o.onDelta?.("there.");
    return done;
  });
  await engine.ask("hi");
  expect(state().turns).toMatchObject([{ question: "hi", answer: "Hello there.", state: "done", messageId: "m1" }]);
  expect(state().tools).toMatchObject([{ label: "3 results", status: "ok" }]);
  expect(state().recall?.items).toHaveLength(1);
  expect(state().cards).toHaveLength(1);
  expect(state().view).toBe("board");
  expect(phaseOf(state())).toBe("idle");
});

test("the next answer's first card replaces the old board, a plain answer keeps it", async () => {
  const { engine, state } = setup(async (text, o) => {
    if (text !== "plain") for (const id of ["1", "2"]) o.onEvent?.("show", { ...card, id: text + id });
    return done;
  });
  await engine.ask("a");
  await engine.ask("plain");
  expect(state().cards.map((c) => c.id)).toEqual(["a1", "a2"]);
  await engine.ask("b");
  expect(state().cards.map((c) => c.id)).toEqual(["b1", "b2"]);
});

test("a new question ends the old answer, and nothing late gets in", async () => {
  let late: Options = {};
  const { engine, state } = setup((text, o) => {
    if (text === "two") return Promise.resolve(done);
    late = o;
    return new Promise((_, reject) => o.signal?.addEventListener("abort", () => reject(new Error("x"))));
  });
  const one = engine.ask("one");
  await engine.ask("two");
  late.onDelta?.("late");
  late.onEvent?.("show", card);
  await one;
  expect(state().turns.map((t) => [t.state, t.answer])).toEqual([["stopped", ""], ["done", ""]]);
  expect(state().cards).toEqual([]);
  expect(state().answering).toBe(false);
});

test("a failure is shown, a tool can't spin forever, a refused token signs out", async () => {
  const { engine, state, onRevoked } = setup(async (_, o) => {
    o.onEvent?.("tool", { id: "t", name: "x", status: "start", label: "x" });
    throw new AtlasError("unauthorized", "This device isn't allowed.", 401);
  });
  await engine.ask("hi");
  expect(state().turns[0]).toMatchObject({ state: "failed", error: "This device isn't allowed." });
  expect(state().tools[0]?.status).toBe("error");
  expect(onRevoked).toHaveBeenCalled();
});

test("when it speaks, a step lights up when the voice gets there", async () => {
  const { engine, state, store, played } = setup(async (_, o) => {
    o.onEvent?.("show", card);
    o.onDelta?.("Here we go. ");
    o.onEvent?.("focus", { id: "s", item: 1 });
    o.onDelta?.("The second step. ");
    return done;
  });
  store.setState({ can: { tts: true } });
  await engine.ask("teach me", { spoken: true });
  await settle();
  expect(phaseOf(state())).toBe("speaking");
  expect(state().saying).toBe("Here we go.");
  expect(state().focus).toBeNull();
  played[0]?.();
  await settle();
  expect(state().saying).toBe("The second step.");
  expect(state().focus).toEqual({ id: "s", item: 1 });
  played[1]?.();
  await settle();
  expect(phaseOf(state())).toBe("idle");
});

test("commands are matched the way people say them", () => {
  for (const said of ["Show me your memory!", "jarvis, show me your memory", "Hey Atlas show me your memory."]) {
    expect(plain(said)).toBe("show me your memory");
  }
  expect(plain("Daddy’s home")).toBe("daddys home");
});
