// Takes a picture of the HUD, so Claude Code can see its own work. Needs `npm run hud` in the background.
//
//   npm run look -- "/hud?only=core" home.png
//   npm run look -- /hud search.png ask:"/search mars" wait:4000
//   npm run look -- /hud memory.png key:m wait:3000 size:1920x1080
//
// Steps run in order: ask:<words>  key:<key>  click:<css>  wait:<ms>  size:<w>x<h>  shot:<file>
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { chromium } from "@playwright/test";
import { ports } from "./ports.ts";

const [path = "/hud", file = "hud.png", ...steps] = process.argv.slice(2);
const base = process.env.LOOK_AT ?? `http://127.0.0.1:${ports.dev}`;
const size = steps.find((step) => step.startsWith("size:"))?.slice(5) ?? "1600x900";
const [width = 1600, height = 900] = size.split("x").map(Number);

const browser = await chromium.launch({
  channel: process.env.CHANNEL, // CHANNEL=chrome uses your own Chrome
  args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({ viewport: { width, height } });
page.on("console", (message) => {
  if (message.type() === "error" || message.type() === "warning") console.log(`[${message.type()}] ${message.text()}`);
});
page.on("pageerror", (error) => console.log(`[broken] ${error.message}`));
await page.addInitScript(() => localStorage.setItem("atlas.token", "mock-token"));
// The quality stays fixed: a computer without a graphics card would step it down.
await page.goto(`${base}${path}${path.includes("?") ? "&" : "?"}quality=high`);
await page.waitForTimeout(2500);

const shoot = async (name: string) => {
  const out = resolve("shots", name);
  mkdirSync(dirname(out), { recursive: true });
  await page.screenshot({ path: out });
  console.log(`saved ${out}`);
};
for (const step of steps) {
  const at = step.indexOf(":");
  const [what, value] = [step.slice(0, at), step.slice(at + 1)];
  if (what === "ask") {
    await page.getByTestId("ask").fill(value);
    await page.keyboard.press("Enter");
  } else if (what === "key") await page.keyboard.press(value);
  else if (what === "click") await page.click(value);
  else if (what === "wait") await page.waitForTimeout(Number(value));
  else if (what === "shot") await shoot(value);
}
await shoot(file);
await browser.close();
