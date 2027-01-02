import { createContext, useContext } from "react";
import type { HudContext } from "./types";

export const Context = createContext<HudContext | null>(null);

/** The engine, the store, the API and the sound, from any part. Works inside the 3D scene too. */
export function useHud(): HudContext {
  const hud = useContext(Context);
  if (!hud) throw new Error("useHud() only works inside the HUD");
  return hud;
}
