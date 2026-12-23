import { describe, expect, it } from "vitest";
import { inOrder, nextReady, isAudioFile, isPdf, orderAfterMove, type QueueItem, titleFromFileName, titleFromText } from "../src/library/items";

const ready = (id: string, order: number): QueueItem => ({
  id,
  order,
  updatedAt: 0,
  link: null,
  state: "ready",
  media: { type: "article", title: id, source: "", text: id, lang: null },
});
const failed = (id: string, order: number): QueueItem => ({
  id,
  order,
  updatedAt: 0,
  link: "x",
  state: "failed",
  failure: { code: "no-text", message: "" },
});

describe("queue order", () => {
  it("moves items one place at a time, and stops at the ends", () => {
    let items = [ready("a", 1), ready("b", 2), ready("c", 3)];
    const move = (id: string, direction: -1 | 1) => {
      const order = orderAfterMove(items, id, direction);
      if (order === null) return false;
      items = inOrder(items.map((item) => (item.id === id ? { ...item, order } : item)));
      return true;
    };
    const ids = () => items.map((item) => item.id).join("");
    expect(move("c", -1) && ids()).toBe("acb");
    expect(move("c", -1) && ids()).toBe("cab");
    expect(move("c", -1)).toBe(false);
    expect(move("a", 1) && ids()).toBe("cba");
    expect(move("a", 1)).toBe(false);
  });

  it("finds the next playable item, skipping cards that can't play", () => {
    const items = [ready("a", 1), failed("b", 2), ready("c", 3)];
    expect(nextReady(items, "a")?.id).toBe("c");
    expect(nextReady(items, "c")).toBeNull();
  });
});

it("titles pasted text from its first line", () => {
  expect(titleFromText("\n  A headline \nBody")).toBe("A headline");
  const title = titleFromText("word ".repeat(60));
  expect(title.length).toBeLessThanOrEqual(121);
  expect(title.endsWith("word…")).toBe(true);
});

it("recognises audio files by type or by name, and titles them", () => {
  expect(isAudioFile({ name: "a.bin", type: "audio/mpeg" })).toBe(true);
  expect(isAudioFile({ name: "Talk.M4A", type: "" })).toBe(true);
  expect(isAudioFile({ name: "paper.pdf", type: "application/pdf" })).toBe(false);
  expect(isPdf({ name: "Paper.PDF", type: "" })).toBe(true);
  expect(titleFromFileName("my_first-talk.mp3")).toBe("My first talk");
});
