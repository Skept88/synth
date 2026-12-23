import { expect, type Page, test } from "@playwright/test";

const ARTICLE = "https://en.wikipedia.org/wiki/Podcast";
const AUDIO = "https://s3.amazonaws.com/scifri-episodes/scifri20181123-episode.mp3";
const FEED = "https://changelog.com/podcast/feed";
const APPLE = "https://podcasts.apple.com/us/podcast/the-changelog/id341623264";
const YOUTUBE = "https://www.youtube.com/watch?v=jNQXAC9IVRw";

const cards = (page: Page) => page.getByRole("list", { name: "Queue" }).getByRole("article");
const bar = (page: Page) => page.getByRole("region", { name: "Player" });
const titles = (page: Page) => cards(page).evaluateAll((all) => all.map((card) => card.getAttribute("aria-label")));

/** The position shown in the player, in seconds. */
async function position(page: Page): Promise<number> {
  const text = (await page.locator(".bar-time").textContent()) ?? "";
  return text.split(" / ")[0].split(":").reduce((total, part) => total * 60 + Number(part), 0);
}

/** Playing means the position moves on by itself, not that a button changed. */
async function expectPlaying(page: Page, seconds = 3) {
  const from = await position(page);
  await expect.poll(() => position(page), { timeout: 45_000 }).toBeGreaterThanOrEqual(from + seconds);
}

async function addLink(page: Page, link: string) {
  await page.getByRole("textbox", { name: "Link" }).fill(link);
  await page.getByRole("button", { name: "Add to queue" }).click();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/owner/login");
  await expect(page.getByRole("textbox", { name: "Link" })).toBeVisible();
  // Start from an empty queue, whatever the last test left on the server.
  const remove = page.getByRole("button", { name: /^Remove / });
  while (await remove.count()) await remove.first().click();
  await expect(bar(page).getByRole("button")).toHaveCount(0);
});

test("an article is read aloud, and resumes after a reload", async ({ page }) => {
  await addLink(page, ARTICLE);
  await expect(page.getByText("Reading the link…")).toBeVisible();
  await expect(page.getByRole("article", { name: "Podcast" })).toBeVisible();
  await expect(page.getByText(/Article, read aloud · Wikipedia · about \d+:\d+/)).toBeVisible();
  await bar(page).getByRole("button", { name: "Play" }).click();
  await expectPlaying(page);
  await expect(bar(page).getByText(/may stop when the screen locks/)).toBeVisible();

  await bar(page).getByRole("button", { name: "Forward 30 seconds" }).click();
  await expect.poll(() => position(page)).toBeGreaterThan(20);
  await expectPlaying(page);
  await bar(page).getByRole("button", { name: "Pause" }).click();
  const left = await position(page);
  await page.reload();
  await expect.poll(() => position(page)).toBeGreaterThan(left - 25);
  expect(await position(page)).toBeLessThanOrEqual(left);
  await bar(page).getByRole("button", { name: "Play" }).click();
  await expectPlaying(page);
});

test("an audio file plays, skips, seeks and resumes after a reload", async ({ page }) => {
  await addLink(page, AUDIO);
  await page.getByRole("button", { name: "Play Scifri20181123 episode" }).click();
  await expectPlaying(page);
  await bar(page).getByRole("button", { name: "Forward 30 seconds" }).click();
  await expect.poll(() => position(page)).toBeGreaterThan(30);
  await bar(page).getByRole("button", { name: "Back 15 seconds" }).click();
  await expect.poll(() => position(page)).toBeLessThan(30);
  await bar(page).getByRole("slider").press("End");
  await expect.poll(() => position(page)).toBeGreaterThan(5000);
  await bar(page).getByRole("slider").press("Home");
  await bar(page).getByRole("slider").press("PageUp");
  await expect.poll(() => position(page)).toBeGreaterThan(300);
  await bar(page).getByRole("combobox", { name: "Speed" }).selectOption("1.5");
  expect(await page.locator("audio").evaluate((audio: HTMLAudioElement) => audio.playbackRate)).toBe(1.5);
  await expectPlaying(page);

  const session = await page.evaluate(() => [navigator.mediaSession.metadata?.title, navigator.mediaSession.playbackState]);
  expect(session).toEqual(["Scifri20181123 episode", "playing"]);
  await bar(page).getByRole("button", { name: "Pause" }).click();
  const left = await position(page);
  await page.reload();
  await expect.poll(() => position(page)).toBeGreaterThanOrEqual(left - 1);
  await expect(page.getByRole("combobox", { name: "Speed" })).toHaveValue("1.5");
  await bar(page).getByRole("combobox", { name: "Speed" }).selectOption("1");
  await bar(page).getByRole("button", { name: "Play" }).click();
  await expectPlaying(page);
});

