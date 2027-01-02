// The one place that asks, listens, speaks and remembers what happened. Parts call it, never fetch a chat.
import { type AtlasApi, AtlasError } from "../lib/api";
import { record, type Recording } from "../lib/recorder";
import { Speech } from "../lib/speaker";
import { newSessionId, savePrivacy } from "../lib/storage";
import type { AudioHub } from "./audio";
import { readCard } from "./cards";
import type { HudState, HudStore } from "./store";
import type { Card, Command, HudContext, Recalled, SystemNow, ToolRun, Turn, View } from "./types";

const SYSTEM_EVERY_MS = 3_000;
const SLOW_EVERY_MS = 60_000;
const MOST_TURNS = 50;
const MOST_TOOLS = 30;
const MOST_CARDS = 12;

type Options = {
  api: AtlasApi;
  store: HudStore;
  audio: AudioHub;
  onRevoked: () => void;
};

/** "Show me your memory!" and "show me your memory" are the same thing to say. */
export const plain = (words: string): string =>
  words
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/^(hey |ok |okay )?(jarvis|atlas) /, "");

export class Engine {
  #api: AtlasApi;
  #store: HudStore;
  #audio: AudioHub;
  #onRevoked: () => void;
  #answer: AbortController | null = null;
  #speech: Speech | null = null;
  #recording: Recording | null = null;
  #endHearing: ((text: string) => void) | null = null;
  #commands: Command[] = [];
  #hud: HudContext | null = null;
  #timers: ReturnType<typeof setInterval>[] = [];

  constructor({ api, store, audio, onRevoked }: Options) {
    this.#api = api;
    this.#store = store;
    this.#audio = audio;
    this.#onRevoked = onRevoked;
    store.setState({ session: newSessionId() });
  }

  /* ---- life ---- */

