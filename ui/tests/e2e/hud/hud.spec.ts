// The frame the six parts live in. If one of these breaks, every part breaks.
import { expect, test } from "@playwright/test";
import { ask, hud, openHud, phase, view } from "./helpers";

test.skip(({ isMobile }) => isMobile, "the HUD is for big screens");
test.use({
  launchOptions: {
    args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
  },
});

test("opens under the real security policy without a complaint", async ({ page }) => {
  const problems: string[] = [];
  page.on("console", (message) => message.type() === "error" && problems.push(message.text()));
  page.on("pageerror", (error) => problems.push(error.message));
  await openHud(page);
  await phase(page, "idle");
  await expect(page.getByTestId("scene").locator("canvas")).toBeVisible();
  await page.waitForTimeout(800);
  expect(problems).toEqual([]);
});

test("a big screen opens the HUD, /chat stays the chat", async ({ page }) => {
  await openHud(page, "/");
  await page.goto("/chat");
  await expect(page.getByTestId("composer")).toBeVisible();
});

test("a search puts its card on the board, Escape clears the screen", async ({ page }) => {
  await openHud(page);
  await ask(page, "/search first search engine");
  await expect(page.getByTestId("card").first()).toHaveAttribute("data-kind", "sources");
  await view(page, "board");
  await phase(page, "idle");
  await page.keyboard.press("Escape");
  await view(page, "home");
});

test("broken cards are left out", async ({ page }) => {
  await openHud(page);
  await ask(page, "/badcards");
  await phase(page, "thinking");
  await phase(page, "idle");
  for (const card of await page.getByTestId("card").all()) {
    await expect(card).not.toHaveAttribute("data-kind", /hologram|undefined/);
  }
});

test("a command runs here and never reaches the model", async ({ page }) => {
  let asked = 0;
  await page.route("**/v1/chat", (route) => {
    asked++;
    return route.continue();
  });
  await openHud(page);
  await ask(page, "Jarvis, show me your memory!");
  await view(page, "memory");
  expect(asked).toBe(0);
});

test("talking: listens, writes it down, answers out loud", async ({ page }) => {
  await openHud(page);
  await page.keyboard.press("Space");
  await phase(page, "listening");
  await page.waitForTimeout(600);
  await page.keyboard.press("Space");
  await phase(page, "speaking");
});

test("privacy mode keeps the microphone closed", async ({ page }) => {
  await openHud(page);
  await page.keyboard.press("p");
  await page.keyboard.press("Space");
  await page.waitForTimeout(300);
  await phase(page, "idle");
});

test("a refused token goes back to the sign-in page", async ({ page }) => {
  await page.route("**/v1/status", (route) =>
    route.fulfill({ status: 401, json: { error: { code: "unauthorized", message: "No." } } }),
  );
  await page.addInitScript(() => localStorage.setItem("atlas.token", "old"));
  await page.goto("/hud");
  await expect.poll(() => page.evaluate(() => localStorage.getItem("atlas.token"))).toBeNull();
  await expect(hud(page)).toBeHidden();
});
