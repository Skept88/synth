import { Defuddle } from "defuddle/node";
import { parseHTML } from "linkedom";
import { countWords } from "../../shared/words";
import { ReadError } from "../../shared/errors";
import type { Article } from "../../shared/types";

const MIN_WORDS = 40;
const MAX_CHARS = 600_000;

const PAYWALL = "This article is behind a paywall, so only subscribers can read it.";

export async function extractArticle(html: string, url: URL): Promise<Article> {
  const { document } = parseHTML(withoutBulk(html));
  if (isPaywalled(document)) throw new ReadError("paywall", PAYWALL);

  const lang = document.documentElement?.getAttribute("lang")?.trim() || null;
  const hasPasswordField = document.querySelector('input[type="password"]') !== null;

  // useAsync would let the extractor call outside services by itself; this app only opens the typed link.
  const page = await Defuddle(document as unknown as Parameters<typeof Defuddle>[0], url.href, { useAsync: false });
  const text = readableText(page.content ?? "").slice(0, MAX_CHARS);

  if (countWords(text) < MIN_WORDS) {
    if (hasPasswordField) throw new ReadError("login", "This page asks you to log in before it shows its text.");
    throw new ReadError("no-text", "No article text could be found on this page.");
  }
  return {
    type: "article",
    title: page.title?.trim() || url.hostname,
    source: page.site?.trim() || siteName(url),
    text,
    lang: lang || page.language || null,
  };
}

/** Drops scripts, styles and drawings before parsing; they are most of a page's weight and never read aloud. */
const withoutBulk = (html: string) =>
  html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(style|svg|noscript)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<script\b(?![^>]*ld\+json)[\s\S]*?<\/script\s*>/gi, "");

export const siteName = (url: URL) => url.hostname.replace(/^www\./, "");

/** Publishers mark paid articles for search engines; that mark is respected, not worked around. */
function isPaywalled(document: ReturnType<typeof parseHTML>["document"]): boolean {
  const tier = document.querySelector('meta[property="article:content_tier"]')?.getAttribute("content");
  if (tier && ["locked", "metered"].includes(tier.toLowerCase())) return true;
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    if (/"isAccessibleForFree"\s*:\s*"?false/i.test(script.textContent ?? "")) return true;
  }
  return false;
}

const BLOCKS = new Set(
  "ADDRESS ARTICLE ASIDE BLOCKQUOTE BR DD DETAILS DIV DL DT FOOTER H1 H2 H3 H4 H5 H6 HEADER HR LI MAIN OL P SECTION SUMMARY UL".split(
    " ",
  ),
);
const SKIPPED = new Set(
  "AUDIO BUTTON CANVAS FIGCAPTION FORM IFRAME MATH NOSCRIPT OBJECT PRE SCRIPT STYLE SUP SVG TABLE TEMPLATE VIDEO".split(" "),
);

/** Turns extracted HTML into plain paragraphs, leaving out what makes no sense when spoken. */
export function readableText(html: string): string {
  const { document } = parseHTML(`<!doctype html><html><body>${html}</body></html>`);
  document.querySelector("#footnotes")?.remove();
  const paragraphs: string[] = [];
  let current = "";
  const endParagraph = () => {
    const text = current.replace(/\s+/g, " ").trim();
    if (/[\p{L}\p{N}]/u.test(text)) paragraphs.push(text);
    current = "";
  };
  const visit = (node: { childNodes: Iterable<unknown> }) => {
    for (const child of node.childNodes as Iterable<{
      nodeType: number;
      nodeName: string;
      textContent: string | null;
      childNodes: Iterable<unknown>;
    }>) {
      if (child.nodeType === 3) current += child.textContent ?? "";
      if (child.nodeType !== 1) continue;
      const name = child.nodeName.toUpperCase();
      if (SKIPPED.has(name)) continue;
      const isBlock = BLOCKS.has(name);
      if (isBlock) endParagraph();
      visit(child);
      if (isBlock) endParagraph();
    }
  };
  visit(document.body);
  endParagraph();
  return paragraphs.join("\n\n");
}
