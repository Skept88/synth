import type { Speaker, SpeakerContext } from "./speaker";
import { naturalVoice } from "./voice";
import { toWav } from "./wav";

/** Seconds of speech to collect before starting, and the longest piece handed to the player at once. */
const FIRST_PIECE = 12;
const FULL_PIECE = 45;
/** How far to prepare ahead of the listener, and how much to keep behind them for jumping back. */
const KEEP_AHEAD = 300;
const KEEP_BEHIND = 300;
const PARAGRAPH_PAUSE = 0.35;
/** Speech to time before judging the voice too slow for this device. */
const SPEED_SAMPLE = 12;

interface Piece {
  first: number;
  last: number;
  /** Where each sentence begins, in seconds from the piece's start. */
  starts: number[];
  url: string;
}

/**
 * Turns sentences into audio ahead of the listener and plays them, joined into long pieces, through
 * the page's <audio> element. While speech isn't ready the element plays silence, which keeps
 * the phone treating the page as playing.
 */
export class NaturalSpeaker implements Speaker {
  #cleanup = new AbortController();
  #speech = new Map<number, Int16Array<ArrayBuffer>>();
  #sampleRate = 24_000;
  #piece: Piece | null = null;
  /** Where to start once enough speech is ready; null while a piece is playing. */
  #target: { sentence: number; offset: number } | null = null;
  #wanted = false;
  #generating = false;
  #spokenSeconds = 0;
  #workSeconds = 0;
  #silence = URL.createObjectURL(toWav([new Int16Array(24_000 * 2)]));

