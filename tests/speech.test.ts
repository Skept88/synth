import { describe, expect, it } from "vitest";
import { detectLanguage } from "../src/speech/language";
import { splitSentences } from "../src/speech/sentences";
import { estimateLength, Timeline } from "../src/speech/timeline";
import { toWav } from "../src/speech/wav";

const texts = (text: string, lang = "en") => splitSentences(text, lang).map((s) => s.text);

describe("splitSentences", () => {
  it("splits on sentence ends and marks paragraph ends", () => {
    expect(splitSentences("One. Two!\n\nThree?", "en")).toEqual([
      { text: "One.", endsParagraph: false },
      { text: "Two!", endsParagraph: true },
      { text: "Three?", endsParagraph: true },
    ]);
  });

  it("keeps abbreviations together and drops lines without words", () => {
    expect(texts("I met Dr. Smith today. He was fine.\n\n* * *\n\nEnd.")).toEqual(["I met Dr. Smith today.", "He was fine.", "End."]);
  });

  it("cuts very long sentences without losing words", () => {
    const long = Array.from({ length: 200 }, (_, i) => `word${i}${i % 9 === 0 ? "," : ""}`).join(" ");
    const parts = texts(long);
    expect(parts.length).toBeGreaterThan(3);
    expect(parts.every((part) => part.length <= 280)).toBe(true);
    expect(parts.join(" ")).toBe(long);
    expect(texts("あ".repeat(700), "ja").join("")).toBe("あ".repeat(700));
  });

  it("shortens web addresses", () => {
    expect(texts("See https://www.example.com/a/b?c=1 for more.")).toEqual(["See example.com for more."]);
  });
});

describe("Timeline", () => {
  const sentences = splitSentences("One two three four. Five six seven eight. Nine ten eleven twelve.", "en");

  it("starts from the estimate and corrects itself as speech arrives", () => {
    const timeline = new Timeline(sentences);
    expect(timeline.length).toBeCloseTo(estimateLength(sentences));
    const guessed = timeline.lengthOf(0);
    timeline.setActual(0, guessed * 2);
    expect(timeline.length).toBeCloseTo(guessed * 6);
    expect(timeline.complete).toBe(false);
    timeline.setActual(1, 1);
    timeline.setActual(2, 3);
    expect(timeline.length).toBeCloseTo(guessed * 2 + 4);
    expect(timeline.complete).toBe(true);
  });

  it("finds the sentence and offset for a time, staying in range", () => {
    const timeline = new Timeline(sentences);
    [2, 3, 4].forEach((seconds, i) => timeline.setActual(i, seconds));
    expect(timeline.locate(0)).toEqual({ sentence: 0, offset: 0 });
    expect(timeline.locate(3.5)).toEqual({ sentence: 1, offset: 1.5 });
    expect(timeline.locate(5)).toEqual({ sentence: 2, offset: 0 });
    expect(timeline.locate(99)).toEqual({ sentence: 2, offset: 4 });
    expect(timeline.locate(-5)).toEqual({ sentence: 0, offset: 0 });
  });
});

describe("detectLanguage", () => {
  it.each([
    ["en", "The weather in the north was colder than it is now, and that is not a surprise for the people."],
    ["es", "El tiempo en el norte es más frío que en la capital, y no es una sorpresa para los vecinos."],
    ["fr", "Le temps dans le nord est plus froid que dans la capitale, et ce n’est pas une surprise pour les gens."],
    ["de", "Das Wetter im Norden ist kälter als in der Hauptstadt, und das ist für die Leute nicht neu."],
    ["pt", "O tempo no norte é mais frio do que na capital, e não foi uma surpresa para os moradores."],
    ["ja", "北の天気は首都よりも寒いです。"],
    ["ru", "Погода на севере холоднее, чем в столице."],
  ])("recognises %s even when the page says otherwise", (lang, text) => {
    expect(detectLanguage(text, lang === "en" ? "fr" : "en")).toBe(lang);
  });

  it("uses what the page says when the text is too short to tell", () => {
    expect(detectLanguage("Synth 2000", "it-IT")).toBe("it");
    expect(detectLanguage("Synth 2000", null)).toBe("en");
  });
});

it("toWav writes a valid header", async () => {
  const wav = new DataView(await toWav([new Int16Array(10), new Int16Array(5)]).arrayBuffer());
  expect(wav.byteLength).toBe(44 + 30);
  expect(wav.getUint32(40, true)).toBe(30);
  expect(wav.getUint32(24, true)).toBe(24_000);
});
