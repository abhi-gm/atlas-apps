// The one AudioContext of the HUD: the voice, the microphone's level and the sounds all pass here.

export class AudioHub {
  #context: AudioContext | null = null;
  #voice: AnalyserNode | null = null;
  #effects: GainNode | null = null;
  #microphone: AnalyserNode | null = null;
  #samples = new Float32Array(1024);
  #bins = new Uint8Array(512);

  /** Call inside a click or key press when you can: that's what lets a browser make sound. */
  unlock(): AudioContext {
    if (!this.#context) {
      this.#context = new AudioContext();
      this.#voice = this.#context.createAnalyser();
      this.#voice.fftSize = 1024;
      this.#voice.smoothingTimeConstant = 0.7;
      this.#voice.connect(this.#context.destination);
      this.#effects = this.#context.createGain();
      this.#effects.gain.value = 0.5;
      this.#effects.connect(this.#context.destination);
    }
    if (this.#context.state !== "running") this.#context.resume().catch(() => {});
    return this.#context;
  }

  /** False until the browser allows sound. */
  get audible(): boolean {
    return this.#context?.state === "running";
  }

  /** Connect the voice to this. */
  get voice(): AudioNode {
    this.unlock();
    return this.#voice as AnalyserNode;
  }

  /** Connect interface sounds to this. */
  get effects(): GainNode {
    this.unlock();
    return this.#effects as GainNode;
  }

  /** Measures an open microphone. Pass null when it closes. Nothing is played or kept. */
  listenTo(stream: MediaStream | null): void {
    this.#microphone?.disconnect();
    this.#microphone = null;
    if (!stream) return;
    const context = this.unlock();
    this.#microphone = context.createAnalyser();
    this.#microphone.fftSize = 1024;
    context.createMediaStreamSource(stream).connect(this.#microphone);
  }

  /** How loud it is right now, 0 to 1. Cheap enough for every frame. */
  level(source: "voice" | "microphone"): number {
    const analyser = source === "voice" ? this.#voice : this.#microphone;
    if (!analyser) return 0;
    analyser.getFloatTimeDomainData(this.#samples);
    let sum = 0;
    for (const sample of this.#samples) sum += sample * sample;
    return Math.min(1, Math.sqrt(sum / this.#samples.length) * 5);
  }

  /** Fills `into` with the loudness per pitch, low to high, 0 to 1. */
  spectrum(source: "voice" | "microphone", into: Float32Array): void {
    const analyser = source === "voice" ? this.#voice : this.#microphone;
    if (!analyser) {
      into.fill(0);
      return;
    }
    analyser.getByteFrequencyData(this.#bins);
    // Speech lives in the lower third, so that's the part that gets spread out.
    const used = this.#bins.length / 3;
    for (let i = 0; i < into.length; i++) {
      into[i] = (this.#bins[Math.floor((i / into.length) * used)] ?? 0) / 255;
    }
  }

  close(): void {
    this.listenTo(null);
    this.#context?.close().catch(() => {});
    this.#context = null;
  }
}
