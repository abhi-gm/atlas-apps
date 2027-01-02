import { expect, type Page } from "@playwright/test";
import { TOKEN } from "../helpers";

/** Opens the HUD as a device that already has its token. `only` leaves the other parts out. */
export async function openHud(page: Page, path = "/hud", only = ""): Promise<void> {
  await page.addInitScript((token) => localStorage.setItem("atlas.token", token), TOKEN);
  await page.goto(`${path}?quality=low${only && `&only=${only}`}`);
  await expect(hud(page)).toBeVisible();
}

export const hud = (page: Page) => page.getByTestId("hud");
export const phase = (page: Page, is: string) => expect(hud(page)).toHaveAttribute("data-phase", is);
export const view = (page: Page, is: string) => expect(hud(page)).toHaveAttribute("data-view", is);

/** Asks through the command line of the panels part. */
export async function ask(page: Page, words: string): Promise<void> {
  const line = page.getByTestId("ask");
  await line.fill(words);
  await line.press("Enter");
}
