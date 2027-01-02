// Scenarios B4 to B11. The numbers match the table in tracks/trackB/TRACK.md.
import { expect, test } from "@playwright/test";
import { answer, openChat, send, TOKEN, unique } from "./helpers";

test.describe("B4 the token", () => {
  test("asks for it once and remembers it", async ({ page }) => {
    await page.goto("/chat");
    await expect(page.getByTestId("composer")).toHaveCount(0);
    await expect(page.getByTestId("token-input")).toHaveAttribute("type", "password");
    await page.getByTestId("token-input").fill(`  ${TOKEN}\n`);
    await page.getByTestId("token-save").click();
    await expect(page.getByTestId("composer")).toBeVisible();
    await page.reload();
    await expect(page.getByTestId("composer")).toBeVisible();
  });

  test("a wrong token is refused and not kept", async ({ page }) => {
    await page.goto("/chat");
    await page.getByTestId("token-input").fill("wrong");
    await page.getByTestId("token-save").click();
    await expect(page.getByRole("alert")).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("atlas.token"))).toBeNull();
  });

  test("a revoked token brings the question back", async ({ page }) => {
    await openChat(page);
    await page.route("**/v1/chat", (route) =>
      route.fulfill({
        status: 401,
        json: { error: { code: "unauthorized", message: "No.", request_id: "x" } },
      }),
    );
    await send(page, "hello");
    await expect(page.getByTestId("token-input")).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("atlas.token"))).toBeNull();
  });

  test("signing out forgets everything on this device", async ({ page }) => {
    await page.goto("/chat");
    await page.getByTestId("token-input").fill(TOKEN);
    await page.getByTestId("token-save").click();
    await page.getByTestId("sign-out").click();
    await expect(page.getByTestId("token-input")).toBeVisible();
    expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
  });
});

test.describe("B5 a conversation", () => {
  test("shows your message at once and streams the answer", async ({ page }) => {
    await openChat(page);
    await send(page, "/long");
    await expect(page.getByTestId("message-user").last()).toHaveText("/long");
    await expect(page.getByTestId("composer")).toHaveValue("");
    await expect(answer(page)).toContainText("This answer keeps going");
    const early = (await answer(page).innerText()).length;
    await expect(page.getByTestId("stop"), "it is still answering").toBeVisible();
    await expect(page.getByTestId("send")).toBeVisible();
    expect((await answer(page).innerText()).length).toBeGreaterThan(early);
  });

  test("Enter sends, Shift+Enter makes a new line", async ({ page }) => {
    await openChat(page);
    const box = page.getByTestId("composer");
    await box.click();
    await page.keyboard.type("one");
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type("two");
    await expect(box).toHaveValue("one\ntwo");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("message-user")).toHaveText("one\ntwo");
  });

  test("empty messages can't be sent", async ({ page }) => {
    await openChat(page);
    await expect(page.getByTestId("send")).toBeDisabled();
    await page.getByTestId("composer").fill("   ");
    await expect(page.getByTestId("send")).toBeDisabled();
    await page.getByTestId("composer").press("Enter");
    await expect(page.getByTestId("message-user")).toHaveCount(0);
  });

  test("the slow case shows that it's thinking", async ({ page }) => {
    await openChat(page);
    await send(page, "/slow");
    await expect(page.getByTestId("thinking")).toBeVisible();
    await expect(answer(page)).toContainText("Sorry for the wait.");
    await expect(page.getByTestId("thinking")).toHaveCount(0);
  });

  test("shows who you're talking to", async ({ page }) => {
    await openChat(page);
    await expect(page.getByTestId("status")).toContainText("mock-model");
  });
});

test("B6 Stop keeps what was said and lets you go on", async ({ page }) => {
  await openChat(page);
  await send(page, "/long");
  await expect(answer(page)).toContainText("This answer");
  await page.getByTestId("stop").click();
  await expect(page.getByTestId("send")).toBeVisible();
  const kept = await answer(page).innerText();
  expect(kept).toContain("This answer");
  await expect(page.getByTestId("message-error")).toHaveCount(0);
  await send(page, "next question");
  await expect(answer(page)).toContainText("next question");
});

test.describe("B7 when things go wrong", () => {
  test("a broken answer keeps its text and offers Retry", async ({ page }) => {
    await openChat(page);
    await send(page, "/error");
    await expect(page.getByTestId("message-error")).toContainText("isn't responding");
    await expect(answer(page)).toContainText("I was about to say");
    await page.getByTestId("retry").click();
    await expect(page.getByTestId("message-user"), "Retry doesn't repeat your message").toHaveCount(1);
    await expect(page.getByTestId("message-error")).toBeVisible();
  });

  test("a lost connection is an error too", async ({ page }) => {
    await openChat(page);
    await send(page, "/drop");
    await expect(page.getByTestId("message-error")).toBeVisible();
    await expect(page.getByTestId("send")).toBeVisible();
  });

  test("too many requests", async ({ page }) => {
    await openChat(page);
    await send(page, "/ratelimit");
    await expect(page.getByTestId("message-error")).toBeVisible();
  });

  test("when Atlas can't be reached it mentions Tailscale", async ({ page }) => {
    await openChat(page);
    await page.route("**/v1/**", (route) => route.abort());
    await send(page, "hello");
    await expect(page.getByTestId("message-error")).toContainText("Tailscale");
    await expect(page.getByTestId("composer"), "being offline must not sign you out").toBeVisible();
    await page.unroute("**/v1/**");
    await page.getByTestId("retry").click();
    await expect(answer(page)).toContainText("hello");
  });

  test("opening the page while Atlas is off", async ({ page }) => {
    await page.addInitScript((token) => localStorage.setItem("atlas.token", token), TOKEN);
    await page.route("**/v1/**", (route) => route.abort());
    await page.goto("/chat");
    await expect(page.getByTestId("status")).toContainText(/tailscale/i);
    await expect(page.getByTestId("token-input")).toHaveCount(0);
  });
});

