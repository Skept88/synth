import { describe, expect, it } from "vitest";
import { countWords } from "../shared/words";
import { extractArticle, readableText } from "../worker/reader/article";
import { parseDuration, parseFeed } from "../worker/reader/feed";
import { readLink } from "../worker/reader/read-link";
import type { safeFetch } from "../worker/reader/safe-fetch";

type Page = { status?: number; type?: string; body?: string; finalUrl?: string };

/** Stands in for the network: answers by link, and honours the caller's "don't read the body". */
const pages =
  (byUrl: Record<string, Page>): typeof safeFetch =>
  async (link, { maxBytes }) => {
    const page = byUrl[String(link)];
    if (!page) throw new Error(`unexpected request: ${link}`);
    const head = { url: new URL(page.finalUrl ?? link), status: page.status ?? 200, contentType: page.type ?? "text/html" };
    return { ...head, body: new TextEncoder().encode(maxBytes(head) ? page.body : ""), partial: false };
  };

const sentence = "The quick brown fox jumps over the lazy dog while everyone in the village is watching. ";
const article = (extra = "", head = "") => `<!doctype html><html lang="en-GB"><head><title>A fine day</title>${head}</head>
  <body><nav>Home About</nav><article><h1>A fine day</h1><p>${sentence.repeat(6)}</p><p>${sentence.repeat(6)}</p>${extra}</article></body></html>`;

const feed = `<?xml version="1.0"?><rss xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"><channel><title>My &amp;amp; Show</title>
  <item><title>Old</title><pubDate>Mon, 01 Jan 2024 10:00:00 GMT</pubDate><enclosure url="https://cdn.example/old.mp3" type="audio/mpeg"/><itunes:duration>1:02:03</itunes:duration></item>
  <item><title><![CDATA[New <b>one</b>]]></title><pubDate>Tue, 02 Jan 2025 10:00:00 GMT</pubDate><enclosure url="/new.m4a" type=""/><itunes:duration>90</itunes:duration></item>
  <item><title>No audio</title><enclosure url="https://cdn.example/notes.pdf" type="application/pdf"/></item>
</channel></rss>`;

describe("feeds", () => {
  it("lists audio episodes newest first", () => {
    expect(parseFeed(feed, new URL("https://show.example/rss"))).toMatchObject({
      type: "feed",
      title: "My & Show",
      episodes: [
        { title: "New one", audioUrl: "https://show.example/new.m4a", length: 90 },
        { title: "Old", audioUrl: "https://cdn.example/old.mp3", length: 3723 },
      ],
    });
  });

  it("keeps the latest 50", () => {
    const items = Array.from({ length: 80 }, (_, i) => {
      const date = new Date(Date.UTC(2024, 0, i + 1)).toUTCString();
      return `<item><title>Day ${i}</title><pubDate>${date}</pubDate><enclosure url="https://a.example/${i}.mp3" type="audio/mpeg"/></item>`;
    });
    const { episodes } = parseFeed(`<rss><channel>${items.join("")}</channel></rss>`, new URL("https://a.example/"));
    expect(episodes).toHaveLength(50);
    expect(episodes[0].title).toBe("Day 79");
  });

  it("uses the start of a cut-off feed only when the newest episodes are there", () => {
    const cut = feed.slice(0, feed.lastIndexOf("<item>") + 20);
    const url = new URL("https://show.example/rss");
    expect(() => parseFeed(cut, url, true)).toThrow(/too large/);
    const [head, old, recent] = cut.split(/(?=<item>)/);
    expect(parseFeed(head + recent + old, url, true).episodes[0].title).toBe("New one");
  });

  it("reads Atom enclosures", () => {
    const atom = `<feed><title>Atom show</title><entry><title>One</title><published>2025-01-01T00:00:00Z</published><link rel="enclosure" type="audio/mpeg" href="https://a.example/1.mp3"/></entry></feed>`;
    expect(parseFeed(atom, new URL("https://a.example/"))).toMatchObject({ title: "Atom show", episodes: [{ title: "One" }] });
  });

  it("explains a feed with no audio", () => {
    expect(() => parseFeed("<rss><channel><item><title>x</title></item></channel></rss>", new URL("https://a.example/"))).toThrow(
      /no audio episodes/,
    );
  });

  it("reads each way of writing a length", () => {
    expect(["75", "2:05", "01:00:00", "", "soon", "0"].map(parseDuration)).toEqual([75, 125, 3600, null, null, null]);
  });
});

