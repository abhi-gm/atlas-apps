// Everything the HUD's parts share. Parts talk to each other only through this and the store.
import type { ComponentType } from "react";
import type { AtlasApi } from "../lib/api";
import type { AudioHub } from "./audio";
import type { Engine } from "./engine";
import type { HudStore } from "./store";

/** What Atlas is doing. Worked out from the state (store.ts), so it can't get stuck. */
export type Phase = "asleep" | "idle" | "listening" | "thinking" | "speaking";
/** home: the core in the middle. board: cards in the middle. memory: inside the core. */
export type View = "home" | "board" | "memory";
/** hud: laptop or monitor. wall: nobody touches it. desk: projector. phone: the light app, no 3D. */
export type Surface = "hud" | "wall" | "desk" | "phone";
export type Look = "jarvis" | "ultron";
export type Quality = "high" | "medium" | "low";

/* ---- cards: docs/api-contract.md, "Cards" ---- */
export type Source = {
  title: string;
  url: string;
  site: string;
  snippet: string;
  published_at: string | null;
};
export type Icon = "clear" | "cloud" | "rain" | "snow" | "storm" | "fog" | "night";
export type CardData = {
  sources: { query: string; items: Source[] };
  steps: { steps: { title: string; body: string }[] };
  diagram: {
    nodes: { id: string; label: string }[];
    edges: { from: string; to: string; label: string }[];
  };
  chart: {
    type: "line" | "area" | "bar";
    x_label: string;
    unit: string;
    series: { name: string; points: [number, number][] }[];
  };
  table: { columns: string[]; rows: string[][] };
  timeline: { items: { when: string; title: string; body: string }[] };
  stats: { items: { label: string; value: string; unit: string }[] };
  code: { language: string; code: string };
  quiz: { question: string; options: string[]; answer: number; why: string };
  weather: {
    city: string;
    temp_c: number;
    summary: string;
    icon: Icon;
    days: { day: string; hi_c: number; lo_c: number; icon: Icon }[];
  };
  note: { markdown: string; sources: Source[] };
};
export type Kind = keyof CardData;
export type CardOf<K extends Kind> = { id: string; kind: K; title: string; data: CardData[K] };
export type Card = { [K in Kind]: CardOf<K> }[Kind];
/** What a card's drawing gets. `compact`: a small panel or a phone. `item`: the part being talked about. */
export type CardProps<K extends Kind = Kind> = {
  card: CardOf<K>;
  compact?: boolean;
  item?: number | null;
};

/* ---- the rest of the contract ---- */
export type Memory = {
  id: string;
  kind: "fact" | "message";
  text: string;
  trust: "confirmed" | "inferred" | "quarantined";
  current: boolean;
  created_at: string;
  last_used_at: string | null;
  uses: number;
  group: number | null;
  near: string[];
};
export type MemoryMap = { points: Memory[]; groups: { id: number; label: string }[]; total: number };
export type Recalled = { id: string; text: string; score: number };
export type ToolRun = {
  id: string;
  name: string;
  label: string;
  status: "start" | "ok" | "error";
  at: number;
};
export type SystemNow = {
  host: string;
  uptime_s: number;
  cpu: { percent: number; cores: number };
  ram: { used_gb: number; total_gb: number };
  gpu: {
    name: string;
    percent: number;
    vram_used_gb: number;
    vram_total_gb: number;
    temp_c: number;
  } | null;
  disk: { used_gb: number; total_gb: number };
  net: { down_kbps: number; up_kbps: number };
  llm: { model: string; loaded: boolean; tokens_per_s: number | null };
};
export type Turn = {
  key: string;
  question: string;
  spoken: boolean;
  answer: string;
  messageId: string;
  state: "streaming" | "done" | "stopped" | "failed";
  error?: string;
};

/* ---- parts ---- */
export type HudContext = {
  store: HudStore;
  engine: Engine;
  api: AtlasApi;
  audio: AudioHub;
  surface: Surface;
};
export type Region = "top" | "left" | "right" | "bottom";
export type Panel = {
  id: string;
  region: Region;
  /** Low numbers come first. */
  order: number;
  /** Where it shows. Left out: only on "hud". */
  on?: Surface[];
  Component: ComponentType;
};
export type Command = {
  id: string;
  title: string;
  /** One key, pressed while not typing. */
  key?: string;
  /** Said or typed exactly like this (any case, no punctuation), it runs here and never reaches the model. */
  say?: string[];
  run: (hud: HudContext) => void;
};
export type Feature = {
  id: string;
  /**
   * Three.js, inside the core's own space: the core is a ball of radius 1 around 0,0,0.
   * Always `lazy(() => import("./Scene"))`, so a phone never downloads Three.js.
   */
  Scene?: ComponentType;
  panels?: Panel[];
  /** The middle of the screen while the view is "board". */
  Board?: ComponentType;
  /** Above everything, full screen, lets clicks through unless its own children don't. */
  Overlay?: ComponentType;
  /** Replaces the whole screen on a surface, for example the phone. */
  pages?: Partial<Record<Surface, ComponentType>>;
  commands?: Command[];
  /** Runs once after sign-in. Return a function that undoes it. */
  start?: (hud: HudContext) => void | (() => void);
};
