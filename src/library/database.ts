import { type DBSchema, openDB } from "idb";
import type { ListChange } from "../../shared/types";
import type { Bookmark } from "../player/engine";
import type { QueueItem } from "./items";

/** How far an item has been played, kept on this device only. */
export interface Progress extends Partial<Bookmark> {
  /** The length found while playing, when it is better than what the source said. */
  length?: number;
}

export interface Settings {
  currentId: string | null;
  rate: number;
  /** This browser has been signed in as the owner, so it shows its queue even while offline or signed out. */
  isOwner: boolean;
  /** The newest list revision received from the server. */
  revision: number;
}

interface Schema extends DBSchema {
  items: { key: string; value: QueueItem };
  progress: { key: string; value: Progress };
  settings: { key: string; value: Partial<Settings> };
  /** Changes the server hasn't confirmed yet. */
  outbox: { key: string; value: ListChange };
  /** Files the owner added from this device, by item id. */
  files: { key: string; value: Blob };
}

const connect = () =>
  openDB<Schema>("synth", 1, {
    upgrade(db) {
      db.createObjectStore("items", { keyPath: "id" });
      db.createObjectStore("progress");
      db.createObjectStore("settings");
      db.createObjectStore("outbox", { keyPath: "id" });
      db.createObjectStore("files");
    },
  });

export type Database = Awaited<ReturnType<typeof connect>>;

let connection: ReturnType<typeof connect> | null = null;
export const database = () => (connection ??= connect());
