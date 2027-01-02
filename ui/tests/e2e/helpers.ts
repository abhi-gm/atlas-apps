import { expect, type Page } from "@playwright/test";

export const TOKEN = "mock-token";
export const unique = (text: string) => `${text} ${Math.random().toString(36).slice(2, 8)}`;

/** Opens the page as a device that already has its token. */
export async function openChat(page: Page, path = "/chat"): Promise<void> {
  await page.addInitScript((token) => localStorage.setItem("atlas.token", token), TOKEN);
  await page.goto(path);
  await expect(page.getByTestId("composer")).toBeVisible();
}

export async function send(page: Page, text: string): Promise<void> {
  await page.getByTestId("composer").fill(text);
  await page.getByTestId("send").click();
}

export const answer = (page: Page) => page.getByTestId("message-assistant").last();

/** Replaces the chat route with a stream of our own, for things the fake server can't say. */
export async function answerWith(page: Page, text: string): Promise<void> {
  const start = { session_id: "custom", message_id: "m1", model: "x" };
  const done = { message_id: "m1", finish_reason: "stop", usage: {}, duration_ms: 1 };
  const body =
    `event: start\ndata: ${JSON.stringify(start)}\n\n` +
    `event: delta\ndata: ${JSON.stringify({ text })}\n\n` +
    `event: done\ndata: ${JSON.stringify(done)}\n\n`;
  await page.route("**/v1/chat", (route) =>
    route.fulfill({ status: 200, contentType: "text/event-stream", body }),
  );
}
