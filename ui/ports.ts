// Every track folder gets its own ports, so six windows can run and test at the same time.
import { basename, resolve } from "node:path";

const TRACKS = ["core", "memory", "board", "wake", "panels", "reach"];
const folder = basename(resolve(import.meta.dirname, ".."));
const shift = 10 * (TRACKS.findIndex((track) => folder === `hud-${track}`) + 1);

/** `dev` and `fake` are for looking at it, `page` and `mock` are for the tests. */
export const ports = {
  dev: 5173 + shift,
  fake: 8099 + shift,
  page: 4174 + shift,
  mock: 8098 + shift,
};