for (const [name, link] of [["feed", FEED], ["Apple Podcasts link", APPLE]]) {
  test(`a podcast ${name} offers its episodes and plays the chosen one`, async ({ page }) => {
    await addLink(page, link);
    const picker = page.getByRole("dialog", { name: /The Changelog/ });
    const episodes = picker.getByRole("listitem");
    await expect(episodes).toHaveCount(50);
    const title = await episodes.nth(1).locator(".episode-title").textContent();
    await episodes.nth(1).getByRole("button").click();
    await expect(page.getByText(/Podcast episode · The Changelog/)).toBeVisible();
    await page.getByRole("button", { name: `Play ${title}` }).click();
    await expectPlaying(page);
  });
}

test("a YouTube video plays in its own visible player", async ({ page }) => {
  await addLink(page, YOUTUBE);
  await expect(page.getByRole("article", { name: "Me at the zoo" })).toBeVisible();
  await expect(page.getByText("Stops when the screen locks")).toBeVisible();
  const video = page.locator(".stage iframe");
  await expect(video).toBeInViewport({ ratio: 1 });
  const box = await video.boundingBox();
  expect(Math.min(box!.width, box!.height)).toBeGreaterThanOrEqual(200);
  await expect(page.locator(".bar-time")).toContainText("0:19");
  await bar(page).getByRole("button", { name: "Play" }).click();
  await expectPlaying(page);
  await bar(page).getByRole("button", { name: "Pause" }).click();
  await expect(bar(page).getByRole("button", { name: "Play" })).toBeVisible();
});

test("a link that can't be read says why, and pasted text plays instead", async ({ page }) => {
  await addLink(page, "https://open.spotify.com/episode/4rOoJ6Egrf8K2IrywzwOMk");
  const card = page.getByRole("article", { name: "Can’t read this link" });
  await expect(card).toContainText("Spotify only plays inside Spotify’s own app");
  await card.getByRole("button", { name: "Paste the text instead" }).click();
  await page.getByRole("dialog").getByRole("textbox").fill("A pasted headline\n\nThis is the first sentence of the text. And this is the second one.");
  await page.getByRole("dialog").getByRole("button", { name: "Add to queue" }).click();
  await expect(card).toHaveCount(0);
  await page.getByRole("button", { name: "Play A pasted headline" }).click();
  await expectPlaying(page, 2);
});

test("the queue can be reordered and trimmed, plays on by itself, and survives a reload", async ({ page }) => {
  const paste = async (text: string) => {
    await addLink(page, "not a link");
    await page.getByRole("button", { name: "Paste the text instead" }).click();
    await page.getByRole("dialog").getByRole("textbox").fill(text);
    await page.getByRole("dialog").getByRole("button", { name: "Add to queue" }).click();
  };
  await paste("First");
  await paste("Second");
  await paste("Third");
  await page.getByRole("button", { name: "Move Third earlier" }).click();
  await expect.poll(() => titles(page)).toEqual(["First", "Third", "Second"]);
  await page.getByRole("button", { name: "Remove Second" }).click();
  await page.reload();
  await expect.poll(() => titles(page)).toEqual(["First", "Third"]);
  await page.getByRole("button", { name: "Play First" }).click();
  await expect(page.locator(".bar-title")).toHaveText("Third");
});

test("an audio file from this device plays, also after a reload, and other kinds are refused", async ({ page }) => {
  const samples = Buffer.alloc(8000 * 20);
  for (let i = 0; i < samples.length; i++) samples[i] = 128 + 20 * Math.sin(i / 5);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + samples.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(8000, 24);
  header.writeUInt32LE(8000, 28);
  header.writeUInt16LE(1, 32);
  header.writeUInt16LE(8, 34);
  header.write("data", 36);
  header.writeUInt32LE(samples.length, 40);
  const file = page.locator('input[type="file"]');

  await file.setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
  await expect(page.getByText("Only audio files and PDFs can be added")).toBeVisible();
  await file.setInputFiles({ name: "my_voice-memo.wav", mimeType: "audio/wav", buffer: Buffer.concat([header, samples]) });
  await page.getByRole("button", { name: "Play My voice memo" }).click();
  await expectPlaying(page);
  await page.reload();
  await page.getByRole("button", { name: "Play My voice memo" }).click();
  await expectPlaying(page);
});

