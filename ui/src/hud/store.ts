// What the HUD knows. The engine writes most of it, every part reads it.
import { createStore, useStore } from "zustand";
import { readPrivacy } from "../lib/storage";
import { useHud } from "./context";
import type {
  Card,
  Look,
  Phase,
  Quality,
  Recalled,
  Surface,
  SystemNow,
  ToolRun,
  Turn,
  View,
} from "./types";

export type HudState = {
  /* the server */
  online: boolean;
  device: string;
  model: string;
  /** Capabilities from /v1/status. Missing means no. */
  can: Record<string, boolean>;
  system: SystemNow | null;
  /** Cards that are there without asking: weather, brief, finished research. */
  ambient: Card[];
  /* the conversation */
  session: string;
  turns: Turn[];
  answering: boolean;
  listening: "no" | "opening" | "open" | "writing";
  speaking: boolean;
  /** The sentence being said now, for subtitles. */
  saying: string;
  tools: ToolRun[];
  recall: { at: number; items: Recalled[] } | null;
  /* the board */
  cards: Card[];
  /** The card part Atlas is talking about now. */
  focus: { id: string; item: number } | null;
  /* the screen */
  surface: Surface;
  view: View;
  asleep: boolean;
  privacy: boolean;
  /** Atlas also reads answers to typed questions aloud. */
  readAloud: boolean;
  look: Look;
  quality: Quality;
  /** One line to show when something is wrong, or "". */
  problem: string;
};

export const fresh = (surface: Surface = "hud"): HudState => ({
  online: true,
  device: "",
  model: "",
  can: {},
  system: null,
  ambient: [],
  session: "",
  turns: [],
  answering: false,
  listening: "no",
  speaking: false,
  saying: "",
  tools: [],
  recall: null,
  cards: [],
  focus: null,
  surface,
  view: "home",
  asleep: false,
  privacy: typeof localStorage === "undefined" ? false : readPrivacy(),
  readAloud: false,
  look: "jarvis",
  quality: "high",
  problem: "",
});

export const makeStore = (surface?: Surface) => createStore<HudState>()(() => fresh(surface));
export type HudStore = ReturnType<typeof makeStore>;

export function phaseOf(
  s: Pick<HudState, "asleep" | "listening" | "answering" | "speaking">,
): Phase {
  if (s.listening === "opening" || s.listening === "open") return "listening";
  if (s.speaking) return "speaking";
  if (s.answering || s.listening === "writing") return "thinking";
  return s.asleep ? "asleep" : "idle";
}

/** `const phase = useHudState(phaseOf)`. Pick one small thing at a time: a new object redraws forever. */
export function useHudState<T>(pick: (state: HudState) => T): T {
  return useStore(useHud().store, pick);
}