  start(hud: HudContext, commands: Command[]): () => void {
    this.#hud = hud;
    this.#commands = commands;
    const slow = () => void this.refresh();
    const quick = () => {
      if (!document.hidden && this.#state.can.system) void this.#readSystem();
    };
    slow();
    this.#timers = [setInterval(slow, SLOW_EVERY_MS), setInterval(quick, SYSTEM_EVERY_MS)];
    return () => {
      this.#timers.forEach(clearInterval);
      this.stop();
      this.cancelListening();
    };
  }

  /** Asks what the server can do, and for the cards that are always there. */
  async refresh(): Promise<void> {
    try {
      const status = await this.#api.status();
      this.#set({
        online: true,
        device: status.device,
        model: status.model,
        can: status.capabilities,
        problem: status.capabilities.chat ? "" : "The language model isn't responding.",
      });
      if (status.capabilities.system) void this.#readSystem();
      if (status.capabilities.board) {
        const board = await this.#api.call<{ cards: unknown[] }>("GET", "/v1/board");
        this.#set({ ambient: board.cards.map(readCard).filter((card) => card !== null) });
      }
    } catch (error) {
      this.#set({ online: false, problem: this.explain(error) });
    }
  }

  async #readSystem(): Promise<void> {
    try {
      this.#set({ system: await this.#api.call<SystemNow>("GET", "/v1/system"), online: true });
    } catch (error) {
      this.#set({ system: null });
      this.explain(error); // signs out if the token was refused; refresh() reports the rest
    }
  }

  /** Words for an error, and back to the token page if this device was refused. */
  explain(error: unknown): string {
    if (error instanceof AtlasError) {
      if (error.status === 401) this.#onRevoked();
      return error.message;
    }
    return "Something went wrong in this page.";
  }

  /* ---- asking ---- */

  /** Runs a command if that's what was said, otherwise asks Atlas. Replaces an answer that's still coming. */
  async ask(words: string, { spoken = false } = {}): Promise<void> {
    const question = words.trim();
    if (!question) return;
    const said = plain(question);
    const command = this.#commands.find((c) => c.say?.some((phrase) => plain(phrase) === said));
    if (command && this.#hud) {
      command.run(this.#hud);
      return;
    }

    this.stop();
    const controller = new AbortController();
    this.#answer = controller;
    const mine = () => this.#answer === controller;
    const key = crypto.randomUUID();
    const turn: Turn = {
      key,
      question,
      spoken,
      answer: "",
      messageId: "",
      state: "streaming",
    };
    const change = (fields: (turn: Turn) => Partial<Turn>) =>
      this.#set({
        turns: this.#state.turns.map((t) => (t.key === key ? { ...t, ...fields(t) } : t)),
      });
    this.#set({
      asleep: false,
      answering: true,
      problem: "",
      focus: null,
      recall: null,
      turns: [...this.#state.turns, turn].slice(-MOST_TURNS),
    });

    const aloud = (spoken || this.#state.readAloud) && this.#state.can.tts === true;
    const speech = aloud ? this.#startSpeech() : null;
    let firstCard = true;
    try {
      const { messageId } = await this.#api.chat(question, {
        sessionId: this.#state.session,
        mode: aloud ? "voice" : "text",
        signal: controller.signal,
        onDelta: (piece) => {
          if (!mine()) return;
          change((t) => ({ answer: t.answer + piece }));
          speech?.feed(piece);
        },
        onEvent: (name, data) => {
          if (!mine()) return;
          if (name === "show") {
            const card = readCard(data);
            if (!card) return;
            this.#show(card, firstCard);
            firstCard = false;
          } else if (name === "focus") {
            const focus = { id: String(data.id), item: Number(data.item) };
            // Spoken: point when the voice gets there, not when the words arrive. By then the answer
            // may be complete, so what counts is that this voice is still the one talking.
            if (speech) speech.mark(() => this.#speech === speech && this.#set({ focus }));
            else this.#set({ focus });
          } else if (name === "tool") this.#tool(data);
          else if (name === "recall") this.#recall(data);
        },
      });
      if (!mine()) return;
      speech?.finish();
      change(() => ({ state: "done", messageId }));
    } catch (error) {
      if (!mine()) return;
      if (controller.signal.aborted) change(() => ({ state: "stopped" }));
      else {
        const message = this.explain(error);
        this.hush();
        change(() => ({ state: "failed", error: message }));
        this.#set({ problem: message });
      }
    }
    if (mine()) this.#finish();
  }

  #finish(): void {
    this.#answer = null;
    // A tool that never reported back must not spin forever.
    const tools = this.#state.tools.map((t) =>
      t.status === "start" ? { ...t, status: "error" as const } : t,
    );
    this.#set({ answering: false, tools });
  }

  /** Stops the answer and the voice. What was already said stays. */
  stop(): void {
    this.hush();
    if (!this.#answer) return;
    this.#answer.abort();
    this.#set({
      turns: this.#state.turns.map((t) => (t.state === "streaming" ? { ...t, state: "stopped" } : t)),
    });
    this.#finish();
  }

  newConversation(): void {
    this.stop();
    this.#set({
      session: newSessionId(),
      turns: [],
      tools: [],
      recall: null,
      cards: [],
      focus: null,
      view: "home",
      problem: "",
    });
  }

  #tool(data: Record<string, unknown>): void {
    const status = data.status === "ok" || data.status === "error" ? data.status : "start";
    const id = `${this.#state.turns.at(-1)?.key}:${String(data.id)}`;
    const label = typeof data.label === "string" ? data.label : String(data.name ?? "");
    const known = this.#state.tools.find((t) => t.id === id);
    const run: ToolRun = {
      id,
      name: String(data.name ?? ""),
      label,
      status,
      at: known?.at ?? Date.now(),
    };
    const others = this.#state.tools.filter((t) => t.id !== id);
    this.#set({ tools: [...others, run].slice(-MOST_TOOLS) });
  }

  #recall(data: Record<string, unknown>): void {
    if (!Array.isArray(data.items)) return;
    const items = data.items.filter(
      (item): item is Recalled =>
        typeof item?.id === "string" &&
        typeof item.text === "string" &&
        typeof item.score === "number",
    );
    if (items.length) this.#set({ recall: { at: Date.now(), items } });
  }

  /* ---- the board ---- */

  /** Puts a card up, or replaces the one with the same id. */
  show(card: Card): void {
    this.#show(card, false);
  }

  #show(card: Card, clearFirst: boolean): void {
    const before = clearFirst ? [] : this.#state.cards;
    const known = before.some((c) => c.id === card.id);
    const cards = known ? before.map((c) => (c.id === card.id ? card : c)) : [...before, card];
    this.#set({ cards: cards.slice(-MOST_CARDS), view: "board" });
  }

  dismiss(id: string): void {
    const cards = this.#state.cards.filter((c) => c.id !== id);
    this.#set(cards.length ? { cards } : { cards, focus: null, view: "home" });
  }

  look(view: View): void {
    this.#set({ view, asleep: false });
  }

  /* ---- hearing ---- */

  /**
   * Opens the microphone and gives back the words, or "" for silence, a cancel or a problem.
   * `until: "silence"` ends by itself. With "tap" somebody calls sendRecording().
   */
  hear({ until = "silence" as "silence" | "tap" } = {}): Promise<string> {
    const { privacy, can } = this.#state;
    if (privacy) return Promise.resolve("");
    // Before the first answer from the server nothing is known yet, and trying is better than silence.
    if (Object.keys(can).length && !can.stt) {
      this.#set({ problem: "The server can't listen yet: speech isn't set up." });
      return Promise.resolve("");
    }
    this.cancelListening();
    this.hush();
    const context = this.#audio.unlock();
    this.#set({ listening: "opening", problem: "" });
    return new Promise((resolve) => {
      const end = (text: string) => {
        if (this.#endHearing !== end) return;
        this.#endHearing = null;
        this.#recording = null;
        this.#audio.listenTo(null);
        this.#set({ listening: "no" });
        resolve(text);
      };
      this.#endHearing = end;
      this.#recording = record({
        untilSilence: until === "silence" ? context : undefined,
        onOpen: (stream) => {
          this.#audio.listenTo(stream);
          this.#set({ listening: "open" });
        },
        onDone: (audio) => {
          this.#audio.listenTo(null);
          if (!audio.size) return end("");
          this.#set({ listening: "writing" });
          this.#api.transcribe(audio).then(
            (text) => end(text.trim()),
            (error) => {
              if (this.#endHearing === end) this.#set({ problem: this.explain(error) });
              end("");
            },
          );
        },
        onError: (error) => {
          const blocked = error instanceof DOMException && error.name === "NotAllowedError";
          this.#set({
            problem: blocked
              ? "The microphone is blocked. Allow it for this site in your browser."
              : "Couldn't open the microphone.",
          });
          end("");
        },
      });
    });
  }

  /** Listens, then asks what it heard, out loud. Returns what it heard. */
  async talk(options: { until?: "silence" | "tap" } = {}): Promise<string> {
    const words = await this.hear(options);
    if (words) void this.ask(words, { spoken: true });
    return words;
  }

  sendRecording(): void {
    this.#recording?.send();
  }

  cancelListening(): void {
    this.#recording?.cancel();
    this.#endHearing?.("");
  }

  /* ---- speaking ---- */

  #startSpeech(): Speech {
    this.#audio.unlock();
    const speech = new Speech({
      context: this.#audio.unlock(),
      output: this.#audio.voice,
      synthesize: (text, signal) => this.#api.speak(text, signal),
      onSpeaking: (speaking) => {
        if (this.#speech === speech) this.#set(speaking ? { speaking } : { speaking, saying: "" });
      },
      onSentence: (saying) => {
        if (this.#speech === speech) this.#set({ saying });
      },
      onError: (error) => this.#set({ problem: this.explain(error) }),
    });
    this.#speech = speech;
    return speech;
  }

  /** Says something that isn't an answer, for example a greeting. */
  say(text: string): void {
    if (!this.#state.can.tts) return;
    this.hush();
    const speech = this.#startSpeech();
    speech.feed(text);
    speech.finish();
  }

  hush(): void {
    this.#speech?.hush();
    this.#speech = null;
    this.#set({ speaking: false, saying: "" });
  }

  /* ---- the room ---- */

  sleep(): void {
    this.stop();
    this.cancelListening();
    this.#set({ asleep: true, view: "home" });
  }

  wake(): void {
    this.#set({ asleep: false });
  }

  /** The microphone stays closed while this is on. */
  setPrivacy(on: boolean): void {
    savePrivacy(on);
    this.#set({ privacy: on });
    if (on) this.cancelListening();
  }

  get #state(): HudState {
    return this.#store.getState();
  }

  #set(fields: Partial<HudState>): void {
    this.#store.setState(fields);
  }
}
