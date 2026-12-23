import type { Audio as AudioMedia } from "../../shared/types";
import { Engine, TAP_TO_PLAY, type EngineContext } from "./engine";

/** Plays a real audio file straight from its own address. */
export class AudioEngine extends Engine {
  #audio: HTMLAudioElement;
  #cleanup = new AbortController();
  #wanted = false;
  /** A place to jump to as soon as the file's details have loaded. */
  #pendingSeek: number | null;

  constructor(media: AudioMedia, { audio, startAt, rate, ...events }: EngineContext) {
    super(events, startAt);
    this.#audio = audio;
    this.#pendingSeek = startAt?.seconds ?? null;
    this.status.length = media.length;

    const on = (type: keyof HTMLMediaElementEventMap, listener: () => void) =>
      audio.addEventListener(type, listener, { signal: this.#cleanup.signal });

    on("loadedmetadata", () => {
      if (this.#pendingSeek !== null) audio.currentTime = this.#pendingSeek;
      this.#pendingSeek = null;
    });
    on("durationchange", () => {
      if (Number.isFinite(audio.duration)) this.update({ length: audio.duration });
    });
    on("timeupdate", () => {
      if (this.#pendingSeek === null) this.update({ position: audio.currentTime });
    });
    on("playing", () => this.update({ phase: "playing", waitingFor: null, problem: null }));
    on("waiting", () => this.#wait());
    on("pause", () => {
      // Also happens from outside, such as a phone call or unplugged headphones.
      if (audio.ended || this.status.phase === "failed") return;
      this.#wanted = false;
      this.update({ phase: "paused", waitingFor: null });
    });
    on("ended", () => {
      this.#wanted = false;
      this.update({ phase: "paused", waitingFor: null });
      this.events.onEnded();
    });
    on("error", () => {
      this.#wanted = false;
      this.update({ phase: "failed", waitingFor: null, problem: describe(audio.error) });
    });

    audio.loop = false;
    audio.preload = "metadata";
    // A page served over https may not load http audio, and nearly every host offers both.
    audio.src = location.protocol === "https:" ? media.audioUrl.replace(/^http:/, "https:") : media.audioUrl;
    this.setRate(rate);
  }

  play() {
    this.#wanted = true;
    if (this.#audio.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) this.#wait();
    this.#audio.play().catch((error: DOMException) => {
      if (error.name !== "NotAllowedError" || this.#cleanup.signal.aborted) return;
      this.#wanted = false;
      this.update({ phase: "blocked", waitingFor: null, problem: TAP_TO_PLAY });
    });
  }

  pause() {
    this.#wanted = false;
    this.#audio.pause();
    this.update({ phase: "paused", waitingFor: null });
  }

  seek(seconds: number) {
    if (this.#audio.readyState >= HTMLMediaElement.HAVE_METADATA) this.#audio.currentTime = seconds;
    else this.#pendingSeek = seconds;
    this.update({ position: seconds });
  }

  setRate(rate: number) {
    this.#audio.defaultPlaybackRate = rate;
    this.#audio.playbackRate = rate;
  }

  dispose() {
    this.#cleanup.abort();
    this.#audio.pause();
  }

  #wait() {
    if (this.#wanted) this.update({ phase: "preparing", waitingFor: { label: "Loading audio", done: null, canSkip: false } });
  }
}

function describe(error: MediaError | null): string {
  if (!navigator.onLine) return "This plays from the internet, and you’re offline.";
  if (error?.code === MediaError.MEDIA_ERR_DECODE) return "This audio file is damaged.";
  return "This audio couldn’t be loaded. Its site may be down, or may not allow playing it elsewhere.";
}
