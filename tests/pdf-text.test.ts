import { expect, it } from "vitest";
import { type Line, pdfText } from "../src/pdf/pdf-text";

const line = (text: string, y: number, size = 10): Line => ({ text, y, size });

it("joins lines into paragraphs and mends split words", () => {
  const page = [line("A heading", 700, 18), line("The first para-", 670), line("graph goes on.", 658), line("Then a second", 630), line("one follows.", 618)];
  expect(pdfText([page])).toBe("A heading\n\nThe first paragraph goes on.\n\nThen a second one follows.");
});

it("leaves out page numbers and repeated headers, and reads on across pages", () => {
  const body = ["starts here and", "goes over to", "the last page."];
  const pages = body.map((text, i) => [line(`Journal of Tests, page ${i + 1}`, 800), line("Body text that", 700), line(text, 688), line(`${i + 1}`, 30)]);
  const text = pdfText(pages);
  expect(text).toBe("Body text that starts here and Body text that goes over to Body text that the last page.");
});

it("keeps short documents whole", () => {
  expect(pdfText([[line("One line", 700)]])).toBe("One line");
  expect(pdfText([[]])).toBe("");
});
