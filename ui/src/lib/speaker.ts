// Reads one answer aloud, sentence by sentence, while it's still arriving.
import { SentenceCutter } from "./sentences";

type Options = {
  context: AudioContext;
  synthesize: (text: string, signal: AbortSignal) => Promise<ArrayBuffer>;
  /** True while there's sound playing or waiting. */
  onSpeaking: (speaking: boolean) => void;
  onError: (error: unknown) => void;
  /** Where the sound goes. The speakers, unless someone wants to measure it on the way. */
  output?: AudioNode;
  /** The sentence being said now. */
  onSentence?: (text: string) => void;
};

type Line = { text: string; before: (() => void)[] };

export class Speech {
  #options: Options;
  #cutter = new SentenceCutter();
  #queue: Line[] = [];
  #marks: (() => void)[] = [];
  #next: { line: Line; sound: Promise<AudioBuffer> } | null = null;
  #source: AudioBufferSourceNode | null = null;
  #abort = new AbortController();
  #running = false;

  constructor(options: Options) {
    this.#options = options;
  }

  feed(piece: string): void {
    this.#say(this.#cutter.feed(piece));
  }

  finish(): void {
    this.#say(this.#cutter.flush());
    if (!this.#running) this.#runMarks();
  }

  /** Runs `action` when the voice gets here: just before the next words that are fed in. */
  mark(action: () => void): void {
    if (this.#abort.signal.aborted) return;
    this.#say(this.#cutter.flush());
    this.#marks.push(action);
  }

  /** Stops the sound, drops pending requests and forgets the queue, for good. */
  hush(): void {
    if (this.#abort.signal.aborted) return;
    this.#abort.abort();
    this.#queue = [];
    this.#marks = [];
    this.#next = null;
    this.#source?.stop();
    this.#options.onSpeaking(false);
  }

  #say(sentences: string[]): void {
    if (this.#abort.signal.aborted || !sentences.length) return;
    for (const text of sentences) {
      this.#queue.push({ text, before: this.#marks });
      this.#marks = [];
    }
    if (this.#running) this.#fetch();
    else void this.#run();
  }

  /** One request at a time, and never more than one sentence ahead of the sound. */
  #fetch(): void {
    if (this.#next) return;
    const line = this.#queue.shift();
    if (!line) return;
    const { context, synthesize } = this.#options;
    const sound = synthesize(line.text, this.#abort.signal).then((data) =>
      context.decodeAudioData(data),
    );
    sound.catch(() => {}); // handled when its turn comes
    this.#next = { line, sound };
  }

  async #run(): Promise<void> {
    const { signal } = this.#abort;
    this.#running = true;
    this.#options.onSpeaking(true);
    try {
      for (this.#fetch(); this.#next; this.#fetch()) {
        const { line } = this.#next;
        const sound = await this.#next.sound;
        if (signal.aborted) return;
        this.#next = null;
        this.#fetch();
        for (const action of line.before) action();
        this.#options.onSentence?.(line.text);
        await this.#play(sound);
        if (signal.aborted) return;
      }
    } catch (error) {
      if (signal.aborted) return;
      this.hush();
      this.#options.onError(error);
      return;
    }
    this.#running = false;
    this.#runMarks();
    this.#options.onSpeaking(false);
  }

  /** Marks with no words after them. */
  #runMarks(): void {
    for (const action of this.#marks.splice(0)) action();
  }

  #play(sound: AudioBuffer): Promise<void> {
    const { context, output = context.destination } = this.#options;
    return new Promise((resolve) => {
      const source = context.createBufferSource();
      source.buffer = sound;
      source.connect(output);
      source.onended = () => resolve();
      this.#source = source;
      source.start();
    });
  }
}
