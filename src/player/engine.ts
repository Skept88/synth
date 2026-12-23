/** Where to pick an item up again. Read-aloud resumes at a sentence, everything else at a time. */
export interface Bookmark {
  seconds: number;
  sentence?: number;
}

export type Phase =
  | "paused"
  /** Asked to play, waiting for data, a voice or a video. */
  | "preparing"
  | "playing"
  /** The browser refused to start without a tap. */
  | "blocked"
  | "failed";

export interface EngineStatus {
  phase: Phase;
  /** Seconds. */
  position: number;
  /** Seconds, or null while unknown. */
  length: number | null;
  /** True while the length is a guess. */
  estimated: boolean;
  /** What is being waited for, with a share of 1 when that can be measured. */
  waitingFor: { label: string; done: number | null; canSkip: boolean } | null;
  /** Something the listener should know about how this plays. */
  notice: string | null;
  /** Why it failed or was blocked. */
  problem: string | null;
}

export interface EngineEvents {
  onChange: () => void;
  onEnded: () => void;
}

export interface EngineContext extends EngineEvents {
  /** The page's single <audio> element. Phones only let it play by itself once a tap has started it. */
  audio: HTMLAudioElement;
  /** An empty box in the player where an engine may show a picture. */
  stage: HTMLElement;
  startAt: Bookmark | null;
  rate: number;
}

/** What the player knows about whatever makes the sound. */
export abstract class Engine {
  status: EngineStatus;

  constructor(
    protected readonly events: EngineEvents,
    startAt: Bookmark | null,
  ) {
    this.status = {
      phase: "paused",
      position: startAt?.seconds ?? 0,
      length: null,
      estimated: false,
      waitingFor: null,
      notice: null,
      problem: null,
    };
  }

  abstract play(): void;
  abstract pause(): void;
  abstract seek(seconds: number): void;
  abstract setRate(rate: number): void;
  abstract dispose(): void;

  bookmark(): Bookmark {
    return { seconds: this.status.position };
  }

  /** Skips what `waitingFor` describes, when `canSkip` says so. */
  skipWaiting() {}

  protected update(change: Partial<EngineStatus>) {
    this.status = { ...this.status, ...change };
    this.events.onChange();
  }
}

export const TAP_TO_PLAY = "Your browser needs a tap before this can start.";
