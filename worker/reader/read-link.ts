import { extractArticle, siteName } from "./article";
import { classifyLink } from "../../shared/classify";
import { ReadError } from "../../shared/errors";
import { hasAudioExtension, looksLikeFeed, parseFeed } from "./feed";
import { safeFetch, type SafeResponse } from "./safe-fetch";
import type { Audio, Feed, ReadResult, YouTubeVideo } from "../../shared/types";

const MB = 1024 * 1024;
const MAX_JSON = 2 * MB;
const MAX_PAGE = 5 * MB;
/** Long-running shows have very large feeds; past this, only the beginning is used (memory is 128 MB). */
const MAX_FEED = 12 * MB;

type Fetcher = typeof safeFetch;

/** Works out what a link is and returns the small set of facts the app needs to play it. */
export async function readLink(input: string, fetcher: Fetcher = safeFetch): Promise<ReadResult> {
  const link = classifyLink(input);
  switch (link.type) {
    case "invalid":
      throw new ReadError("bad-link", "That doesn’t look like a web link.");
    case "spotify":
      throw new ReadError(
        "spotify",
        "Spotify only plays inside Spotify’s own app. If this is a podcast, try its Apple Podcasts link instead.",
      );
    case "social":
      throw new ReadError("social", `${link.site} doesn’t let other apps read its posts.`);
    case "youtube":
      return readYouTube(link.videoId, fetcher);
    case "apple-podcast":
      return readApplePodcast(link, fetcher);
    case "web":
      return readWeb(link.url, fetcher);
  }
}

async function readYouTube(videoId: string, fetcher: Fetcher): Promise<YouTubeVideo> {
  const watch = `https://www.youtube.com/watch?v=${videoId}`;
  const response = await fetcher(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watch)}`, {
    maxBytes: () => MAX_JSON,
  });
  if (response.status === 401 || response.status === 403) {
    throw new ReadError("video-unavailable", "The owner of this video only allows it to play on YouTube itself.");
  }
  if (response.status === 400 || response.status === 404) {
    throw new ReadError("video-unavailable", "YouTube says this video is private or doesn’t exist.");
  }
  checkStatus(response);
  const data = parseJson(response);
  return {
    type: "youtube",
    title: typeof data.title === "string" ? data.title : "YouTube video",
    source: typeof data.author_name === "string" ? data.author_name : "YouTube",
    videoId,
    length: null,
  };
}

async function readApplePodcast(
  link: { showId: string; episodeId: string | null; country: string },
  fetcher: Fetcher,
): Promise<Audio | Feed> {
  const query = new URLSearchParams({ id: link.showId, country: link.country });
  if (link.episodeId) {
    query.set("entity", "podcastEpisode");
    query.set("limit", "200");
  }
  const response = await fetcher(`https://itunes.apple.com/lookup?${query}`, { maxBytes: () => MAX_JSON });
  checkStatus(response);
  const { results } = parseJson(response);
  const entries: Record<string, unknown>[] = Array.isArray(results) ? results : [];

  const episode = entries.find((entry) => String(entry.trackId) === link.episodeId && entry.wrapperType === "podcastEpisode");
  if (episode && typeof episode.episodeUrl === "string") {
    return {
      type: "audio",
      title: String(episode.trackName ?? "Untitled episode"),
      source: String(episode.collectionName ?? "Apple Podcasts"),
      length: typeof episode.trackTimeMillis === "number" ? Math.round(episode.trackTimeMillis / 1000) : null,
      audioUrl: episode.episodeUrl,
      episode: true,
    };
  }

  const feedUrl = entries.find((entry) => typeof entry.feedUrl === "string")?.feedUrl as string | undefined;
  if (!feedUrl) {
    throw new ReadError("no-episodes", "Apple doesn’t share a public feed for this show. It may be subscribers only.");
  }
  const result = await readWeb(feedUrl, fetcher);
  if (result.type !== "feed") throw new ReadError("no-episodes", "This show’s feed couldn’t be read.");
  return result;
}

