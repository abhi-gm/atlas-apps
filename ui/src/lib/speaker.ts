// Reads one answer aloud, sentence by sentence, while it's still arriving.
import { SentenceCutter } from "./sentences";

type Options = {
  context: AudioContext;
  synthesize: (text: string, signal: AbortSignal) => Promise<ArrayBuffer>;
  /** True while there's sound playing or waiting. */
  onSpeaking: (speaking: boolean) => void;
  onError: (error: unknown) => void;
};

export class Speech {
  #options: Options;
  #cutter = new SentenceCutter();
  #queue: string[] = [];
  #next: Promise<AudioBuffer> | null = null;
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
  }

  /** Stops the sound, drops pending requests and forgets the queue, for good. */
  hush(): void {
    if (this.#abort.signal.aborted) return;
    this.#abort.abort();
    this.#queue = [];
    this.#next = null;
    this.#source?.stop();
    this.#options.onSpeaking(false);
  }

  #say(sentences: string[]): void {
    if (this.#abort.signal.aborted || !sentences.length) return;
    this.#queue.push(...sentences);
    if (this.#running) this.#fetch();
    else void this.#run();
  }

  /** One request at a time, and never more than one sentence ahead of the sound. */
  #fetch(): void {
    if (this.#next) return;
    const text = this.#queue.shift();
    if (text === undefined) return;
    const { context, synthesize } = this.#options;
    this.#next = synthesize(text, this.#abort.signal).then((data) => context.decodeAudioData(data));
    this.#next.catch(() => {}); // handled when its turn comes
  }

  async #run(): Promise<void> {
    const { signal } = this.#abort;
    this.#running = true;
    this.#options.onSpeaking(true);
    try {
      for (this.#fetch(); this.#next; this.#fetch()) {
        const sound = await this.#next;
        if (signal.aborted) return;
        this.#next = null;
        this.#fetch();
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
    this.#options.onSpeaking(false);
  }

  #play(sound: AudioBuffer): Promise<void> {
    const { context } = this.#options;
    return new Promise((resolve) => {
      const source = context.createBufferSource();
      source.buffer = sound;
      source.connect(context.destination);
      source.onended = () => resolve();
      this.#source = source;
      source.start();
    });
  }
}
