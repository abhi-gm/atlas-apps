// One recording from the microphone. Whatever happens, every track is stopped afterwards.

import { SilenceWatch } from "./silence";

const LONGEST_MS = 60_000;
const LOOK_EVERY_MS = 50;

export type Recording = {
  /** Ends the recording and hands it over. Does nothing before the microphone is open. */
  send: () => void;
  /** Throws it away, also when the microphone hasn't opened yet. */
  cancel: () => void;
};

type Handlers = {
  onOpen: (stream: MediaStream) => void;
  onDone: (audio: Blob) => void;
  onError: (error: unknown) => void;
  /** Ends by itself after you stop talking. Hands over an empty blob if nobody said anything. */
  untilSilence?: AudioContext;
};

export function record({ onOpen, onDone, onError, untilSilence }: Handlers): Recording {
  let cancelled = false;
  let stream: MediaStream | undefined;
  let recorder: MediaRecorder | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let watch: ReturnType<typeof setInterval> | undefined;
  let spoke = true;

  const release = () => {
    clearTimeout(timer);
    clearInterval(watch);
    stream?.getTracks().forEach((track) => track.stop());
  };
  const send = () => {
    if (recorder?.state !== "recording") return;
    recorder.stop();
    release();
  };

  async function open() {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (cancelled) return release(); // the permission answer came too late
      const chunks: Blob[] = [];
      const active = new MediaRecorder(stream); // the browser picks the type
      active.ondataavailable = (event) => chunks.push(event.data);
      active.onstop = () => {
        release();
        const heard = spoke ? chunks : [];
        if (!cancelled) onDone(new Blob(heard, { type: active.mimeType || chunks[0]?.type }));
      };
      active.start();
      recorder = active;
      timer = setTimeout(send, LONGEST_MS);
      if (untilSilence) listenForTheEnd(untilSilence, stream);
      onOpen(stream);
    } catch (error) {
      release();
      if (!cancelled) onError(error);
    }
  }
  function listenForTheEnd(context: AudioContext, from: MediaStream) {
    const analyser = context.createAnalyser();
    analyser.fftSize = 2048;
    context.createMediaStreamSource(from).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    const silence = new SilenceWatch();
    watch = setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      const verdict = silence.look(samples, LOOK_EVERY_MS);
      if (verdict === "listening") return;
      spoke = verdict === "finished";
      send();
    }, LOOK_EVERY_MS);
  }
  void open();

  return {
    send,
    cancel() {
      cancelled = true;
      if (recorder?.state === "recording") recorder.stop();
      release();
    },
  };
}
