import { Observable } from "../lib/observable";
import { isReady, nextReady, type ReadyItem } from "../library/items";
import type { Library } from "../library/library";
import type { createEngine } from "./create-engine";
import type { Engine, EngineStatus } from "./engine";

export const RATES = [0.75, 1, 1.25, 1.5, 1.75, 2];
export const SKIP_BACK = 15;
export const SKIP_FORWARD = 30;
const SAVE_EVERY_MS = 5000;
/** Stopping this close to the end counts as finished, so the item starts over next time. */
const NEARLY_DONE = 5;

/**
 * The one player behind every control: the bar, the cards, the keyboard, and the phone's lock screen.
 * It plays the library's current item through an engine and doesn't know which kind it is.
 */
export class Player extends Observable {
  item: ReadyItem | null = null;
  #engine: Engine | null = null;
  #lastSave = 0;

  constructor(
    private readonly library: Library,
    private readonly audio: HTMLAudioElement,
    private readonly stage: HTMLElement,
    private readonly makeEngine: typeof createEngine,
  ) {
    super();
    this.#connectMediaSession();
    library.subscribe(this.#followLibrary);
    const saveNow = () => this.#save();
    addEventListener("pagehide", saveNow);
    document.addEventListener("visibilitychange", () => document.hidden && saveNow());
    this.#followLibrary();
  }

  get status(): EngineStatus | null {
    return this.#engine?.status ?? null;
  }

  get rate() {
    return this.library.settings.rate;
  }

  /** Playing, or trying to. */
  get active() {
    return this.status?.phase === "playing" || this.status?.phase === "preparing";
  }

  /** Plays or pauses the given item, or the current one. */
  toggle(id = this.item?.id) {
    if (id === undefined) return;
    if (id === this.item?.id && this.active) return this.pause();
    this.play(id);
  }

  play(id = this.item?.id) {
    const item = this.library.get(id ?? null);
    if (!isReady(item)) return;
    // A failed engine can't recover, so trying again means a new one.
    if (item.id !== this.item?.id || this.status?.phase === "failed") this.#open(item);
    this.#engine?.play();
  }

  pause() {
    this.#engine?.pause();
    this.#save();
  }

  seek(seconds: number) {
    const { length } = this.status ?? {};
    this.#engine?.seek(Math.max(0, Math.min(seconds, length ?? Infinity)));
    this.#save();
  }

  skip(seconds: number) {
    if (this.status) this.seek(this.status.position + seconds);
  }

  setRate(rate: number) {
    this.library.saveSettings({ rate });
    this.#engine?.setRate(rate);
    this.#updateMediaSession();
    this.changed();
  }

  skipWaiting() {
    this.#engine?.skipWaiting();
  }

  #open(item: ReadyItem) {
    this.#save();
    this.#engine?.dispose();
    this.#engine = null;
    this.item = item;
    const { seconds, sentence } = this.library.progressOf(item.id);
    const engine: Engine = this.makeEngine(this.library.playable(item), {
      audio: this.audio,
      stage: this.stage,
      startAt: seconds === undefined ? null : { seconds, sentence },
      rate: this.rate,
      onChange: () => engine === this.#engine && this.#engineChanged(),
      onEnded: () => engine === this.#engine && this.#playNext(),
    });
    this.#engine = engine;
    if (this.library.settings.currentId !== item.id) this.library.saveSettings({ currentId: item.id });
    this.#engineChanged();
  }

  #close() {
    this.#engine?.dispose();
    this.#engine = null;
    this.item = null;
    this.#updateMediaSession();
    this.changed();
  }

  /** Keeps a current item chosen as the queue changes: the remembered one, or else the first that can play. */
  #followLibrary = () => {
    const { library } = this;
    if (!library.loaded) return;
    const current = library.get(this.item?.id ?? null);
    if (isReady(current)) {
      this.item = current;
      return;
    }
    const remembered = library.get(library.settings.currentId);
    const next = isReady(remembered) ? remembered : library.items.find(isReady);
    if (next) this.#open(next);
    else if (this.item) this.#close();
  };

  #engineChanged() {
    if (this.status?.phase === "playing" && Date.now() - this.#lastSave > SAVE_EVERY_MS) this.#save();
    this.#updateMediaSession();
    this.changed();
  }

  #playNext() {
    if (!this.item) return;
    const { length } = this.status ?? {};
    this.library.saveProgress(this.item.id, length ? { length } : {});
    const next = nextReady(this.library.items, this.item.id);
    if (next) {
      // Already saved as finished; opening the next item must not save the old position again.
      this.item = null;
      this.play(next.id);
    } else {
      this.#open(this.item);
    }
  }

  #save() {
    if (!this.item || !this.#engine || !this.status) return;
    const { position, length, estimated } = this.status;
    if (this.status.phase === "failed") return;
    this.#lastSave = Date.now();
    const known = length && !estimated ? { length } : {};
    const finished = length !== null && !estimated && position > length - NEARLY_DONE;
    this.library.saveProgress(this.item.id, finished ? known : { ...known, ...this.#engine.bookmark() });
  }

  #connectMediaSession() {
    if (!("mediaSession" in navigator)) return;
    const actions: Partial<Record<MediaSessionAction, MediaSessionActionHandler>> = {
      play: () => this.play(),
      pause: () => this.pause(),
      stop: () => this.pause(),
      seekbackward: ({ seekOffset }) => this.skip(-(seekOffset ?? SKIP_BACK)),
      seekforward: ({ seekOffset }) => this.skip(seekOffset ?? SKIP_FORWARD),
      seekto: ({ seekTime }) => seekTime !== undefined && this.seek(seekTime),
    };
    for (const [action, handler] of Object.entries(actions)) {
      try {
        navigator.mediaSession.setActionHandler(action as MediaSessionAction, handler);
      } catch {
        // This browser doesn't know this control.
      }
    }
  }

  #updateMediaSession() {
    if (!("mediaSession" in navigator)) return;
    const session = navigator.mediaSession;
    const { item, status } = this;
    if (!item || !status) {
      session.metadata = null;
      session.playbackState = "none";
      return;
    }
    const { title, source } = item.media;
    if (session.metadata?.title !== title || session.metadata.artist !== source) {
      const artwork = [{ src: "/icon-512.png", sizes: "512x512", type: "image/png" }];
      session.metadata = new MediaMetadata({ title, artist: source, album: "Synth", artwork });
    }
    session.playbackState = this.active ? "playing" : "paused";
    if (status.length && Number.isFinite(status.length)) {
      const position = Math.min(status.position, status.length);
      session.setPositionState({ duration: status.length, position, playbackRate: this.rate });
    }
  }
}
