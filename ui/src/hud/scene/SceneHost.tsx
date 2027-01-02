// The only <Canvas> of the HUD: one WebGL context, one camera, one glow for everything.
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Bloom, EffectComposer } from "@react-three/postprocessing";
import { useEffect, useRef } from "react";
import { ACESFilmicToneMapping, type Group, NoToneMapping, type PerspectiveCamera } from "three";
import { useHud } from "../context";
import { Guard } from "../Guard";
import { phaseOf, useHudState } from "../store";
import type { Feature, Quality } from "../types";
import { camera as rig, ease, signals } from "./signals";

const DPR: Record<Quality, [number, number]> = { high: [1, 2], medium: [1, 1.25], low: [0.6, 0.8] };
const STEPS: Quality[] = ["high", "medium", "low"];
const HOME_DISTANCE = 5.2;
const INSIDE_DISTANCE = 2.1;

export default function SceneHost({ parts }: { parts: Feature[] }) {
  const quality = useHudState((s) => s.quality);
  // Bridged by React itself: context works inside Canvas since fiber 9.
  return (
    <Canvas
      className="hud-scene"
      data-testid="scene"
      dpr={DPR[quality]}
      camera={{ fov: 38, near: 0.05, far: 60, position: [0, 0, HOME_DISTANCE] }}
      gl={{ antialias: false, alpha: false, powerPreference: "high-performance", stencil: false }}
      onCreated={({ gl }) => {
        gl.toneMapping = quality === "low" ? ACESFilmicToneMapping : NoToneMapping;
      }}
    >
      <color attach="background" args={["#010407"]} />
      <Signals />
      <Rig>
        {parts.map(
          ({ id, Scene }) =>
            Scene && (
              <Guard key={id} name={`${id} scene`}>
                <Scene />
              </Guard>
            ),
        )}
      </Rig>
      <Pace />
      {quality !== "low" && (
        <EffectComposer multisampling={0}>
          <Bloom mipmapBlur intensity={1.05} luminanceThreshold={0.22} luminanceSmoothing={0.5} radius={0.72} />
        </EffectComposer>
      )}
    </Canvas>
  );
}

function Signals() {
  const { store, audio } = useHud();
  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    const s = store.getState();
    const phase = phaseOf(s);
    const go = (key: keyof typeof signals, on: boolean, speed: number) => {
      signals[key] = ease(signals[key], on ? 1 : 0, speed, dt);
    };
    go("listening", phase === "listening", 7);
    go("thinking", phase === "thinking", 5);
    go("speaking", phase === "speaking", 7);
    go("asleep", phase === "asleep", phase === "asleep" ? 1.2 : 5);
    go("ultron", s.look === "ultron", 1.1);
    go("dive", s.view === "memory", 2);
    go("aside", s.view === "board", 3.2);
    const heard =
      phase === "speaking" ? audio.level("voice") : phase === "listening" ? audio.level("microphone") : 0;
    signals.level = ease(signals.level, heard, heard > signals.level ? 24 : 8, dt);
    signals.time += dt * (1 - 0.94 * signals.asleep);
  }, -100);
  return null;
}

/** Keeps the core in the middle, moves it aside for cards, and flies in for the memory. */
function Rig({ children }: { children: React.ReactNode }) {
  const group = useRef<Group>(null);
  const { surface } = useHud();
  useFrame((state, delta) => {
    const camera = state.camera as PerspectiveCamera;
    const { aside, dive } = signals;
    if (group.current) {
      // Half of what the camera sees at the core, so "aside" is a place on the screen, not in space.
      const half = Math.tan((camera.fov * Math.PI) / 360) * HOME_DISTANCE;
      const room = Math.min(1, camera.aspect / 1.2);
      const scale = (surface === "hud" ? 0.92 : 1.05) * room * (1 - 0.72 * aside);
      group.current.scale.setScalar(scale);
      group.current.position.set(
        -aside * (half * camera.aspect - 0.52 * room),
        aside * (half - 0.72 * room),
        0,
      );
    }
    if (!rig.held) {
      const sway = 0.1 * (1 - aside);
      const { pointer } = state;
      const z = HOME_DISTANCE + (INSIDE_DISTANCE - HOME_DISTANCE) * dive;
      const dt = Math.min(delta, 0.1);
      camera.position.x = ease(camera.position.x, pointer.x * sway, 3, dt);
      camera.position.y = ease(camera.position.y, pointer.y * sway, 3, dt);
      camera.position.z = z;
      camera.lookAt(0, 0, 0);
    }
  }, -90);
  return <group ref={group}>{children}</group>;
}

/** Steps the quality down when the computer can't keep up. `?quality=high` keeps it fixed. */
function Pace() {
  const { store } = useHud();
  const frameloop = useThree((s) => s.setFrameloop);
  const asleep = useHudState((s) => phaseOf(s) === "asleep");
  const invalidate = useThree((s) => s.invalidate);
  const fixed = new URLSearchParams(location.search).get("quality");

  useEffect(() => {
    if (fixed && STEPS.includes(fixed as Quality)) store.setState({ quality: fixed as Quality });
  }, [fixed, store]);

  // Asleep it needs four pictures a second, once the fade is over.
  useEffect(() => {
    if (!asleep) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const wait = setTimeout(() => {
      frameloop("demand");
      timer = setInterval(() => invalidate(), 250);
    }, 4_000);
    return () => {
      clearTimeout(wait);
      clearInterval(timer);
      frameloop("always");
    };
  }, [asleep, frameloop, invalidate]);

  const seen = useRef({ frames: 0, seconds: 0 });
  useFrame((_, delta) => {
    if (fixed || asleep || delta > 0.5) return; // a hidden tab is not a slow one
    const s = seen.current;
    s.frames++;
    s.seconds += delta;
    if (s.seconds < 3) return;
    const fps = s.frames / s.seconds;
    seen.current = { frames: 0, seconds: 0 };
    if (fps >= 40) return;
    const next = STEPS[STEPS.indexOf(store.getState().quality) + 1];
    if (next) store.setState({ quality: next });
  });
  return null;
}
