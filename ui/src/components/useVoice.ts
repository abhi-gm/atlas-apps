// The microphone and the voice, for one open chat page.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { AtlasApi } from "../lib/api";
import { record, type Recording } from "../lib/recorder";
import { Speech } from "../lib/speaker";

export type Phase = "idle" | "opening" | "recording" | "transcribing";

const NOTHING_HEARD = "I didn't hear anything.";

function microphoneProblem(error: unknown): string {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "The microphone is blocked. Allow it for this site in your browser's settings, then tap Talk again.";
  }
  if (name === "NotFoundError") return "No microphone was found on this device.";
  return "Couldn't open the microphone.";
}

export function useVoice(
  api: AtlasApi,
  explain: (error: unknown) => string,
  onHeard: (text: string) => void,
) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [speaking, setSpeaking] = useState(false);
  const [problem, setProblem] = useState("");
  const recording = useRef<Recording | null>(null);
  const transcribing = useRef<AbortController | null>(null);
  const speech = useRef<Speech | null>(null);
  const audio = useRef<AudioContext | null>(null);
  const heard = useRef(onHeard);
  useLayoutEffect(() => {
    heard.current = onHeard;
  });

  /** Call inside a tap, before any await: otherwise Safari stays silent. */
  const unlock = useCallback(() => {
    audio.current ??= new AudioContext();
    if (audio.current.state !== "running") audio.current.resume().catch(() => {});
  }, []);

  const hush = useCallback(() => {
    speech.current?.hush();
    speech.current = null;
    setSpeaking(false);
  }, []);

  /** Closes the microphone, drops the upload and stops the voice. */
  const stop = useCallback(() => {
    recording.current?.cancel();
    recording.current = null;
    transcribing.current?.abort();
    transcribing.current = null;
    hush();
    setPhase("idle");
    setProblem("");
  }, [hush]);

  async function transcribe(blob: Blob) {
    recording.current = null;
    if (!blob.size) {
      setPhase("idle");
      setProblem(NOTHING_HEARD);
      return;
    }
    const controller = new AbortController();
    transcribing.current = controller;
    setPhase("transcribing");
    let text = "";
    let failure = "";
    try {
      text = (await api.transcribe(blob, controller.signal)).trim();
      if (!text) failure = NOTHING_HEARD;
    } catch (error) {
      if (!controller.signal.aborted) failure = explain(error);
    }
    if (controller.signal.aborted) return;
    transcribing.current = null;
    setPhase("idle");
    setProblem(failure);
    if (text) heard.current(text);
  }

  /** The mic button: stops the voice, then sends the recording or starts one. */
  function tap(answering: boolean) {
    hush();
    setProblem("");
    unlock();
    if (recording.current) return recording.current.send();
    if (answering || transcribing.current) return;
    setPhase("opening");
    recording.current = record({
      onOpen: () => setPhase("recording"),
      onDone: (blob) => void transcribe(blob),
      onError: (error) => {
        recording.current = null;
        setPhase("idle");
        setProblem(microphoneProblem(error));
      },
    });
  }

  /** A fresh voice for a new answer. Needs an earlier unlock(). */
  const startSpeech = useCallback(() => {
    hush();
    if (!audio.current) return undefined;
    speech.current = new Speech({
      context: audio.current,
      synthesize: (text, signal) => api.speak(text, signal),
      onSpeaking: setSpeaking,
      onError: (error) => {
        explain(error); // signs out if the token was refused
        setProblem("Couldn't speak the answer.");
      },
    });
    return speech.current;
  }, [api, explain, hush]);

  useEffect(() => {
    window.addEventListener("pagehide", stop);
    return () => {
      window.removeEventListener("pagehide", stop);
      stop();
      audio.current?.close().catch(() => {});
      audio.current = null;
    };
  }, [stop]);

  const clearProblem = useCallback(() => setProblem(""), []);

  return { phase, speaking, problem, clearProblem, tap, stop, hush, unlock, startSpeech };
}
