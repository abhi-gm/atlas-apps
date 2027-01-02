// Notices when somebody has finished talking. Numbers only, so it can be tested without a microphone.

const SPEECH_OVER_FLOOR = 3; // times louder than the room
const QUIETEST_SPEECH = 0.008; // a very quiet room must not make a whisper of noise count
const STARTS_AFTER_MS = 120;
const ENDS_AFTER_MS = 900;
const GIVE_UP_MS = 7_000;

export type Verdict = "listening" | "finished" | "nobody";

export class SilenceWatch {
  #floor = 0.01;
  #loud = 0;
  #quiet = 0;
  #total = 0;
  #started = false;

  /** `samples` are the last few moments of sound, `ms` how long ago it was called before. */
  look(samples: Float32Array, ms: number): Verdict {
    let sum = 0;
    for (const sample of samples) sum += sample * sample;
    const level = Math.sqrt(sum / samples.length);
    this.#total += ms;
    const talking = level > Math.max(QUIETEST_SPEECH, this.#floor * SPEECH_OVER_FLOOR);
    if (talking) {
      this.#loud += ms;
      this.#quiet = 0;
      if (this.#loud >= STARTS_AFTER_MS) this.#started = true;
    } else {
      // Learns the room while nobody talks: quickly when it gets quieter, slowly when louder.
      this.#floor += (level - this.#floor) * (level < this.#floor ? 0.5 : 0.05);
      this.#quiet += ms;
      this.#loud = 0;
    }
    if (this.#started && this.#quiet >= ENDS_AFTER_MS) return "finished";
    if (!this.#started && this.#total >= GIVE_UP_MS) return "nobody";
    return "listening";
  }
}
