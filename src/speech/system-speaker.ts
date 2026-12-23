import type { Speaker, SpeakerContext } from "./speaker";

const VOICES_TIMEOUT_MS = 2000;
const START_TIMEOUT_MS = 5000;

/** The voices built into this browser or phone, once it has listed them. */
async function systemVoices(): Promise<SpeechSynthesisVoice[]> {
  if (typeof speechSynthesis === "undefined") return [];
  const voices = speechSynthesis.getVoices();
  if (voices.length > 0) return voices;
  await new Promise<void>((resolve) => {
    speechSynthesis.addEventListener("voiceschanged", () => resolve(), { once: true });
    setTimeout(resolve, VOICES_TIMEOUT_MS);
  });
  return speechSynthesis.getVoices();
}

export async function findSystemVoice(lang: string): Promise<SpeechSynthesisVoice | null> {
  const matching = (await systemVoices()).filter((voice) => voice.lang.toLowerCase().split(/[-_]/)[0] === lang);
  return matching.find((voice) => voice.default) ?? matching.find((voice) => voice.localService) ?? matching[0] ?? null;
}

/** Speaks through the browser's own speechSynthesis, one sentence at a time. */
export class SystemSpeaker implements Speaker {
  #voice: SpeechSynthesisVoice | null = null;
  #sentence = 0;
  /** Changes whenever speech is stopped or restarted, so events of older sentences are ignored. */
  #turn = 0;
  #timer: ReturnType<typeof setInterval> | undefined;

  constructor(private readonly context: SpeakerContext) {}

  playFrom(sentence: number) {
    this.#stop();
    this.#sentence = sentence;
    const turn = this.#turn;
    if (this.#voice) return this.#speak(turn);
    this.context.events.onPreparing();
    void findSystemVoice(this.context.lang).then((voice) => {
      if (turn !== this.#turn) return;
      if (!voice) return this.context.events.onFailed("no-voice");
      this.#voice = voice;
      this.#speak(turn);
    });
  }

  pause() {
    // speechSynthesis.pause() is unreliable on phones, so this stops and later repeats the sentence.
    this.#stop();
  }

  setRate(rate: number) {
    this.context.rate = rate;
    if (this.#timer !== undefined) this.playFrom(this.#sentence);
  }

  dispose() {
    this.#stop();
  }

  #stop() {
    this.#turn++;
    clearInterval(this.#timer);
    this.#timer = undefined;
    speechSynthesis?.cancel();
  }

  #speak(turn: number) {
    const { sentences, timeline, rate, events } = this.context;
    const sentence = this.#sentence;
    const utterance = new SpeechSynthesisUtterance(sentences[sentence].text);
    utterance.voice = this.#voice;
    utterance.lang = this.#voice?.lang ?? this.context.lang;
    utterance.rate = rate;

    let startedAt = 0;
    const watchdog = setTimeout(() => {
      if (turn === this.#turn && startedAt === 0) {
        this.#stop();
        events.onBlocked();
      }
    }, START_TIMEOUT_MS);
    const spokenFor = () => ((performance.now() - startedAt) / 1000) * rate;

    utterance.onstart = () => {
      clearTimeout(watchdog);
      if (turn !== this.#turn) return;
      startedAt = performance.now();
      const report = () => events.onPlaying(sentence, Math.min(spokenFor(), timeline.lengthOf(sentence)));
      report();
      clearInterval(this.#timer);
      this.#timer = setInterval(report, 250);
    };
    utterance.onend = () => {
      clearTimeout(watchdog);
      if (turn !== this.#turn) return;
      timeline.setActual(sentence, spokenFor());
      this.#sentence++;
      if (this.#sentence < sentences.length) return this.#speak(turn);
      this.#stop();
      events.onEnded();
    };
    utterance.onerror = ({ error }) => {
      clearTimeout(watchdog);
      if (turn !== this.#turn) return;
      this.#stop();
      if (error === "not-allowed") events.onBlocked();
      else if (error === "interrupted" || error === "canceled") events.onInterrupted();
      else events.onFailed("broken");
    };
    speechSynthesis.speak(utterance);
  }
}
