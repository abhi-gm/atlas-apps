// The core: a golden ball of woven data with a heart, inside a cyan instrument.
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { AdditiveBlending, Color, type Group, ShaderMaterial, type Uniform } from "three";
import { useHud } from "../../hud/context";
import { signals } from "../../hud/scene/signals";
import { useHudState } from "../../hud/store";
import type { Quality } from "../../hud/types";
import { flatVertex, heartFragment, ringsFragment, weaveFragment, weaveVertex } from "./shaders";
import { sparks, threads, traces } from "./shape";

const AMOUNT: Record<Quality, number> = { high: 1, medium: 0.6, low: 0.3 };
const BANDS = 48;

export default function Scene() {
  const { audio, store } = useHud();
  const amount = AMOUNT[useHudState((s) => s.quality)];
  const pixel = useThree((s) => s.viewport.dpr * (s.size.height / 900));
  const rings = useRef<Group>(null);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uLevel: { value: 0 },
      uListening: { value: 0 },
      uThinking: { value: 0 },
      uSpeaking: { value: 0 },
      uAsleep: { value: 0 },
      uUltron: { value: 0 },
      uDive: { value: 0 },
      uPixel: { value: 1 },
      uLoad: { value: 0 },
      uMic: { value: 0 },
      uBands: { value: new Float32Array(BANDS) },
      uWarm: { value: new Color(1.0, 0.42, 0.05) },
      uHot: { value: new Color(1.0, 0.86, 0.55) },
      uCold: { value: new Color(0.12, 0.32, 1.0) },
      uLine: { value: new Color(0.3, 0.84, 1.0) },
      uAlert: { value: new Color(1.0, 0.2, 0.1) },
    }),
    [],
  );
  const material = useMemo(() => {
    const make = (vertexShader: string, fragmentShader: string, more: Record<string, Uniform["value"]> = {}) =>
      new ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms: { ...uniforms, ...Object.fromEntries(Object.entries(more).map(([k, value]) => [k, { value }])) },
        blending: AdditiveBlending,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      });
    const points = make(weaveVertex, weaveFragment);
    points.defines = { POINTS: 1 };
    return {
      lines: make(weaveVertex, weaveFragment),
      points,
      heart: make(flatVertex, heartFragment, { uBillboard: 1 }),
      rings: [0, 1, 2].map((uLayer) => make(flatVertex, ringsFragment, { uLayer, uBillboard: 0 })),
    };
  }, [uniforms]);
  const shape = useMemo(
    () => ({
      traces: traces(Math.round(1500 * amount)),
      threads: threads(Math.round(13 * amount) + 3, 7),
      sparks: sparks(Math.round(4200 * amount)),
    }),
    [amount],
  );
  useEffect(() => () => Object.values(shape).forEach((s) => s.dispose()), [shape]);
  useEffect(
    () => () => [material.lines, material.points, material.heart, ...material.rings].forEach((m) => m.dispose()),
    [material],
  );

  useFrame(() => {
    const s = store.getState();
    const u = uniforms;
    u.uTime.value = signals.time;
    u.uLevel.value = signals.level;
    u.uListening.value = signals.listening;
    u.uThinking.value = signals.thinking;
    u.uSpeaking.value = signals.speaking;
    u.uAsleep.value = signals.asleep;
    u.uUltron.value = signals.ultron;
    u.uDive.value = signals.dive;
    u.uPixel.value = pixel;
    u.uMic.value = signals.listening;
    u.uLoad.value += ((s.system?.gpu?.percent ?? s.system?.cpu.percent ?? 0) / 100 - u.uLoad.value) * 0.03;
    u.uLine.value.setRGB(0.3 - 0.08 * signals.ultron, 0.84 - 0.44 * signals.ultron, 1);
    audio.spectrum(signals.listening > 0.5 ? "microphone" : "voice", u.uBands.value);
    if (rings.current) {
      // Layers sit at different depths and lean a little: move the mouse and you see the space.
      rings.current.rotation.x = -0.16 + 0.05 * Math.sin(signals.time * 0.21);
      rings.current.rotation.y = 0.1 * Math.sin(signals.time * 0.17);
      rings.current.scale.setScalar(1 + 0.5 * signals.dive);
    }
  });

  return (
    <>
      <lineSegments geometry={shape.traces} material={material.lines} frustumCulled={false} />
      <lineSegments geometry={shape.threads} material={material.lines} frustumCulled={false} />
      <points geometry={shape.sparks} material={material.points} frustumCulled={false} />
      <mesh material={material.heart} frustumCulled={false}>
        <planeGeometry args={[2, 2]} />
      </mesh>
      <group ref={rings}>
        {material.rings.map((m, i) => (
          <mesh key={i} material={m} position-z={[0.12, 0, -0.18][i]} frustumCulled={false}>
            <planeGeometry args={[3.7, 3.7]} />
          </mesh>
        ))}
      </group>
    </>
  );
}