  constructor(
    private readonly audio: HTMLAudioElement,
    private readonly context: SpeakerContext,
  ) {
    const on = (type: keyof HTMLMediaElementEventMap, listener: () => void) =>
      audio.addEventListener(type, listener, { signal: this.#cleanup.signal });
    on("timeupdate", () => this.#reportPosition());
    on("playing", () => this.#reportPosition());
    on("pause", () => {
      if (!this.#wanted || audio.ended || !audio.paused) return;
      this.#wanted = false;
      context.events.onInterrupted();
    });
    on("ended", () => this.#pieceEnded());
    on("error", () => this.#piece && this.#fail("broken"));
  }

  playFrom(sentence: number, offset: number) {
    this.#wanted = true;
    const piece = this.#piece;
    if (piece && sentence >= piece.first && sentence <= piece.last) {
      this.#target = null;
      const time = piece.starts[sentence - piece.first] + offset;
      if (Math.abs(this.audio.currentTime - time) > 0.05) this.audio.currentTime = time;
      this.#startAudio();
    } else {
      this.#piece = null;
      this.#target = { sentence, offset };
      if (!this.#startPiece()) this.#playSilence();
    }
    void this.#generate();
  }

  pause() {
    this.#wanted = false;
    this.audio.pause();
  }

  setRate(rate: number) {
    this.context.rate = rate;
    this.audio.defaultPlaybackRate = rate;
    this.audio.playbackRate = rate;
  }

  dispose() {
    this.#wanted = false;
    this.#cleanup.abort();
    this.audio.pause();
    this.audio.loop = false;
    if (this.#piece) URL.revokeObjectURL(this.#piece.url);
    URL.revokeObjectURL(this.#silence);
  }

  /** Prepares speech one sentence at a time until enough is ready ahead of the listener. */
  async #generate() {
    if (this.#generating) return;
    this.#generating = true;
    try {
      for (let next = this.#nextToGenerate(); next !== null; next = this.#nextToGenerate()) {
        const started = performance.now();
        const { samples, sampleRate } = await naturalVoice.say(this.context.sentences[next].text);
        if (this.#cleanup.signal.aborted) return;
        this.#sampleRate = sampleRate;
        this.#store(next, samples);
        // The first sentence also waits for the voice to load, so it says nothing about speed.
        if (this.#speech.size > 1) {
          this.#workSeconds += (performance.now() - started) / 1000;
          this.#spokenSeconds += samples.length / sampleRate;
        }
        if (this.#spokenSeconds > SPEED_SAMPLE && this.#workSeconds > this.#spokenSeconds) {
          this.#spokenSeconds = 0;
          this.#workSeconds = 0;
          this.context.events.onFailed("slow");
          if (this.#cleanup.signal.aborted) return;
        }
        if (this.#target && this.#wanted) this.#startPiece();
      }
    } catch (error) {
      if (this.#cleanup.signal.aborted) return;
      console.error("The voice failed", error);
      this.#fail("broken");
    } finally {
      this.#generating = false;
    }
  }

  get #listeningAt(): number {
    return this.#target?.sentence ?? this.#playingSentence()?.sentence ?? 0;
  }

  #nextToGenerate(): number | null {
    const { sentences, timeline } = this.context;
    if (this.#cleanup.signal.aborted) return null;
    const from = this.#listeningAt;
    for (let i = from; i < sentences.length; i++) {
      if (timeline.startOf(i) - timeline.startOf(from) > KEEP_AHEAD) return null;
      if (!this.#speech.has(i)) return i;
    }
    return null;
  }

  #store(sentence: number, samples: Int16Array<ArrayBuffer>) {
    const { sentences, timeline } = this.context;
    let speech = samples;
    if (sentences[sentence].endsParagraph) {
      speech = new Int16Array(samples.length + Math.round(PARAGRAPH_PAUSE * this.#sampleRate));
      speech.set(samples);
    }
    this.#speech.set(sentence, speech);
    timeline.setActual(sentence, this.#seconds(speech));
    const oldest = timeline.startOf(this.#listeningAt) - KEEP_BEHIND;
    for (const kept of this.#speech.keys()) if (timeline.startOf(kept) < oldest) this.#speech.delete(kept);
  }

  /** Joins what is ready into one piece and plays it. Answers false when there isn't enough yet. */
  #startPiece(): boolean {
    if (!this.#target) return false;
    const { sentence, offset } = this.#target;
    const chunks: Int16Array<ArrayBuffer>[] = [];
    const starts: number[] = [];
    let length = 0;
    let next = sentence;
    for (; length < FULL_PIECE; next++) {
      const speech = this.#speech.get(next);
      if (!speech) break;
      chunks.push(speech);
      starts.push(length);
      length += this.#seconds(speech);
    }
    const reachesEnd = next === this.context.sentences.length;
    if (chunks.length === 0 || (length - offset < FIRST_PIECE && !reachesEnd)) return false;

    const old = this.#piece;
    this.#piece = { first: sentence, last: next - 1, starts, url: URL.createObjectURL(toWav(chunks, this.#sampleRate)) };
    this.#target = null;
    this.audio.loop = false;
    this.audio.src = this.#piece.url;
    if (old) URL.revokeObjectURL(old.url);
    if (offset > 0) this.audio.currentTime = offset;
    this.setRate(this.context.rate);
    this.#startAudio();
    return true;
  }

  #pieceEnded() {
    if (!this.#piece) return;
    const next = this.#piece.last + 1;
    URL.revokeObjectURL(this.#piece.url);
    this.#piece = null;
    if (next >= this.context.sentences.length) {
      this.#wanted = false;
      this.context.events.onEnded();
      return;
    }
    this.playFrom(next, 0);
  }

  #playSilence() {
    this.context.events.onPreparing();
    if (this.audio.src !== this.#silence) this.audio.src = this.#silence;
    this.audio.loop = true;
    this.#startAudio();
  }

  #startAudio() {
    this.audio.play().catch((error: DOMException) => {
      if (error.name !== "NotAllowedError" || this.#cleanup.signal.aborted) return;
      this.#wanted = false;
      this.context.events.onBlocked();
    });
  }

  #playingSentence(): { sentence: number; offset: number } | null {
    if (!this.#piece) return null;
    const time = this.audio.currentTime;
    const index = Math.max(this.#piece.starts.findLastIndex((start) => start <= time + 0.01), 0);
    return { sentence: this.#piece.first + index, offset: Math.max(time - this.#piece.starts[index], 0) };
  }

  #reportPosition() {
    const at = this.#playingSentence();
    if (!at || !this.#wanted || this.audio.paused) return;
    this.context.events.onPlaying(at.sentence, at.offset);
    void this.#generate();
  }

  #fail(reason: "broken") {
    this.#wanted = false;
    this.context.events.onFailed(reason);
  }

  #seconds = (samples: Int16Array) => samples.length / this.#sampleRate;
}
