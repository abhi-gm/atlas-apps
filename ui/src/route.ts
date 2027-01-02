import type { Surface } from "./hud/types";

const SURFACES: readonly string[] = ["hud", "wall", "desk", "phone"] satisfies Surface[];

/** Which page an address opens. Plain "/" is the HUD on a big screen and the light app on a phone. */
export function pageFor(path: string, small: boolean): Surface | "chat" {
  const name = path.split("/")[1] ?? "";
  if (SURFACES.includes(name)) return name as Surface;
  if (name === "") return small ? "phone" : "hud";
  return "chat";
}
