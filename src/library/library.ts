import type { Episode, ListChange, Playable, PublicLink } from "../../shared/types";
import { Observable } from "../lib/observable";
import { type Database, database, type Progress, type Settings } from "./database";
import { inOrder, isReady, orderAfterMove, type QueueItem, titleFromText } from "./items";
import { publicLinks, readLink, ServerProblem, syncList } from "./server";

export type Connection =
  /** Not known yet. */
  | "checking"
  | "signed-in"
  | "signed-out"
  | "offline";

/** The queue and everything remembered about it: stored on this device, and shared between the owner's devices. */
export class Library extends Observable {
  loaded = false;
  connection: Connection = "checking";
  settings: Settings = { currentId: null, rate: 1, isOwner: false, revision: 0 };
  /** The owner's links, for visitors, when the owner shares them. */
  shared: PublicLink[] = [];

  #items = new Map<string, QueueItem>();
  #progress = new Map<string, Progress>();
  #sorted: QueueItem[] = [];
  #db!: Database;
  #syncing: Promise<void> | null = null;
  #syncAgain = false;

  get items(): QueueItem[] {
    return this.#sorted;
  }

  get = (id: string | null) => (id === null ? undefined : this.#items.get(id));
  progressOf = (id: string): Progress => this.#progress.get(id) ?? {};

  async load() {
    this.#db = await database();
    const [items, progressKeys, progress, settings] = await Promise.all([
      this.#db.getAll("items"),
      this.#db.getAllKeys("progress"),
      this.#db.getAll("progress"),
      this.#db.get("settings", "settings"),
    ]);
    this.settings = { ...this.settings, ...settings };
    this.#items = new Map(items.map((item) => [item.id, item]));
    this.#progress = new Map(progress.map((value, i) => [progressKeys[i], value]));
    this.loaded = true;
    this.#refresh();

    addEventListener("online", () => void this.sync());
    document.addEventListener("visibilitychange", () => !document.hidden && void this.sync());
    await this.sync();
    if (!this.settings.isOwner) this.shared = await publicLinks().catch(() => []);
    this.changed();
    // Links whose reading was cut off when the app closed.
    for (const item of items) if (item.state === "loading") void this.#read(item);
  }

  addLink(link: string): string {
    const item: QueueItem = { ...this.#newEntry(), link, state: "loading" };
    this.#put(item);
    void this.#read(item);
    return item.id;
  }

  /** Adds pasted text, in place of the card it was pasted for if there is one. */
  addText(text: string, replaceId: string | null): string {
    const base = this.get(replaceId) ?? this.#newEntry();
    const clean = text.trim();
    const media: Playable = { type: "article", title: titleFromText(clean), source: "Pasted text", text: clean, lang: null };
    const { id, order } = base;
    this.#put({ id, order, updatedAt: Date.now(), link: null, state: "ready", media });
    return id;
  }

  retry(id: string) {
    const item = this.get(id);
    if (!item?.link) return;
    const { order, link } = item;
    const again: QueueItem = { id, order, link, updatedAt: Date.now(), state: "loading" };
    this.#put(again);
    void this.#read(again);
  }

  pickEpisode(id: string, episode: Episode) {
    const item = this.get(id);
    if (item?.state !== "choosing") return;
    const { title, audioUrl, length } = episode;
    const { order, link, feed } = item;
    const media: Playable = { type: "audio", title, source: feed.title, length, audioUrl, episode: true };
    this.#put({ id, order, link, updatedAt: Date.now(), state: "ready", media });
  }

  move(id: string, direction: -1 | 1) {
    const item = this.get(id);
    const order = orderAfterMove(this.#sorted, id, direction);
    if (item && order !== null) this.#put({ ...item, order, updatedAt: Date.now() });
  }

  remove(id: string) {
    const item = this.get(id);
    if (!item) return;
    this.#forget(id);
    if (isReady(item)) this.#share({ id, updatedAt: Date.now(), removed: true });
    this.#refresh();
  }

  saveProgress(id: string, progress: Progress) {
    if (!this.#items.has(id)) return;
    this.#progress.set(id, progress);
    void this.#db.put("progress", progress, id);
  }

  saveSettings(change: Partial<Settings>) {
    this.settings = { ...this.settings, ...change };
    void this.#db.put("settings", this.settings, "settings");
    this.changed();
  }

  /** Exchanges changes with the server. Works as the sign-in check too. */
  sync(): Promise<void> {
    if (this.#syncing) {
      this.#syncAgain = true;
      return this.#syncing;
    }
    this.#syncing = this.#exchange().finally(() => {
      this.#syncing = null;
      if (this.#syncAgain) {
        this.#syncAgain = false;
        void this.sync();
      }
    });
    return this.#syncing;
  }

  async #exchange() {
    try {
      const sent = await this.#db.getAll("outbox");
      const { revision, changes } = await syncList({ since: this.settings.revision, changes: sent });
      for (const change of sent) {
        const waiting = await this.#db.get("outbox", change.id);
        if (waiting?.updatedAt === change.updatedAt) await this.#db.delete("outbox", change.id);
      }
      for (const change of changes) await this.#receive(change);
      this.connection = "signed-in";
      this.saveSettings({ revision, isOwner: true });
      this.#refresh();
    } catch (error) {
      if (!(error instanceof ServerProblem)) throw error;
      this.connection = error.reason;
      this.changed();
    }
  }

  async #receive(change: ListChange) {
    const known = this.#items.get(change.id)?.updatedAt ?? (await this.#db.get("outbox", change.id))?.updatedAt ?? 0;
    if (change.updatedAt <= known) return;
    if ("removed" in change) return this.#forget(change.id);
    const item: QueueItem = { ...change, state: "ready" };
    this.#items.set(item.id, item);
    await this.#db.put("items", item);
  }

  async #read(item: QueueItem & { state: "loading" }) {
    const { id, link } = item;
    let next: QueueItem;
    try {
      const result = await readLink(link ?? "");
      if (result.type === "error") next = { ...item, state: "failed", failure: { code: result.code, message: result.message } };
      else if (result.type === "feed") next = { ...item, state: "choosing", feed: result };
      else next = { ...item, state: "ready", media: result };
    } catch (error) {
      const signedOut = error instanceof ServerProblem && error.reason === "signed-out";
      if (signedOut) this.connection = "signed-out";
      next = {
        ...item,
        state: "failed",
        failure: signedOut
          ? { code: "signed-out", message: "You’re signed out, so new links can’t be read." }
          : { code: "offline", message: "New links need the internet, and the app can’t reach it right now." },
      };
    }
    // The card may have been removed, moved or replaced in the meantime.
    const current = this.get(id);
    if (current?.state !== "loading") return;
    this.#put({ ...next, order: current.order, updatedAt: Date.now() });
  }

  #newEntry() {
    const last = this.#sorted[this.#sorted.length - 1];
    return { id: crypto.randomUUID(), order: (last?.order ?? 0) + 1, updatedAt: Date.now() };
  }

  #put(item: QueueItem) {
    this.#items.set(item.id, item);
    void this.#db.put("items", item);
    if (isReady(item)) {
      const { id, order, updatedAt, link, media } = item;
      this.#share({ id, order, updatedAt, link, media });
    }
    this.#refresh();
  }

  #forget(id: string) {
    this.#items.delete(id);
    this.#progress.delete(id);
    void this.#db.delete("items", id);
    void this.#db.delete("progress", id);
  }

  #share(change: ListChange) {
    void this.#db.put("outbox", change).then(() => this.sync());
  }

  #refresh() {
    this.#sorted = inOrder(this.#items.values());
    this.changed();
  }
}
