import type { Article, Audio, Playable, ReadResult } from "../../shared/types";
import { siteOf } from "../components/format";
import type { Database } from "../library/database";
import type { QueueItem } from "../library/items";
import { Library } from "../library/library";
import { Engine, type EngineContext } from "../player/engine";
import { articleSpeech } from "../speech/article-speech";
import { estimateLength } from "../speech/timeline";

/** The same queue and player as the real app, with made-up items, no sound, and nothing kept or sent. */

const episode = (title: string, source: string, length: number): Audio => ({
  type: "audio",
  title,
  source,
  length,
  audioUrl: "",
  episode: true,
});

const article = (title: string, source: string, words: number): Article => ({
  type: "article",
  title,
  source,
  // Only its length matters here; the demo never speaks it.
  text: "The words of this sample stand in for an article. ".repeat(words / 10),
  lang: "en",
});

const SAMPLES: Playable[] = [
  episode("Why most habit plans fail by week three", "Sample podcast", 724),
  article("A plain guide to sleeping through the night", "Sample blog", 1000),
  episode("Building alone without burning out", "Sample podcast", 2286),
];

export function createDemoLibrary(): Library {
  const items = SAMPLES.map(
    (media, i): QueueItem => ({ id: `sample-${i}`, order: i, updatedAt: 0, link: null, state: "ready", media }),
  );
  const source = {
    readLink: async (link: string): Promise<ReadResult> => {
      await new Promise((resolve) => setTimeout(resolve, 900));
      return article(`Your link from ${siteOf(link)}`, "Demo", 800);
    },
    syncList: async () => ({ revision: 0, changes: [] }),
  };
  return new Library(source, async () => memoryDatabase(items));
}

/** Stands in for the browser's database and forgets everything when the page closes. */
function memoryDatabase(items: QueueItem[]): Database {
  const memory = {
    getAll: async (store: string) => (store === "items" ? items : []),
    getAllKeys: async () => [],
    get: async () => undefined,
    put: async () => undefined,
    delete: async () => undefined,
  };
  return memory as unknown as Database;
}

export const createDemoEngine = (media: Playable, context: EngineContext): Engine => new SimulatedEngine(media, context);

const TICK_MS = 250;
const UNKNOWN_LENGTH = 180;

/** Moves the position along without making a sound. */
class SimulatedEngine extends Engine {
  #rate: number;
  #timer: ReturnType<typeof setInterval> | undefined;

  constructor(media: Playable, { startAt, rate, ...events }: EngineContext) {
    super(events, startAt);
    this.#rate = rate;
    this.status.estimated = media.type === "article";
    this.status.length =
      media.type === "article" ? estimateLength(articleSpeech(media).sentences) : (media.length ?? UNKNOWN_LENGTH);
  }

  play() {
    clearInterval(this.#timer);
    this.#timer = setInterval(() => this.#advance(), TICK_MS);
    this.update({ phase: "playing" });
  }

  pause() {
    clearInterval(this.#timer);
    this.update({ phase: "paused" });
  }

  seek(seconds: number) {
    this.update({ position: seconds });
  }

  setRate(rate: number) {
    this.#rate = rate;
  }

  dispose() {
    clearInterval(this.#timer);
  }

  #advance() {
    const { position, length } = this.status;
    const next = position + (TICK_MS / 1000) * this.#rate;
    if (next < length!) return this.update({ position: next });
    this.pause();
    this.events.onEnded();
  }
}
