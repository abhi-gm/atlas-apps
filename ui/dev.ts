// npm run hud: the fake Atlas and the page together. Ctrl+C stops both.
import { spawn } from "node:child_process";
import { ports } from "./ports.ts";

const memories = process.env.MEMORIES ?? "600";
const fake = process.env.ATLAS_URL ?? `http://127.0.0.1:${ports.fake}`;
const run = (command: string, args: string[]) =>
  spawn(command, args, { stdio: "inherit", env: { ...process.env, ATLAS_URL: fake } });

const children = [run("npx", ["vite"])];
if (!process.env.ATLAS_URL) {
  const mock = ["../mock/atlas_mock.py", "--quiet", "--port", `${ports.fake}`];
  children.push(run("python3", [...mock, "--memories", memories]));
  console.log(`\n  HUD   http://127.0.0.1:${ports.dev}/hud\n  Token mock-token (the fake server)\n`);
}
const stop = () => children.forEach((child) => child.kill());
for (const child of children) child.on("exit", stop);
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
