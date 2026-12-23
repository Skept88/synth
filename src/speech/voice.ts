export interface VoiceRequest {
  id: number;
  text: string;
  /** Where the speech runtime's files are. */
  runtime: string;
}

export type VoiceReply =
  | { id: number; samples: Int16Array<ArrayBuffer>; sampleRate: number }
  | { id: number; error: string }
  | { loaded: number; total: number };

export interface Speech {
  samples: Int16Array<ArrayBuffer>;
  sampleRate: number;
}

/** Languages the natural voice (Kokoro, through kokoro-js) can pronounce. */
export const NATURAL_VOICE_LANGUAGES = ["en"];

/** What this browser has shown about the natural voice, kept so that trouble isn't repeated on every visit. */
type Memory = { state: "ready" } | { state: "starting" } | { state: "slow" | "failed"; at: number };
const MEMORY_KEY = "synth.voice";
const RETRY_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
/** A device that stays silent this long is stuck; even a slow processor finishes a sentence sooner. */
const STUCK_AFTER_MS = 120_000;

const remember = (memory: Memory | null) =>
  memory ? localStorage.setItem(MEMORY_KEY, JSON.stringify(memory)) : localStorage.removeItem(MEMORY_KEY);
const recall = (): Memory | null => JSON.parse(localStorage.getItem(MEMORY_KEY) ?? "null");

/** The natural voice. It is a large download, so it starts on first use and is shared by all items. */
class NaturalVoice {
  onDownload: ((loaded: number, total: number) => void) | null = null;
  /** Whether the graphics chip can run the voice; assumed so until `checkDevice` has looked. */
  hasGpu = true;
  #worker: Worker | null = null;
  #stuckTimer: ReturnType<typeof setTimeout> | undefined;
  #nextId = 0;
  #waiting = new Map<number, { resolve: (speech: Speech) => void; reject: (error: Error) => void }>();

  /** Whether the voice has already been downloaded and has spoken in this browser. */
  get ready() {
    return recall()?.state === "ready";
  }

  /** False where the voice failed, was too slow, or took the whole page down with it, within the last week. */
  get usable() {
    const memory = recall();
    if (memory?.state === "starting" && !this.#worker) {
      // The page ended while the voice was starting and never said goodbye: it ran out of memory.
      this.markUnusable("failed");
      return false;
    }
    if (memory?.state === "slow" || memory?.state === "failed") return Date.now() - memory.at > RETRY_AFTER_MS;
    return typeof WebAssembly === "object";
  }

  async checkDevice() {
    const gpu = (navigator as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
    this.hasGpu = Boolean(await gpu?.requestAdapter().catch(() => null));
  }

  markUnusable(state: "slow" | "failed") {
    remember({ state, at: Date.now() });
    this.stop();
  }

  say(text: string): Promise<Speech> {
    this.#worker ??= this.#start();
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      this.#waiting.set(id, { resolve, reject });
      this.#watch();
      this.#worker?.postMessage({ id, text, runtime: `${location.origin}/ort/` } satisfies VoiceRequest);
    });
  }

  /** Frees the voice's memory; the next `say` starts it again. */
  stop() {
    clearTimeout(this.#stuckTimer);
    this.#worker?.terminate();
    this.#worker = null;
    this.#rejectAll(new Error("The voice was stopped"));
    if (recall()?.state === "starting") remember(null);
  }

  #start(): Worker {
    if (!this.ready) {
      remember({ state: "starting" });
      // Leaving the page on purpose is not a crash.
      addEventListener("pagehide", () => recall()?.state === "starting" && remember(null), { once: true });
    }
    const worker = new Worker(new URL("./voice.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<VoiceReply>) => {
      this.#watch();
      if ("loaded" in data) return this.onDownload?.(data.loaded, data.total);
      const waiting = this.#waiting.get(data.id);
      this.#waiting.delete(data.id);
      if (this.#waiting.size === 0) clearTimeout(this.#stuckTimer);
      if ("error" in data) return waiting?.reject(new Error(data.error));
      if (!this.ready) remember({ state: "ready" });
      waiting?.resolve(data);
    };
    worker.onerror = (event) => this.#rejectAll(new Error(event.message || "The voice couldn't start"));
    return worker;
  }

  #watch() {
    clearTimeout(this.#stuckTimer);
    this.#stuckTimer = setTimeout(() => {
      this.#rejectAll(new Error("The voice stopped answering"));
      this.stop();
    }, STUCK_AFTER_MS);
  }

  #rejectAll(error: Error) {
    for (const { reject } of this.#waiting.values()) reject(error);
    this.#waiting.clear();
  }
}

export const naturalVoice = new NaturalVoice();