async function readWeb(link: string, fetcher: Fetcher): Promise<ReadResult> {
  const isFeed = ({ contentType }: { contentType: string }) => /xml|rss|atom/.test(contentType) && !contentType.includes("html");
  const response = await fetcher(link, {
    keepPartial: isFeed,
    maxBytes: ({ status, contentType, url }) => {
      if (status >= 400 || isAudio(contentType, url)) return 0;
      if (isFeed({ contentType })) return MAX_FEED;
      return contentType === "" || /^text\/|html/.test(contentType) ? MAX_PAGE : 0;
    },
  });
  checkStatus(response);
  const { url, contentType } = response;

  if (isAudio(contentType, url)) {
    if (/mpegurl|scpls/.test(contentType)) {
      throw new ReadError("unsupported", "This is a live stream or playlist, not a single audio file.");
    }
    return { type: "audio", title: fileTitle(url), source: siteName(url), length: null, audioUrl: link, episode: false };
  }
  if (response.body.length === 0) {
    if (contentType.includes("pdf")) {
      throw new ReadError("unsupported", "This link is a PDF. Download it, then add the file with “choose a PDF” under the link box.");
    }
    const what = contentType.startsWith("video/") ? "a video file" : "a file";
    throw new ReadError("unsupported", `This link is ${what}, and only web pages, audio and podcasts can be read.`);
  }

  // A login page that answered with a redirect rather than an error.
  if (/\/(log-?in|sign-?in|sso|auth)(\/|\.|$)/i.test(url.pathname) && url.href !== new URL(link).href) {
    throw new ReadError("login", "This page asks you to log in before it shows its text.");
  }
  const body = decodeText(response);
  if (looksLikeFeed(body)) return parseFeed(body, url, response.partial);
  if (contentType.startsWith("text/plain")) {
    throw new ReadError("unsupported", "This link is a plain text file rather than a web page.");
  }
  return extractArticle(body, url);
}

function isAudio(contentType: string, url: URL): boolean {
  if (contentType.startsWith("audio/") || contentType.startsWith("application/ogg")) return true;
  if (contentType.includes("mpegurl")) return true;
  return hasAudioExtension(url.pathname) && !/html|xml|text|json/.test(contentType);
}

function checkStatus({ status }: SafeResponse) {
  if (status < 400) return;
  if (status === 401 || status === 407) throw new ReadError("login", "This page needs a login before it can be read.");
  if (status === 402) throw new ReadError("paywall", "This page is behind a paywall, so only subscribers can read it.");
  if (status === 404 || status === 410) throw new ReadError("not-found", "There is no page at that link any more.");
  if ([403, 405, 406, 429, 451, 999].includes(status)) {
    throw new ReadError("blocked", "This site doesn’t let other apps read its pages.");
  }
  throw new ReadError("unreachable", `That site is having trouble right now (error ${status}). Try again later.`);
}

function parseJson(response: SafeResponse): Record<string, unknown> {
  try {
    return JSON.parse(new TextDecoder().decode(response.body));
  } catch {
    throw new ReadError("unreachable", "That service sent back something unreadable. Try again later.");
  }
}

function decodeText({ body, contentType }: SafeResponse): string {
  const start = new TextDecoder("latin1").decode(body.subarray(0, 2048));
  const charset =
    /charset=["']?([\w-]+)/.exec(contentType)?.[1] ??
    /<meta[^>]+charset=["']?([\w-]+)/i.exec(start)?.[1] ??
    /<\?xml[^>]+encoding=["']([\w-]+)/i.exec(start)?.[1] ??
    "utf-8";
  try {
    return new TextDecoder(charset).decode(body);
  } catch {
    return new TextDecoder().decode(body);
  }
}

function fileTitle(url: URL): string {
  const name = url.pathname.split("/").pop() ?? "";
  let decoded = name;
  try {
    decoded = decodeURIComponent(name);
  } catch {
    // Keep the undecoded name.
  }
  const title = decoded.replace(/\.\w{2,5}$/, "").replace(/[_+-]+/g, " ").trim();
  return title ? title[0].toUpperCase() + title.slice(1) : siteName(url);
}
