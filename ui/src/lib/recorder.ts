// One recording from the microphone. Whatever happens, every track is stopped afterwards.

const LONGEST_MS = 60_000;

export type Recording = {
  /** Ends the recording and hands it over. Does nothing before the microphone is open. */
  send: () => void;
  /** Throws it away, also when the microphone hasn't opened yet. */
  cancel: () => void;
};

type Handlers = {
  onOpen: () => void;
  onDone: (audio: Blob) => void;
  onError: (error: unknown) => void;
};

export function record({ onOpen, onDone, onError }: Handlers): Recording {
  let cancelled = false;
  let stream: MediaStream | undefined;
  let recorder: MediaRecorder | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const release = () => {
    clearTimeout(timer);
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
        if (!cancelled) onDone(new Blob(chunks, { type: active.mimeType || chunks[0]?.type }));
      };
      active.start();
      recorder = active;
      timer = setTimeout(send, LONGEST_MS);
      onOpen();
    } catch (error) {
      release();
      if (!cancelled) onError(error);
    }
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
