import type { Article } from "../../shared/types";
import { type Line, pdfText } from "./pdf-text";

/** A PDF that can't be read aloud. The message is shown to the listener as is. */
export class PdfProblem extends Error {}

/** Takes the text out of a PDF, on this device. */
export async function readPdf(file: Blob, fallbackTitle: string): Promise<Article> {
  // Loaded on first use, because most visits never need it. The "legacy" build also runs on older phones.
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const port = new Worker(new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url), { type: "module" });
  const worker = pdfjs.PDFWorker.create({ port });
  try {
    const data = new Uint8Array(await file.arrayBuffer());
    const pdf = await pdfjs.getDocument({ data, worker, cMapUrl: `${location.origin}/pdf-cmaps/`, cMapPacked: true }).promise;
    const pages: Line[][] = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const { items } = await page.getTextContent();
      pages.push(toLines(items.filter((item) => "str" in item)));
      page.cleanup();
    }
    const text = pdfText(pages);
    if (!/\p{L}{2}/u.test(text)) throw new PdfProblem("This PDF holds pictures of pages rather than text, so there’s nothing to read aloud.");
    const { info } = await pdf.getMetadata();
    return { type: "article", title: usefulTitle(info) ?? fallbackTitle, source: "PDF on this device", text, lang: null };
  } catch (error) {
    if (error instanceof PdfProblem) throw error;
    const name = error instanceof Error ? error.name : "";
    if (name === "PasswordException") throw new PdfProblem("This PDF is locked with a password.");
    if (name === "InvalidPDFException") throw new PdfProblem("This file is damaged, or isn’t really a PDF.");
    throw new PdfProblem("This PDF couldn’t be read on this device.");
  } finally {
    worker.destroy();
    port.terminate();
  }
}

interface TextItem {
  str: string;
  transform: number[];
  height: number;
  hasEOL: boolean;
}

function toLines(items: TextItem[]): Line[] {
  const lines: Line[] = [];
  let line: Line | null = null;
  for (const { str, transform, height, hasEOL } of items) {
    line ??= { text: "", y: transform[5], size: 0 };
    line.text += str;
    line.size = Math.max(line.size, str.trim() ? height : 0);
    if (!hasEOL) continue;
    lines.push(line);
    line = null;
  }
  if (line) lines.push(line);
  return lines;
}

/** Many PDFs carry a leftover file name, or nothing, as their title. */
function usefulTitle(info: object): string | null {
  const title = "Title" in info && typeof info.Title === "string" ? info.Title.trim() : "";
  return /\S\s+\S/.test(title) && !/^(microsoft|untitled)|\.\w{2,5}$/i.test(title) ? title : null;
}
