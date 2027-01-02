// Scenarios T3 to T11. The numbers match the table in tracks/talk/TRACK.md.
// Chromium plays a fake microphone, and the fake Atlas server "hears" the same words every time.
import { expect, test, type Page } from "@playwright/test";
import { answer, answerWith, openChat, send } from "./helpers";

const HEARD = "how is the server doing";

test.use({
  permissions: ["microphone"],
  launchOptions: {
    args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
  },
});

/** Remembers every microphone the page opens, so a test can see that it was closed again. */
async function watchMicrophone(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const tracks: MediaStreamTrack[] = [];
    (window as unknown as { micTracks: MediaStreamTrack[] }).micTracks = tracks;
    const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const stream = await open(constraints);
      tracks.push(...stream.getTracks());
      return stream;
    };
  });
}

const openMicrophones = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { micTracks: MediaStreamTrack[] }).micTracks
      .map((track) => track.readyState)
      .filter((state) => state !== "ended"),
  );

const timesOpened = (page: Page) =>
  page.evaluate(() => (window as unknown as { micTracks: unknown[] }).micTracks.length);

function requests(page: Page, path: string) {
  const seen: { body: string }[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === path) seen.push({ body: request.postData() ?? "" });
  });
  return seen;
}

async function record(page: Page): Promise<void> {
  await page.getByTestId("mic").click();
  await expect(page.getByTestId("recording")).toBeVisible();
  await page.waitForTimeout(300);
}

async function talk(page: Page): Promise<void> {
  await record(page);
  await page.getByTestId("mic").click();
}

const serverWithoutVoice = (page: Page) =>
  page.route("**/v1/status", (route) =>
    route.fulfill({
      json: {
        status: "ok",
        device: "mock",
        model: "mock-model",
        capabilities: { chat: true, stt: false, tts: false },
      },
    }),
  );

test.describe("T3 the button", () => {
  test("is there when the server can hear", async ({ page }) => {
    await openChat(page);
    await expect(page.getByTestId("mic")).toBeVisible();
    await expect(page.getByTestId("mic")).toHaveAccessibleName(/talk/i);
  });

  test("is not there when voice is off on the server", async ({ page }) => {
    await serverWithoutVoice(page);
    await openChat(page);
    await expect(page.getByTestId("status")).toContainText("mock-model");
    await expect(page.getByTestId("mic")).toHaveCount(0);
    await expect(page.getByTestId("composer")).toBeVisible();
  });

  test("the microphone is not touched until you tap", async ({ page }) => {
    await watchMicrophone(page);
    await openChat(page);
    await expect(page.getByTestId("mic")).toBeVisible();
    expect(await timesOpened(page)).toBe(0);
  });
});

test.describe("T4 talking", () => {
  test("tap, speak, tap: your words and the answer appear", async ({ page }) => {
    const heard = requests(page, "/v1/voice/stt");
    const chats = requests(page, "/v1/chat");
    await openChat(page);
    await talk(page);
    await expect(page.getByTestId("message-user").last()).toHaveText(HEARD);
    await expect(answer(page)).toContainText(`You said: ${HEARD}`);
    await expect(page.getByTestId("recording")).toHaveCount(0);
    expect(heard).toHaveLength(1);
    expect(JSON.parse(chats[0]!.body).mode).toBe("voice");
  });

  test("T5 the microphone is released as soon as you stop", async ({ page }) => {
    await watchMicrophone(page);
    await openChat(page);
    await record(page);
    expect(await openMicrophones(page)).not.toEqual([]);
    await page.getByTestId("mic").click();
    await expect.poll(() => openMicrophones(page)).toEqual([]);
  });

  test("cancel throws the recording away", async ({ page }) => {
    await watchMicrophone(page);
    const heard = requests(page, "/v1/voice/stt");
    await openChat(page);
    await record(page);
    await page.getByTestId("mic-cancel").click();
    await expect(page.getByTestId("recording")).toHaveCount(0);
    await expect.poll(() => openMicrophones(page)).toEqual([]);
    await page.waitForTimeout(300);
    expect(heard).toHaveLength(0);
    await expect(page.getByTestId("message-user")).toHaveCount(0);
  });

  test("a recording stops by itself after a minute", async ({ page }) => {
    await page.clock.install();
    await openChat(page);
    await page.getByTestId("mic").click();
    await expect(page.getByTestId("recording")).toBeVisible();
    await page.waitForTimeout(300);
    await page.clock.fastForward(61_000);
    await expect(page.getByTestId("message-user").last()).toHaveText(HEARD);
  });
});

test.describe("T6 hearing the answer", () => {
  test("speaks sentence by sentence, in order", async ({ page }) => {
    const spoken = requests(page, "/v1/voice/tts");
    await openChat(page);
    await answerWith(page, "Good evening. The server is fine. Anything else?");
    await talk(page);
    await expect(page.getByTestId("speaking")).toBeVisible();
    await expect.poll(() => spoken.map((r) => JSON.parse(r.body).text)).toEqual([
      "Good evening.",
      "The server is fine.",
      "Anything else?",
    ]);
    await expect(page.getByTestId("speaking")).toHaveCount(0, { timeout: 15_000 });
  });

  test("typed messages stay quiet", async ({ page }) => {
    const spoken = requests(page, "/v1/voice/tts");
    const chats = requests(page, "/v1/chat");
    await openChat(page);
    await send(page, "hello.");
    await expect(answer(page)).toContainText("All systems are running normally.");
    await page.waitForTimeout(300);
    expect(spoken).toHaveLength(0);
    expect(JSON.parse(chats[0]!.body).mode).toBe("text");
  });
});

