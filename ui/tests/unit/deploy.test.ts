// Scenario B13: publishing the page to the server, with a pretend npm and rsync.
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

let folder: string;
const calls = () => readFileSync(join(folder, "calls.log"), "utf8").trim().split("\n");

function fake(name: string, script: string) {
  const path = join(folder, "bin", name);
  writeFileSync(path, `#!/bin/sh\necho "${name} $*" >> "${folder}/calls.log"\n${script}\n`);
  chmodSync(path, 0o755);
}
const deploy = (env = {}) =>
  spawnSync("bash", [join(folder, "ui", "deploy.sh")], {
    env: { ...process.env, PATH: `${folder}/bin:${process.env.PATH}`, ...env },
    encoding: "utf8",
  });

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "atlas-deploy-"));
  mkdirSync(join(folder, "bin"));
  mkdirSync(join(folder, "ui"));
  expect(existsSync("deploy.sh"), "ui/deploy.sh isn't written yet").toBe(true);
  copyFileSync("deploy.sh", join(folder, "ui", "deploy.sh"));
  fake("npm", "mkdir -p dist && echo page > dist/index.html");
  fake("rsync", "");
});

describe("B13 deploy.sh", () => {
  it("has no syntax errors", () => {
    execFileSync("bash", ["-n", "deploy.sh"]);
  });

  it("builds first, then copies exactly the built files", () => {
    expect(deploy().status).toBe(0);
    expect(calls()[0]).toBe("npm run build");
    expect(calls()[1]).toMatch(/^rsync .*--delete.* dist\/ abhi@abhi-home:atlas\/ui\/$/);
  });

  it("can go somewhere else", () => {
    deploy({ ATLAS_SSH: "me@mini", ATLAS_UI_PATH: "www/atlas" });
    expect(calls()[1]).toMatch(/ me@mini:www\/atlas\/$/);
  });

  it("never publishes a broken build", () => {
    fake("npm", "exit 1");
    expect(deploy().status).not.toBe(0);
    expect(calls()).toEqual(["npm run build"]);
  });
});
