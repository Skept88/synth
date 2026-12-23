/** What a link is, judged from its address alone. `web` needs a look at the page itself. */
export type LinkType =
  | { type: "youtube"; videoId: string }
  | { type: "apple-podcast"; showId: string; episodeId: string | null; country: string }
  | { type: "spotify" }
  | { type: "social"; site: string }
  | { type: "web"; url: string }
  | { type: "invalid" };

const SOCIAL_SITES: Record<string, string> = {
  "x.com": "X",
  "twitter.com": "X",
  "t.co": "X",
  "instagram.com": "Instagram",
  "facebook.com": "Facebook",
  "fb.watch": "Facebook",
  "threads.net": "Threads",
  "threads.com": "Threads",
  "tiktok.com": "TikTok",
  "linkedin.com": "LinkedIn",
  "snapchat.com": "Snapchat",
};

const onSite = (host: string, site: string) => host === site || host.endsWith(`.${site}`);

export function classifyLink(input: string): LinkType {
  const url = parseLink(input);
  if (!url) return { type: "invalid" };
  const host = url.hostname.replace(/\.$/, "");

  if (["youtube.com", "youtube-nocookie.com", "youtu.be"].some((site) => onSite(host, site))) {
    const videoId = youTubeVideoId(url, host);
    return videoId ? { type: "youtube", videoId } : { type: "web", url: url.href };
  }
  if (host === "podcasts.apple.com" || host === "itunes.apple.com") {
    const showId = /\/id(\d+)/.exec(url.pathname)?.[1];
    if (showId) {
      const country = /^\/([a-z]{2})\//i.exec(url.pathname)?.[1]?.toLowerCase() ?? "us";
      const episode = url.searchParams.get("i");
      return { type: "apple-podcast", showId, episodeId: episode && /^\d+$/.test(episode) ? episode : null, country };
    }
  }
  if (onSite(host, "spotify.com") || host === "spotify.link") return { type: "spotify" };
  for (const [site, name] of Object.entries(SOCIAL_SITES)) {
    if (onSite(host, site)) return { type: "social", site: name };
  }
  return { type: "web", url: url.href };
}

/** Accepts a full link, or one typed without its https://. */
function parseLink(input: string): URL | null {
  const text = input.trim();
  if (!text || /\s/.test(text)) return null;
  const hasScheme = /^[a-z][a-z0-9+.-]*:(?!\d+(\/|$))/i.test(text);
  if (hasScheme && !/^https?:\/\//i.test(text)) return null;
  try {
    const url = new URL(hasScheme ? text : `https://${text}`);
    const looksLikeHost = url.hostname.includes(".") || url.hostname.startsWith("[") || hasScheme;
    return looksLikeHost ? url : null;
  } catch {
    return null;
  }
}

function youTubeVideoId(url: URL, host: string): string | null {
  const [first, second] = url.pathname.split("/").filter(Boolean);
  let id: string | null | undefined;
  if (host === "youtu.be") id = first;
  else if (first === "watch") id = url.searchParams.get("v");
  else if (["shorts", "live", "embed", "v"].includes(first)) id = second;
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}
