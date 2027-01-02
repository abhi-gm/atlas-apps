// Finds every part by itself. Adding a folder in features/ is enough; there is no list to edit.
import type { ComponentType } from "react";
import type { CardProps, Feature, Kind } from "./types";

const files = import.meta.glob<{ default: Feature }>("../features/*/feature.tsx", { eager: true });
const drawings = import.meta.glob<{ default: ComponentType<CardProps> }>(
  "../features/board/cards/*.tsx",
  { eager: true },
);

/** `?only=core,panels` shows just those parts, to look at your own work without the others. */
export function features(only = new URLSearchParams(location.search).get("only")): Feature[] {
  const all = Object.values(files).map((file) => file.default);
  const wanted = only?.split(",");
  return wanted ? all.filter((feature) => wanted.includes(feature.id)) : all;
}

/** The drawing for a kind of card: features/board/cards/<kind>.tsx, if somebody made it. */
export function drawingFor(kind: Kind): ComponentType<CardProps> | undefined {
  return drawings[`../features/board/cards/${kind}.tsx`]?.default;
}
