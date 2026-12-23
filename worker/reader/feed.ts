import { XMLParser } from "fast-xml-parser";
import { parseHTML } from "linkedom";
import { ReadError } from "../../shared/errors";
import type { Episode, Feed } from "../../shared/types";

const MAX_EPISODES = 50;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
  textNodeName: "#text",
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  isArray: (name) => ["item", "entry", "link", "enclosure"].includes(name),
});

// Parsed XML has no fixed shape, so every read below checks what it finds.
type Node = Record<string, unknown>;
const asNode = (value: unknown): Node => (value && typeof value === "object" ? (value as Node) : {});
const asList = (value: unknown): Node[] => (Array.isArray(value) ? value.map(asNode) : []);

function textOf(value: unknown): string {
  const first = Array.isArray(value) ? value[0] : value;
  const raw = typeof first === "object" && first ? (first as Node)["#text"] : first;
  return typeof raw === "string" ? plainText(raw) : "";
}

/** Titles often arrive with HTML entities or tags inside them, sometimes escaped twice. */
function plainText(raw: string): string {
  let text = raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  for (let pass = 0; pass < 2 && /<\w|&[#\w]+;/.test(text); pass++) {
    const { document } = parseHTML(`<!doctype html><html><body><div>${text}</div></body></html>`);
    text = document.body.textContent ?? "";
  }
  return text.replace(/\s+/g, " ").trim();
}

export const looksLikeFeed = (body: string) =>
  /^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*|<\?[^>]*>\s*|<!DOCTYPE[^>]*>\s*)*<(?:rss|feed|rdf:RDF)[\s>]/i.test(
    body.slice(0, 5000),
  );

/**
 * Reads the newest episodes of a feed. Episodes are cut out of the text and parsed one by one, which
 * keeps memory small for shows with thousands of them. `partial` means the feed's end is missing.
 */
export function parseFeed(xml: string, feedUrl: URL, partial = false): Feed {
  const isAtom = !/<item[\s>]/i.test(xml) && /<entry[\s>]/i.test(xml);
  const tag = isAtom ? "entry" : "item";
  const firstItem = xml.search(new RegExp(`<${tag}[\\s>]`, "i"));

  const episodes: Episode[] = [];
  if (firstItem >= 0) {
    for (const [block] of xml.slice(firstItem).matchAll(new RegExp(`<${tag}[\\s>][\\s\\S]*?</${tag}\\s*>`, "gi"))) {
      if (!/enclosure/i.test(block)) continue;
      const episode = toEpisode(asList(parse(block)[tag])[0] ?? {}, feedUrl);
      if (episode) episodes.push(episode);
    }
  }
  if (episodes.length === 0) {
    throw new ReadError(
      "no-episodes",
      "This feed has no audio episodes in it. If it belongs to a blog, paste the link of one article instead.",
    );
  }
  const first = episodes[0].published ?? "";
  const last = episodes[episodes.length - 1].published ?? "";
  if (partial && first < last) {
    throw new ReadError("too-large", "This feed is too large, and its newest episodes are at the end that couldn’t be loaded.");
  }

  const header = firstItem >= 0 ? xml.slice(0, firstItem) : xml;
  const title = plainText(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(header)?.[1] ?? "") || feedUrl.hostname;
  episodes.sort((a, b) => (b.published ?? "").localeCompare(a.published ?? ""));
  return { type: "feed", title, source: title, episodes: episodes.slice(0, MAX_EPISODES) };
}

function parse(xml: string): Node {
  try {
    return asNode(parser.parse(xml));
  } catch {
    return {};
  }
}

function toEpisode(item: Node, feedUrl: URL): Episode | null {
  const enclosures = [
    ...asList(item.enclosure).map((e) => ({ url: e["@url"], type: e["@type"] })),
    ...asList(item.link)
      .filter((l) => l["@rel"] === "enclosure")
      .map((l) => ({ url: l["@href"], type: l["@type"] })),
  ];
  for (const { url, type } of enclosures) {
    if (typeof url !== "string" || !url) continue;
    const isAudio = typeof type === "string" && type.startsWith("audio/");
    if (!isAudio && !hasAudioExtension(url)) continue;
    let audioUrl: URL;
    try {
      audioUrl = new URL(url, feedUrl);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(audioUrl.protocol)) continue;
    const date = new Date(textOf(item.pubDate) || textOf(item.published) || textOf(item["dc:date"]) || NaN);
    return {
      title: textOf(item.title) || textOf(item["itunes:title"]) || "Untitled episode",
      audioUrl: audioUrl.href,
      length: parseDuration(textOf(item["itunes:duration"])),
      published: Number.isNaN(date.getTime()) ? null : date.toISOString(),
    };
  }
  return null;
}

export function hasAudioExtension(link: string): boolean {
  return /\.(mp3|m4a|m4b|aac|ogg|oga|opus|wav|flac)$/i.test(link.split(/[?#]/)[0]);
}

/** Feeds write a length as seconds, MM:SS or HH:MM:SS. */
export function parseDuration(value: string): number | null {
  if (!/^\d+(:\d{1,2}){0,2}(\.\d+)?$/.test(value)) return null;
  const seconds = Math.round(value.split(":").reduce((total, part) => total * 60 + Number(part), 0));
  return seconds > 0 ? seconds : null;
}
