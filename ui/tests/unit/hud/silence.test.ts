import { expect, test } from "vitest";
import { SilenceWatch } from "../../../src/lib/silence";

const sound = (level: number) => new Float32Array(1024).fill(level);
/** [level, ms] pairs, looked at every 50 ms. Gives the verdict and when it fell. */
function listen(...parts: [number, number][]) {
  const watch = new SilenceWatch();
  let at = 0;
  for (const [level, ms] of parts) {
    for (let t = 0; t < ms; t += 50) {
      at += 50;
      const verdict = watch.look(sound(level), 50);
      if (verdict !== "listening") return { verdict, at };
    }
  }
  return { verdict: "listening", at };
}

test("finishes about a second after the last word", () => {
  const { verdict, at } = listen([0.003, 500], [0.1, 1500], [0.003, 3000]);
  expect(verdict).toBe("finished");
  expect(at).toBeGreaterThanOrEqual(2800);
  expect(at).toBeLessThanOrEqual(3100);
});
test("a breath between words doesn't end it", () => {
  expect(listen([0.1, 800], [0.003, 600], [0.1, 800]).verdict).toBe("listening");
});
test("gives up when nobody talks", () => {
  expect(listen([0.003, 9000])).toEqual({ verdict: "nobody", at: 7000 });
});
test("a fan in the room isn't a voice", () => {
  expect(listen([0.02, 9000]).verdict).toBe("nobody");
  expect(listen([0.02, 1000], [0.15, 1000], [0.02, 2000]).verdict).toBe("finished");
});
