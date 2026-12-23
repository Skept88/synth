export interface Sentence {
  text: string;
  /** The last sentence of a paragraph gets a longer pause after it. */
  endsParagraph: boolean;
}

/** The voice model takes a limited length at once, and shorter pieces also start sooner. */
const MAX_CHARS = 280;
const ABBREVIATION = /(?:^|[\s(])(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|No|Inc|Ltd|Co|Gen|Col|Sgt|Capt|Rev|Hon|e\.g|i\.e|[A-Z])\.$/;

/** Splits text the same way every time, so a saved sentence number stays valid. */
export function splitSentences(text: string, lang: string): Sentence[] {
  const segmenter = new Intl.Segmenter(lang, { granularity: "sentence" });
  return text.split(/\n+/).flatMap((paragraph) => {
    const parts: string[] = [];
    let mergeNext = false;
    for (const { segment } of segmenter.segment(speakable(paragraph))) {
      const piece = segment.trim();
      if (!piece) continue;
      const hasWords = /[\p{L}\p{N}]/u.test(piece);
      if (parts.length > 0 && (mergeNext || !hasWords)) parts[parts.length - 1] += ` ${piece}`;
      else if (hasWords) parts.push(piece);
      mergeNext = ABBREVIATION.test(piece);
    }
    const sentences = parts.flatMap(splitLong);
    return sentences.map((sentence, i) => ({ text: sentence, endsParagraph: i === sentences.length - 1 }));
  });
}

/** Says "example.com" instead of spelling out a whole address. */
const speakable = (text: string) => text.replace(/https?:\/\/(?:www\.)?([^\s/]+)\S*/g, "$1");

function splitLong(sentence: string): string[] {
  const parts: string[] = [];
  let rest = sentence;
  while (rest.length > MAX_CHARS) {
    const window = rest.slice(0, MAX_CHARS);
    const clause = Math.max(...[...window.matchAll(/[,;:—–、，；：]\s?/g)].map((m) => m.index + m[0].length), 0);
    const space = window.lastIndexOf(" ") + 1;
    const cut = clause > MAX_CHARS / 3 ? clause : space || MAX_CHARS;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  return rest ? [...parts, rest] : parts;
}
