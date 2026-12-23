import type { Episode, ListChange, Playable } from "../../shared/types";
import { Observable } from "../lib/observable";
import { type Database, database, type Progress, type Settings } from "./database";
import { inOrder, isAudioFile, isPdf, isReady, orderAfterMove, type QueueItem, type ReadyItem, titleFromFileName, titleFromText } from "./items";
import { PdfProblem, readPdf } from "../pdf/read-pdf";
import { type Server, ServerProblem, server } from "./server";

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

  #items = new Map<string, QueueItem>();
  #progress = new Map<string, Progress>();
  /** Kept ready, because playing has to begin during the tap itself. These only point at the stored files. */
  #files = new Map<string, Blob>();
  #fileUrls = new Map<string, string>();
  #sorted: QueueItem[] = [];
  #db!: Database;
  #syncing: Promise<void> | null = null;
  #syncAgain = false;

  constructor(
    private readonly source: Server = server,
    private readonly openDatabase: () => Promise<Database> = database,
  ) {
    super();
  }

  get items(): QueueItem[] {
    return this.#sorted;
  }

  get = (id: string | null) => (id === null ? undefined : this.#items.get(id));
  progressOf = (id: string): Progress => this.#progress.get(id) ?? {};

  async load() {
    this.#db = await this.openDatabase();
    const [items, progressKeys, progress, settings, fileKeys, files] = await Promise.all([
      this.#db.getAll("items"),
      this.#db.getAllKeys("progress"),
      this.#db.getAll("progress"),
      this.#db.get("settings", "settings"),
      this.#db.getAllKeys("files"),
      this.#db.getAll("files"),
    ]);
    this.settings = { ...this.settings, ...settings };
    this.#items = new Map(items.map((item) => [item.id, item]));
    this.#progress = new Map(progress.map((value, i) => [progressKeys[i], value]));
    this.#files = new Map(files.map((file, i) => [fileKeys[i], file]));
    this.loaded = true;
    this.#refresh();

    addEventListener("online", () => void this.sync());
    document.addEventListener("visibilitychange", () => !document.hidden && void this.sync());
    await this.sync();
    // Links whose reading was cut off when the app closed.
    for (const item of items) if (item.state === "loading") void this.#read(item);
  }

  addLink(link: string): string {
    const item: QueueItem = { ...this.#newEntry(), link, state: "loading" };
    this.#put(item);
    void this.#read(item);
    return item.id;
  }

  /** Adds a file from this device. Answers false when it is of a kind that can't be played. */
  async addFile(file: File): Promise<boolean> {
    if (isPdf(file)) {
      void this.#readPdf(file);
      return true;
    }
    if (!isAudioFile(file)) return false;
    // Asks the browser not to clear the app's storage when space runs low.
    void navigator.storage?.persist?.();
    const entry = this.#newEntry();
    await this.#db.put("files", file, entry.id);
    this.#files.set(entry.id, file);
    const media: Playable = {
      type: "audio",
      title: titleFromFileName(file.name),
      source: "On this device",
      length: null,
      audioUrl: "",
      episode: false,
    };
    this.#put({ ...entry, link: null, onDevice: true, state: "ready", media });
    return true;
  }

  /** The item's media, with an address for its file if it was added from this device. */
  playable({ id, media, onDevice }: ReadyItem): Playable {
    const file = this.#files.get(id);
    if (!onDevice || !file || media.type !== "audio") return media;
    const audioUrl = this.#fileUrls.get(id) ?? URL.createObjectURL(file);
    this.#fileUrls.set(id, audioUrl);
    return { ...media, audioUrl };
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
    if (isReady(item) && !item.onDevice) this.#share({ id, updatedAt: Date.now(), removed: true });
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
      const { revision, changes } = await this.source.syncList({ since: this.settings.revision, changes: sent });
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
      const result = await this.source.readLink(link ?? "");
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

  /** Keeps the PDF's text, not the file. */
  async #readPdf(file: File) {
    const fileName = titleFromFileName(file.name);
    const item: QueueItem = { ...this.#newEntry(), link: null, onDevice: true, fileName, state: "loading" };
    // Not stored yet: if the app closes now, the file is out of reach.
    this.#items.set(item.id, item);
    this.#refresh();
    let next: QueueItem;
    try {
      next = { ...item, state: "ready", media: await readPdf(file, fileName) };
    } catch (error) {
      if (!(error instanceof PdfProblem)) throw error;
      next = { ...item, state: "failed", failure: { code: "bad-file", message: error.message } };
    }
    const current = this.get(item.id);
    if (current?.state === "loading") this.#put({ ...next, order: current.order, updatedAt: Date.now() });
  }

  #newEntry() {
    const last = this.#sorted[this.#sorted.length - 1];
    return { id: crypto.randomUUID(), order: (last?.order ?? 0) + 1, updatedAt: Date.now() };
  }

  #put(item: QueueItem) {
    this.#items.set(item.id, item);
    void this.#db.put("items", item);
    if (isReady(item) && !item.onDevice) {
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
    void this.#db.delete("files", id);
    URL.revokeObjectURL(this.#fileUrls.get(id) ?? "");
    this.#fileUrls.delete(id);
    this.#files.delete(id);
  }

  #share(change: ListChange) {
    void this.#db.put("outbox", change).then(() => this.sync());
  }

  #refresh() {
    this.#sorted = inOrder(this.#items.values());
    this.changed();
  }
}
