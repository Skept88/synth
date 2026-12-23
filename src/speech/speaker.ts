import type { Sentence } from "./sentences";
import type { Timeline } from "./timeline";

export interface SpeakerEvents {
  onPlaying: (sentence: number, offset: number) => void;
  /** Speech is wanted but not ready yet. */
  onPreparing: () => void;
  /** Paused by something outside the app, such as a phone call. */
  onInterrupted: () => void;
  onBlocked: () => void;
  onEnded: () => void;
  /** This speaker can't go on; the reason says whether it is worth trying another. */
  onFailed: (reason: "slow" | "broken" | "no-voice") => void;
}

/** Speaks sentences aloud, from any sentence onward. */
export interface Speaker {
  playFrom(sentence: number, offset: number): void;
  pause(): void;
  setRate(rate: number): void;
  dispose(): void;
}

export interface SpeakerContext {
  sentences: Sentence[];
  timeline: Timeline;
  lang: string;
  rate: number;
  events: SpeakerEvents;
}
