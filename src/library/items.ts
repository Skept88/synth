import type { Feed, Playable, ReadFailure } from "../../shared/types";

interface Base {
  id: string;
  order: number;
  updatedAt: number;
  /** The link it came from, or null for pasted text. */
  link: string | null;
}

/** An entry of the queue. Only entries with media are shared between devices. */
export type QueueItem = Base &
  (
    | { state: "loading" }
    | { state: "ready"; media: Playable }
    /** A podcast whose episode hasn't been picked yet. */
    | { state: "choosing"; feed: Feed }
    | { state: "failed"; failure: Pick<ReadFailure, "message"> & { code: ReadFailure["code"] | "offline" | "signed-out" } }
  );

export type ReadyItem = Extract<QueueItem, { state: "ready" }>;

export const isReady = (item: QueueItem | undefined): item is ReadyItem => item?.state === "ready";

export const inOrder = (items: Iterable<QueueItem>) => [...items].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));

/** The order number that moves an item one place earlier or later, or null when it is already at that end. */
export function orderAfterMove(sorted: QueueItem[], id: string, direction: -1 | 1): number | null {
  const from = sorted.findIndex((item) => item.id === id);
  const neighbour = sorted[from + direction];
  if (from < 0 || !neighbour) return null;
  const beyond = sorted[from + 2 * direction];
  return beyond ? (neighbour.order + beyond.order) / 2 : neighbour.order + direction;
}

/** The next playable item after the given one, skipping cards that can't play. */
export function nextReady(sorted: QueueItem[], id: string): ReadyItem | null {
  const from = sorted.findIndex((item) => item.id === id);
  return sorted.slice(from + 1).find(isReady) ?? null;
}

/** Splits pasted text into a title, from its first line, and the text to read. */
export function titleFromText(text: string): string {
  const firstLine = text.trim().split("\n", 1)[0].trim();
  if (firstLine.length <= 120) return firstLine;
  return `${firstLine.slice(0, 120).replace(/\s+\S*$/, "")}…`;
}
