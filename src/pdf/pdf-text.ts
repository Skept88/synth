/** One printed line of a page. */
export interface Line {
  text: string;
  /** Height on the page, counted from the bottom. */
  y: number;
  /** Height of the letters. */
  size: number;
}

/** Turns the lines of a PDF back into running text, without page numbers and repeated headers. */
export function pdfText(pages: Line[][]): string {
  const lines = withoutHeaders(pages.map((page) => page.filter((line) => line.text.trim() !== "")));
  const step = usualStep(lines);
  const paragraphs: string[] = [];
  let previous: Line | null = null;

  for (const line of lines.flat()) {
    const text = line.text.trim().replace(/\s+/g, " ");
    if (previous && !startsParagraph(previous, line, step)) {
      const last = paragraphs.length - 1;
      paragraphs[last] = joinLines(paragraphs[last], text);
    } else {
      paragraphs.push(text);
    }
    previous = line;
  }
  return paragraphs.join("\n\n");
}

function startsParagraph(previous: Line, line: Line, step: number): boolean {
  if (Math.abs(previous.size - line.size) > 0.15 * Math.max(previous.size, line.size)) return true;
  const down = previous.y - line.y;
  // Further up means the next column or page, where a sentence may simply go on.
  if (down < 0) return /[.!?:”"’)]$/.test(previous.text.trim());
  return down > 1.4 * step;
}

/** A word split over two lines becomes one word again. */
function joinLines(before: string, after: string): string {
  if (/\p{L}[-\u00ad\u2010]$/u.test(before) && /^\p{Ll}/u.test(after)) return before.slice(0, -1) + after;
  return `${before} ${after}`;
}

/** The most common distance between two lines, rounded to half a point. */
function usualStep(pages: Line[][]): number {
  const counts = new Map<number, number>();
  for (const page of pages) {
    page.slice(1).forEach((line, i) => {
      const step = Math.round((page[i].y - line.y) * 2) / 2;
      if (step > 1) counts.set(step, (counts.get(step) ?? 0) + 1);
    });
  }
  const [usual] = [...counts].sort(([a, timesA], [b, timesB]) => timesB - timesA || a - b);
  return usual?.[0] ?? Infinity;
}

const withoutNumbers = (text: string) => text.trim().replace(/\d+/g, "#");
const isPageNumber = (text: string) => /^(page\s*)?[-–|\s]*(\d+|[ivxlc]+)[-–|\s]*((of|\/)\s*\d+)?$/i.test(text.trim());

function withoutHeaders(pages: Line[][]): Line[][] {
  const edges = pages.map((page) => {
    const byHeight = [...page].sort((a, b) => b.y - a.y);
    return new Set([byHeight[0], byHeight[byHeight.length - 1]].filter(Boolean));
  });
  const seen = new Map<string, number>();
  for (const lines of edges) {
    for (const { text } of lines) seen.set(withoutNumbers(text), (seen.get(withoutNumbers(text)) ?? 0) + 1);
  }
  // Left and right pages often have different headers, so a header may be on fewer than half of them.
  const repeated = Math.max(3, pages.length * 0.3);
  return pages.map((page, i) =>
    page.filter((line) => {
      if (!edges[i].has(line)) return true;
      return !isPageNumber(line.text) && (seen.get(withoutNumbers(line.text)) ?? 0) < repeated;
    }),
  );
}