describe("articles", () => {
  it("returns plain text with no markup", async () => {
    const extra = `<p>Tail &lt;script&gt;alert(1)&lt;/script&gt; end of the piece.</p><script>alert(2)</script><pre>code()</pre>`;
    const result = await extractArticle(article(extra), new URL("https://blog.example/post"));
    expect(result).toMatchObject({ type: "article", title: "A fine day", lang: "en-GB" });
    expect(result.text).toContain("quick brown fox");
    expect(result.text).not.toMatch(/alert\(2\)|code\(\)|Home About/);
  });

  it("separates blocks into paragraphs", () => {
    expect(readableText("<h2>One</h2><p>Two <em>and</em><sup>1</sup> a half</p><ul><li>Three</li></ul>")).toBe(
      "One\n\nTwo and a half\n\nThree",
    );
  });

  it("respects a paywall mark, even when text is present", async () => {
    const mark = `<script type="application/ld+json">{"@type":"NewsArticle","isAccessibleForFree": "False"}</script>`;
    await expect(extractArticle(article("", mark), new URL("https://n.example/"))).rejects.toMatchObject({ code: "paywall" });
  });

  it("says when there is no text, or a login instead", async () => {
    const url = new URL("https://n.example/");
    await expect(extractArticle("<html><body><p>Hi</p></body></html>", url)).rejects.toMatchObject({ code: "no-text" });
    const login = '<html><body><form><input type="password"></form></body></html>';
    await expect(extractArticle(login, url)).rejects.toMatchObject({ code: "login" });
  });

  it("counts words in scripts without spaces", () => {
    expect(countWords("one two three")).toBe(3);
    expect(countWords("これは日本語です")).toBe(4);
  });
});

describe("readLink", () => {
  it("recognises an audio file without downloading it", async () => {
    const link = "https://cdn.example/my_first-talk.mp3";
    await expect(readLink(link, pages({ [link]: { type: "audio/mpeg" } }))).resolves.toEqual({
      type: "audio",
      title: "My first talk",
      source: "cdn.example",
      length: null,
      audioUrl: link,
      episode: false,
    });
    await expect(readLink(link, pages({ [link]: { type: "application/octet-stream" } }))).resolves.toMatchObject({ type: "audio" });
  });

  it("recognises a feed whatever type the server claims", async () => {
    const link = "https://show.example/rss";
    for (const type of ["application/rss+xml", "text/html; charset=utf-8", "text/plain"]) {
      await expect(readLink(link, pages({ [link]: { type, body: feed } }))).resolves.toMatchObject({ type: "feed" });
    }
  });

  it("gets a video's title from oEmbed", async () => {
    const oembed = "https://www.youtube.com/oembed?format=json&url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DdQw4w9WgXcQ";
    const body = JSON.stringify({ title: "A video", author_name: "A channel" });
    await expect(readLink("https://youtu.be/dQw4w9WgXcQ", pages({ [oembed]: { type: "application/json", body } }))).resolves.toEqual({
      type: "youtube",
      title: "A video",
      source: "A channel",
      videoId: "dQw4w9WgXcQ",
      length: null,
    });
    await expect(readLink("https://youtu.be/dQw4w9WgXcQ", pages({ [oembed]: { status: 401 } }))).rejects.toMatchObject({
      code: "video-unavailable",
    });
  });

  it("follows an Apple Podcasts show to its feed, and an episode link to its audio", async () => {
    const show = pages({
      "https://itunes.apple.com/lookup?id=77&country=us": {
        type: "text/javascript",
        body: JSON.stringify({ results: [{ feedUrl: "https://show.example/rss" }] }),
      },
      "https://show.example/rss": { type: "text/xml", body: feed },
    });
    await expect(readLink("https://podcasts.apple.com/us/podcast/x/id77", show)).resolves.toMatchObject({ type: "feed" });

    const episode = {
      wrapperType: "podcastEpisode",
      trackId: 5,
      trackName: "Five",
      collectionName: "Show",
      episodeUrl: "https://cdn.example/5.mp3",
      trackTimeMillis: 61000,
    };
    const lookup = pages({
      "https://itunes.apple.com/lookup?id=77&country=us&entity=podcastEpisode&limit=200": {
        body: JSON.stringify({ results: [{ feedUrl: "https://show.example/rss" }, episode] }),
      },
    });
    await expect(readLink("https://podcasts.apple.com/us/podcast/x/id77?i=5", lookup)).resolves.toMatchObject({
      type: "audio",
      title: "Five",
      length: 61,
      episode: true,
    });
  });

  it.each([
    [401, "login"], [402, "paywall"], [403, "blocked"], [404, "not-found"], [429, "blocked"], [500, "unreachable"],
  ])("explains status %i as %s", async (status, code) => {
    await expect(readLink("https://a.example/", pages({ "https://a.example/": { status } }))).rejects.toMatchObject({ code });
  });

  it("explains links it can never read, without fetching them", async () => {
    await expect(readLink("https://open.spotify.com/episode/x", pages({}))).rejects.toMatchObject({ code: "spotify" });
    await expect(readLink("https://x.com/a/status/1", pages({}))).rejects.toMatchObject({ code: "social" });
    const pdf = "https://a.example/paper.pdf";
    await expect(readLink(pdf, pages({ [pdf]: { type: "application/pdf" } }))).rejects.toMatchObject({ code: "unsupported" });
  });

  it("notices a redirect to a login page", async () => {
    const page = { finalUrl: "https://a.example/login?next=/post", body: article() };
    await expect(readLink("https://a.example/post", pages({ "https://a.example/post": page }))).rejects.toMatchObject({ code: "login" });
  });
});
