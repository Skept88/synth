import type { YouTubeVideo } from "../../shared/types";
import { Engine, type EngineContext } from "./engine";

/** The parts of YouTube's IFrame Player API used here: https://developers.google.com/youtube/iframe_api_reference */
interface YTPlayer {
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  setPlaybackRate(rate: number): void;
  getCurrentTime(): number;
  getDuration(): number;
  destroy(): void;
}
interface YTApi {
  Player: new (element: HTMLElement, options: object) => YTPlayer;
}
declare global {
  interface Window {
    YT?: YTApi;
    onYouTubeIframeAPIReady?: () => void;
  }
}

const State = { ended: 0, playing: 1, paused: 2, buffering: 3 };
const START_TIMEOUT_MS = 4000;
const TAP_THE_VIDEO = "Tap the video to play it. Your browser wants the first tap there.";

let api: Promise<YTApi> | null = null;
function loadApi(): Promise<YTApi> {
  api ??= new Promise((resolve, reject) => {
    window.onYouTubeIframeAPIReady = () => resolve(window.YT!);
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.onerror = () => {
      api = null;
      script.remove();
      reject(new Error("YouTube's player couldn't be loaded"));
    };
    document.head.append(script);
  });
  return api;
}

/** Plays a video in YouTube's own player, which stays visible the whole time, as YouTube's terms require. */
export class YouTubeEngine extends Engine {
  #player: YTPlayer | null = null;
  #cleanup = new AbortController();
  #wanted = false;
  #rate: number;
  #clock: ReturnType<typeof setInterval> | undefined;
  #startTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly video: YouTubeVideo,
    { stage, startAt, rate, ...events }: EngineContext,
  ) {
    super(events, startAt);
    this.#rate = rate;
    // The API replaces this element with its iframe.
    const holder = document.createElement("div");
    stage.replaceChildren(holder);
    this.#cleanup.signal.addEventListener("abort", () => stage.replaceChildren());
    // YouTube's terms don't allow playing while its player is out of sight.
    document.addEventListener("visibilitychange", () => document.hidden && this.pause(), { signal: this.#cleanup.signal });
    this.#load(holder).catch(() => {
      if (this.#cleanup.signal.aborted) return;
      stage.replaceChildren();
      const problem = navigator.onLine ? "YouTube’s player couldn’t be loaded." : "YouTube needs the internet, and you’re offline.";
      this.update({ phase: "failed", waitingFor: null, problem });
    });
  }

  play() {
    this.#wanted = true;
    this.update({ phase: "preparing", problem: null, waitingFor: { label: "Starting YouTube", done: null, canSkip: false } });
    if (!this.#player) return;
    this.#player.playVideo();
    clearTimeout(this.#startTimer);
    this.#startTimer = setTimeout(() => this.status.phase === "preparing" && this.#blocked(), START_TIMEOUT_MS);
  }

  pause() {
    this.#wanted = false;
    clearTimeout(this.#startTimer);
    this.#player?.pauseVideo();
    if (this.status.phase !== "failed") this.update({ phase: "paused", waitingFor: null });
  }

  seek(seconds: number) {
    this.#player?.seekTo(seconds, true);
    this.update({ position: seconds });
  }

  setRate(rate: number) {
    this.#rate = rate;
    this.#player?.setPlaybackRate(rate);
  }

  dispose() {
    clearInterval(this.#clock);
    clearTimeout(this.#startTimer);
    this.#player?.destroy();
    this.#cleanup.abort();
  }

  async #load(holder: HTMLElement) {
    const { Player } = await loadApi();
    if (this.#cleanup.signal.aborted) return;
    const player = new Player(holder, {
      videoId: this.video.videoId,
      width: "100%",
      height: "100%",
      playerVars: { playsinline: 1, start: Math.floor(this.status.position), origin: location.origin },
      events: {
        onReady: () => {
          this.#player = player;
          this.update({ length: player.getDuration() || null });
          player.setPlaybackRate(this.#rate);
          if (this.#wanted) this.play();
        },
        onStateChange: ({ data }: { data: number }) => this.#stateChanged(data),
        onAutoplayBlocked: () => this.#blocked(),
        onError: ({ data }: { data: number }) => this.#failed(data),
      },
    });
  }

  #stateChanged(state: number) {
    clearInterval(this.#clock);
    if (state === State.playing) {
      clearTimeout(this.#startTimer);
      this.#wanted = true;
      const report = () =>
        this.update({
          phase: "playing",
          waitingFor: null,
          problem: null,
          position: this.#player?.getCurrentTime() ?? 0,
          length: this.#player?.getDuration() || null,
        });
      report();
      this.#clock = setInterval(report, 500);
    } else if (state === State.paused) {
      this.#wanted = false;
      this.update({ phase: "paused", waitingFor: null });
    } else if (state === State.buffering && this.#wanted) {
      // It has started, however slow the connection is.
      clearTimeout(this.#startTimer);
      this.update({ phase: "preparing", waitingFor: { label: "Loading video", done: null, canSkip: false } });
    } else if (state === State.ended) {
      this.#wanted = false;
      this.update({ phase: "paused", waitingFor: null });
      this.events.onEnded();
    }
  }

  #blocked() {
    clearTimeout(this.#startTimer);
    this.#wanted = false;
    this.update({ phase: "blocked", waitingFor: null, problem: TAP_THE_VIDEO });
  }

  #failed(code: number) {
    clearTimeout(this.#startTimer);
    const problem =
      code === 101 || code === 150
        ? "The owner of this video only allows it to play on YouTube itself."
        : code === 100
          ? "YouTube says this video is private or was removed."
          : `YouTube couldn’t play this video (error ${code}).`;
    this.update({ phase: "failed", waitingFor: null, problem });
  }
}