test("B8 events from a newer server are ignored", async ({ page }) => {
  await openChat(page);
  await send(page, "/unknown-event");
  await expect(answer(page)).toHaveText("Before. After.");
  await expect(page.getByTestId("message-error")).toHaveCount(0);
});

test.describe("B9 earlier conversations", () => {
  const openList = async (page: import("@playwright/test").Page) => {
    const toggle = page.getByTestId("toggle-chats");
    if (await toggle.isVisible()) await toggle.click();
  };

  test("reloading keeps the conversation", async ({ page }) => {
    await openChat(page);
    const text = unique("remember me");
    await send(page, text);
    await expect(answer(page)).toContainText("running normally");
    await page.reload();
    await expect(page.getByTestId("message-user")).toHaveText(text);
    await expect(answer(page)).toContainText("running normally");
  });

  test("start a new one, go back, delete", async ({ page }) => {
    await openChat(page);
    const first = unique("first");
    await send(page, first);
    await expect(answer(page)).toContainText("running normally");

    await openList(page);
    await page.getByTestId("new-chat").click();
    await expect(page.getByTestId("message-user")).toHaveCount(0);
    await send(page, unique("second"));
    await expect(answer(page)).toContainText("running normally");

    await openList(page);
    await page.getByTestId("chat-item").filter({ hasText: first }).click();
    await expect(page.getByTestId("message-user")).toHaveText(first);

    await openList(page);
    const row = page.getByTestId("chat-row").filter({ hasText: first });
    await row.getByTestId("delete-chat").click();
    await expect(page.getByTestId("chat-row").filter({ hasText: first }), "ask first").toHaveCount(1);
    await row.getByTestId("confirm-delete").click();
    await expect(page.getByTestId("chat-row").filter({ hasText: first })).toHaveCount(0);
    await expect(page.getByTestId("message-user"), "it was the open one").toHaveCount(0);
  });

  test("switching away during an answer doesn't mix them up", async ({ page }) => {
    await openChat(page);
    await send(page, "/long");
    await expect(answer(page)).toContainText("This answer");
    await openList(page);
    await page.getByTestId("new-chat").click();
    await send(page, "a calm question");
    await expect(answer(page)).toContainText("running normally");
    await expect(page.getByTestId("message-assistant")).toHaveCount(1);
    await expect(page.locator("body")).not.toContainText("This answer keeps going");
  });
});

test.describe("B10 on any screen", () => {
  test("nothing sticks out and the message box stays in view", async ({ page }) => {
    await openChat(page);
    await send(page, "x".repeat(400));
    await expect(answer(page)).toContainText("running normally");
    for (let i = 0; i < 4; i++) {
      await send(page, "/markdown");
      await expect(page.getByTestId("send")).toBeVisible();
    }
    const wider = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(wider).toBeLessThanOrEqual(0);
    await expect(page.getByTestId("composer")).toBeInViewport();
    await expect(answer(page).locator("p, li, pre").last()).toBeInViewport();
  });

  test("scrolling up to read isn't interrupted", async ({ page }) => {
    await openChat(page);
    for (let i = 0; i < 4; i++) {
      await send(page, "/markdown");
      await expect(page.getByTestId("send")).toBeVisible();
    }
    await send(page, "/long");
    await expect(answer(page)).toContainText("This answer");
    const list = page.getByTestId("messages");
    await list.evaluate((el) => (el.scrollTop = 0));
    await expect(answer(page)).toContainText("stop button. This answer keeps going so you can test the stop button. This");
    expect(await list.evaluate((el) => el.scrollTop)).toBeLessThan(5);
  });

  test("text is big enough that an iPhone doesn't zoom in", async ({ page }) => {
    await openChat(page);
    const size = await page
      .getByTestId("composer")
      .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(size).toBeGreaterThanOrEqual(16);
  });

  test("can be added to the home screen", async ({ page, request }) => {
    await page.goto("/chat");
    const href = await page.locator('link[rel="manifest"]').getAttribute("href");
    const manifest = await (await request.get(href ?? "/missing")).json();
    expect(manifest).toMatchObject({ name: "Atlas", display: "standalone" });
    expect(manifest.icons.length).toBeGreaterThan(0);
  });

  test("works without a mouse and has labels", async ({ page }) => {
    await openChat(page);
    await expect(page.getByTestId("composer")).toHaveAccessibleName(/.+/);
    await page.getByTestId("composer").fill("hello");
    for (const id of ["send", "sign-out"]) {
      await expect(page.getByTestId(id)).toHaveAccessibleName(/.+/);
    }
    await expect(page.getByTestId("messages")).toHaveAttribute("aria-live", "polite");
  });
});
