// Puts the parts on the screen. It knows where things go, never what they are.
import "@fontsource-variable/jetbrains-mono/index.css";
import "@fontsource-variable/saira/index.css";
import { type ReactNode, lazy, useEffect, useMemo, useState } from "react";
import { AtlasApi } from "../lib/api";
import { AudioHub } from "./audio";
import { baseCommands } from "./commands";
import { Context } from "./context";
import { Engine } from "./engine";
import { Guard } from "./Guard";
import "./hud.css";
import { features } from "./registry";
import { makeStore, phaseOf, useHudState } from "./store";
import type { Feature, HudContext, Region, Surface } from "./types";

const SceneHost = lazy(() => import("./scene/SceneHost"));
const REGIONS: Region[] = ["top", "left", "right", "bottom"];

type Props = {
  token: string;
  surface: Surface;
  onRevoked: () => void;
  /** Shown when nobody made a page for this surface yet. */
  otherwise: ReactNode;
};

export default function Hud({ token, surface, onRevoked, otherwise }: Props) {
  const [parts] = useState(() => features());
  const [hud] = useState<HudContext>(() => {
    const store = makeStore(surface);
    const audio = new AudioHub();
    const api = new AtlasApi(token);
    return { store, audio, api, surface, engine: new Engine({ api, store, audio, onRevoked }) };
  });
  const commands = useMemo(
    () => [...parts.flatMap((part) => part.commands ?? []), ...baseCommands],
    [parts],
  );

  useEffect(() => {
    const undo = [hud.engine.start(hud, commands)];
    for (const part of parts) {
      try {
        const end = part.start?.(hud);
        if (end) undo.push(end);
      } catch (error) {
        console.error(`The part "${part.id}" didn't start.`, error);
      }
    }
    const unlock = () => void hud.audio.unlock();
    const press = (event: KeyboardEvent) => {
      const typing = (event.target as HTMLElement).closest?.("input, textarea, [contenteditable]");
      if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
      if (typing && event.key !== "Escape") return;
      // Space on a button presses that button.
      if (event.key === " " && (event.target as HTMLElement).closest?.("button, a")) return;
      const command = commands.find((c) => c.key === event.key);
      if (!command) return;
      event.preventDefault();
      command.run(hud);
    };
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    window.addEventListener("keydown", press);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      window.removeEventListener("keydown", press);
      undo.reverse().forEach((end) => end());
      hud.audio.close();
    };
  }, [hud, parts, commands]);

  const Page = parts.find((part) => part.pages?.[surface])?.pages?.[surface];
  if (surface === "phone" && !Page) return otherwise;
  return (
    <Context value={hud}>
      <Frame surface={surface}>
        {Page ? (
          <Guard name={surface} otherwise={otherwise}>
            <Page />
          </Guard>
        ) : (
          <Screen parts={parts} surface={surface} />
        )}
      </Frame>
    </Context>
  );
}

function Frame({ surface, children }: { surface: Surface; children: ReactNode }) {
  const phase = useHudState(phaseOf);
  const view = useHudState((s) => s.view);
  const look = useHudState((s) => s.look);
  const quality = useHudState((s) => s.quality);
  const states = { "data-phase": phase, "data-view": view, "data-look": look };
  return (
    <div className="hud" data-testid="hud" data-surface={surface} data-quality={quality} {...states}>
      {children}
    </div>
  );
}

function Screen({ parts, surface }: { parts: Feature[]; surface: Surface }) {
  const panels = parts
    .flatMap((part) => part.panels ?? [])
    .filter((panel) => (panel.on ?? ["hud"]).includes(surface))
    .sort((a, b) => a.order - b.order);
  return (
    <>
      <Guard name="scene" otherwise={<div className="hud-flat-core" />}>
        <SceneHost parts={parts} />
      </Guard>
      {REGIONS.map((region) => (
        <div key={region} className={`hud-${region}`}>
          {panels
            .filter((panel) => panel.region === region)
            .map(({ id, Component }) => (
              <Guard key={id} name={id}>
                <Component />
              </Guard>
            ))}
        </div>
      ))}
      <main className="hud-board">
        {parts.map(({ id, Board }) => Board && <Guard key={id} name={`${id} board`} children={<Board />} />)}
      </main>
      {parts.map(
        ({ id, Overlay }) =>
          Overlay && (
            <div key={id} className="hud-overlay">
              <Guard name={`${id} overlay`}>
                <Overlay />
              </Guard>
            </div>
          ),
      )}
    </>
  );
}