/** A small two-page PDF: a heading, a paragraph over three lines, and page numbers. */
function samplePdf(): Buffer {
  const pageText = (lines: [number, number, string][]) =>
    lines.map(([size, y, text]) => `BT /F1 ${size} Tf 72 ${y} Td (${text}) Tj ET`).join("\n");
  const streams = [
    pageText([[22, 720, "Sleeping well"], [11, 680, "Going to bed at the same time each night is the sim-"], [11, 666, "plest change to make. It costs nothing at all."], [9, 40, "1"]]),
    pageText([[11, 720, "Keep the room cool and dark. Then give the new"], [11, 706, "habit three weeks before judging it."], [9, 40, "2"]]),
  ];
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [4 0 R 6 0 R] /Count 2 >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ...streams.flatMap((stream, i) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + 2 * i} 0 R >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    ]),
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((object, i) => {
    const offset = pdf.length;
    pdf += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return String(offset).padStart(10, "0");
  });
  const table = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${offset} 00000 n \n`).join("")}`;
  return Buffer.from(`${pdf}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF`);
}

test("a PDF from this device is read aloud, also after a reload, and a damaged one says why", async ({ page }) => {
  const file = page.locator('input[type="file"]');
  await file.setInputFiles({ name: "sleep-guide.pdf", mimeType: "application/pdf", buffer: samplePdf() });
  await expect(page.getByText(/PDF on this device · about 0:\d+/)).toBeVisible();
  await page.getByRole("button", { name: "Play Sleep guide" }).click();
  await expectPlaying(page);
  await page.reload();
  await page.getByRole("button", { name: "Play Sleep guide" }).click();
  await expectPlaying(page);

  await file.setInputFiles({ name: "broken.pdf", mimeType: "application/pdf", buffer: Buffer.from("not a pdf") });
  await expect(page.getByRole("article", { name: "Can’t read this PDF" })).toContainText("damaged");
});

test("the app opens without internet and still has its queue", async ({ page, context }) => {
  await addLink(page, "not a link");
  await page.getByRole("button", { name: "Paste the text instead" }).click();
  await page.getByRole("dialog").getByRole("textbox").fill("Kept for later\nOne sentence to read while offline, which takes a few seconds.");
  await page.getByRole("dialog").getByRole("button", { name: "Add to queue" }).click();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await page.getByRole("button", { name: "Play Kept for later" }).click();
  await expectPlaying(page, 2);
  await addLink(page, ARTICLE);
  await expect(page.getByText(/New links need the internet/)).toBeVisible();
});

test("a visitor gets a demo that keeps nothing, and links to the code", async ({ browser }) => {
  const visitor = await browser.newContext({ baseURL: "http://localhost:8787" });
  const page = await visitor.newPage();
  await page.goto("/");
  await expect(page.getByText("Playback is simulated")).toBeVisible();
  await expect.poll(() => titles(page)).toHaveLength(3);
  await page.getByRole("button", { name: "Play A plain guide to sleeping through the night" }).click();
  await expectPlaying(page);
  await addLink(page, "example.com/post");
  await expect(page.getByRole("article", { name: "Your link from example.com" })).toBeVisible();
  await expect(page.getByRole("link", { name: "See the code on GitHub" })).toHaveAttribute("href", "https://github.com/Skept88/synth");
  await expect(page.getByRole("link", { name: "Build it with Claude" })).toHaveAttribute("href", /^https:\/\/claude\.ai\/code\?prompt=/);

  await page.reload();
  await expect.poll(() => titles(page)).toHaveLength(3);
  const answers = await page.evaluate(() =>
    Promise.all(["read", "sync"].map(async (path) => (await fetch(`/owner/api/${path}`, { method: "POST", redirect: "manual" })).type)),
  );
  expect(answers).toEqual(["opaqueredirect", "opaqueredirect"]);
  await visitor.close();
});
