import type { Article } from "../../shared/types";
import { articleSpeech } from "../speech/article-speech";
import { NaturalSpeaker } from "../speech/natural-speaker";
import type { Speaker, SpeakerContext, SpeakerEvents } from "../speech/speaker";
import { findSystemVoice, SystemSpeaker } from "../speech/system-speaker";
import { Timeline } from "../speech/timeline";
import { NATURAL_VOICE_LANGUAGES, naturalVoice } from "../speech/voice";
import { type Bookmark, Engine, TAP_TO_PLAY, type EngineContext } from "./engine";

const SYSTEM_VOICE_NOTICE = "Using your browser’s own voice, which may stop when the screen locks.";
const SLOW_VOICE_NOTICE = "This device makes speech slower than it plays, so expect pauses.";

/** Reads text aloud, with the natural voice where possible and the browser's own voice otherwise. */
export class ReadAloudEngine extends Engine {
  #audio: HTMLAudioElement;
  #speaker: Speaker | null = null;
  #speech: SpeakerContext;
  #at: { sentence: number; offset: number };
  #disposed = false;
  /** Without a graphics chip the natural voice is several times slower than speech, so it is only a last resort. */
  #hasSystemVoice = false;
  /** Set until it is known what this device can do. Playing normally begins during the tap itself. */
  #checking: Promise<void> | null;

  constructor(article: Article, { audio, startAt, rate, ...events }: EngineContext) {
    super(events, startAt);
    this.#audio = audio;
    const { sentences, lang } = articleSpeech(article);
    this.#at = { sentence: Math.min(startAt?.sentence ?? 0, sentences.length - 1), offset: 0 };
    this.#speech = { sentences, lang, rate, timeline: new Timeline(sentences), events: this.#speakerEvents() };
    this.status = { ...this.status, ...this.#clock() };
    this.#checking = Promise.all([findSystemVoice(lang), naturalVoice.checkDevice()]).then(([voice]) => {
      this.#hasSystemVoice = voice !== null;
      this.#checking = null;
    });
  }

  play() {
    this.update({ phase: "preparing", problem: null, waitingFor: this.status.waitingFor ?? this.#preparing() });
    if (this.#checking) {
      void this.#checking.then(() => !this.#disposed && this.status.phase === "preparing" && this.play());
      return;
    }
    this.#speaker ??= this.#chooseSpeaker();
    this.#speaker.playFrom(this.#at.sentence, this.#at.offset);
  }

  pause() {
    this.#speaker?.pause();
    this.update({ phase: "paused", waitingFor: null });
  }

  seek(seconds: number) {
    this.#at = this.#speech.timeline.locate(seconds);
    // Landing on the very end would leave nothing to say.
    if (seconds >= this.#speech.timeline.length) this.#at.offset = 0;
    this.update(this.#clock());
    if (this.status.phase === "playing" || this.status.phase === "preparing") {
      this.#speaker?.playFrom(this.#at.sentence, this.#at.offset);
    }
  }

  setRate(rate: number) {
    this.#speech.rate = rate;
    this.#speaker?.setRate(rate);
  }

  bookmark(): Bookmark {
    return { seconds: this.#speech.timeline.startOf(this.#at.sentence), sentence: this.#at.sentence };
  }

  /** Stops waiting for the natural voice's download and continues with the browser's own. */
  skipWaiting() {
    naturalVoice.stop();
    this.#useSystemVoice();
  }

  dispose() {
    this.#disposed = true;
    if (naturalVoice.onDownload === this.#showDownload) naturalVoice.onDownload = null;
    this.#speaker?.dispose();
  }

  #chooseSpeaker(): Speaker {
    const speaksLanguage = NATURAL_VOICE_LANGUAGES.includes(this.#speech.lang);
    if (speaksLanguage && naturalVoice.usable && (naturalVoice.hasGpu || !this.#hasSystemVoice)) {
      naturalVoice.onDownload = this.#showDownload;
      const speaker = new NaturalSpeaker(this.#audio, this.#speech);
      speaker.setRate(this.#speech.rate);
      return speaker;
    }
    this.status.notice = SYSTEM_VOICE_NOTICE;
    return new SystemSpeaker(this.#speech);
  }

  #useSystemVoice() {
    const { phase } = this.status;
    this.#speaker?.dispose();
    this.#speaker = new SystemSpeaker(this.#speech);
    this.update({ notice: SYSTEM_VOICE_NOTICE, waitingFor: null });
    if (phase === "playing" || phase === "preparing") this.play();
  }

  #speakerEvents(): SpeakerEvents {
    return {
      onPlaying: (sentence, offset) => {
        this.#at = { sentence, offset };
        this.update({ phase: "playing", waitingFor: null, problem: null, ...this.#clock() });
      },
      onPreparing: () => this.update({ phase: "preparing", waitingFor: this.status.waitingFor ?? this.#preparing() }),
      onInterrupted: () => this.update({ phase: "paused", waitingFor: null }),
      onBlocked: () => this.update({ phase: "blocked", waitingFor: null, problem: TAP_TO_PLAY }),
      onEnded: () => {
        this.#at = { sentence: 0, offset: 0 };
        this.update({ phase: "paused", waitingFor: null, ...this.#clock() });
        this.events.onEnded();
      },
      onFailed: (reason) => {
        if (reason === "slow") return void this.#replaceSlowVoice();
        if (this.#speaker instanceof NaturalSpeaker) {
          // Without internet the download can't finish, which says nothing about the device.
          if (navigator.onLine) naturalVoice.markUnusable("failed");
          else naturalVoice.stop();
          return this.#useSystemVoice();
        }
        const problem =
          reason === "no-voice"
            ? `This browser has no voice for this language (${languageName(this.#speech.lang)}).`
            : "Your browser’s voice stopped working. Try again.";
        this.update({ phase: "failed", waitingFor: null, problem });
      },
    };
  }

  /** Switches only if the browser has a voice to switch to; slow speech is better than none. */
  async #replaceSlowVoice() {
    const replacement = await findSystemVoice(this.#speech.lang);
    if (this.#disposed || !(this.#speaker instanceof NaturalSpeaker)) return;
    if (!replacement) return this.update({ notice: SLOW_VOICE_NOTICE });
    naturalVoice.markUnusable("slow");
    this.#useSystemVoice();
  }

  #showDownload = (loaded: number, total: number) => {
    if (naturalVoice.ready || this.status.phase !== "preparing") return;
    const megabytes = (bytes: number) => Math.round(bytes / 1e6);
    const label =
      loaded < total
        ? `Downloading the voice, one time only: ${megabytes(loaded)} of ${megabytes(total)} MB`
        : "Preparing voice";
    this.update({ waitingFor: { label, done: loaded < total ? loaded / total : null, canSkip: true } });
  };

  #preparing = () => ({ label: "Preparing voice", done: null, canSkip: false });

  #clock() {
    const { timeline } = this.#speech;
    return {
      position: timeline.startOf(this.#at.sentence) + this.#at.offset,
      length: timeline.length,
      estimated: !timeline.complete,
    };
  }
}

const languageName = (code: string) => new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code;