test.describe("T7 making it quiet", () => {
  const long = "This sentence is here to keep the speaker busy for a while. ".repeat(6);

  test("the hush button stops the voice and keeps the text", async ({ page }) => {
    const spoken = requests(page, "/v1/voice/tts");
    await openChat(page);
    await answerWith(page, long);
    await talk(page);
    await page.getByTestId("hush").click();
    await expect(page.getByTestId("speaking")).toHaveCount(0);
    const asked = spoken.length;
    await page.waitForTimeout(500);
    expect(spoken.length).toBe(asked);
    await expect(answer(page)).toContainText("keep the speaker busy");
  });

  test("a new chat stops the voice", async ({ page }) => {
    await openChat(page);
    await answerWith(page, long);
    await talk(page);
    await expect(page.getByTestId("speaking")).toBeVisible();
    if (await page.getByTestId("toggle-chats").isVisible()) {
      await page.getByTestId("toggle-chats").click();
    }
    await page.getByTestId("new-chat").click();
    await expect(page.getByTestId("speaking")).toHaveCount(0);
  });

  test("tapping the mic while it talks stops it and listens", async ({ page }) => {
    await openChat(page);
    await answerWith(page, long);
    await talk(page);
    await expect(page.getByTestId("speaking")).toBeVisible();
    await page.getByTestId("mic").click();
    await expect(page.getByTestId("recording")).toBeVisible();
    await expect(page.getByTestId("speaking")).toHaveCount(0);
  });
});

test.describe("T8 privacy mode", () => {
  test("switches the microphone off, and stays off", async ({ page }) => {
    await openChat(page);
    const privacy = page.getByTestId("privacy");
    await expect(privacy).toHaveAttribute("aria-pressed", "false");
    await privacy.click();
    await expect(privacy).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("mic")).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId("privacy")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("mic")).toHaveCount(0);
    await page.getByTestId("privacy").click();
    await expect(page.getByTestId("mic")).toBeVisible();
  });

  test("turning it on while recording sends nothing", async ({ page }) => {
    await watchMicrophone(page);
    const heard = requests(page, "/v1/voice/stt");
    await openChat(page);
    await record(page);
    await page.getByTestId("privacy").click();
    await expect(page.getByTestId("recording")).toHaveCount(0);
    await expect.poll(() => openMicrophones(page)).toEqual([]);
    await page.waitForTimeout(300);
    expect(heard).toHaveLength(0);
  });
});

test.describe("T9 when it goes wrong", () => {
  test("silence sends nothing", async ({ page }) => {
    const chats = requests(page, "/v1/chat");
    await page.route("**/v1/voice/stt", (route) =>
      route.fulfill({ json: { text: "", language: "en", duration_ms: 500 } }),
    );
    await openChat(page);
    await talk(page);
    await expect(page.getByRole("alert")).toContainText(/didn't hear/i);
    expect(chats).toHaveLength(0);
  });

  test("a blocked microphone is explained", async ({ page }) => {
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () =>
        Promise.reject(new DOMException("no", "NotAllowedError"));
    });
    await openChat(page);
    await page.getByTestId("mic").click();
    await expect(page.getByRole("alert")).toContainText(/microphone/i);
    await expect(page.getByTestId("recording")).toHaveCount(0);
    await expect(page.getByTestId("composer")).toBeEnabled();
  });

  test("a server error is shown, and you can try again", async ({ page }) => {
    await page.route("**/v1/voice/stt", (route) =>
      route.fulfill({
        status: 500,
        json: { error: { code: "internal", message: "Something broke inside Atlas." } },
      }),
    );
    await openChat(page);
    await talk(page);
    await expect(page.getByRole("alert")).toContainText("Something broke");
    await record(page);
  });

  test("if speech fails, you still get the text", async ({ page }) => {
    await page.route("**/v1/voice/tts", (route) =>
      route.fulfill({
        status: 500,
        json: { error: { code: "internal", message: "Something broke inside Atlas." } },
      }),
    );
    await openChat(page);
    await talk(page);
    await expect(answer(page)).toContainText("All systems are running normally.");
    await expect(page.getByRole("alert")).toContainText(/speak/i);
    await expect(page.getByTestId("speaking")).toHaveCount(0);
  });
});

test("T10 the page still follows its security policy while talking", async ({ page }) => {
  const violations: string[] = [];
  page.on("console", (message) => {
    if (/content security policy/i.test(message.text())) violations.push(message.text());
  });
  await openChat(page);
  await talk(page);
  await expect(page.getByTestId("speaking")).toBeVisible();
  await expect(page.getByTestId("speaking")).toHaveCount(0, { timeout: 15_000 });
  expect(violations).toEqual([]);
});
