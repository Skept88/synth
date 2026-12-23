import { countWords } from "../../shared/words";
import type { Sentence } from "./sentences";

const WORDS_PER_SECOND = 2.7;
const PAUSE = 0.3;

const guess = (sentence: Sentence) => countWords(sentence.text) / WORDS_PER_SECOND + PAUSE;

/** Length of a text read at normal speed, before any of it has been spoken. */
export const estimateLength = (sentences: Sentence[]) => sentences.reduce((total, s) => total + guess(s), 0);

/** Places sentences on a clock: real lengths where speech exists, and guesses that learn from them elsewhere. */
export class Timeline {
  #guesses: number[];
  #actual: (number | undefined)[];
  #guessedForActual = 0;
  #actualTotal = 0;
  /** Start of each sentence, plus the end of the last one. */
  #starts: number[] = [];

  constructor(sentences: Sentence[]) {
    this.#guesses = sentences.map(guess);
    this.#actual = sentences.map(() => undefined);
    this.#recount();
  }

  get length() {
    return this.#starts[this.#starts.length - 1];
  }

  get complete() {
    return this.#actual.every((seconds) => seconds !== undefined);
  }

  startOf(sentence: number) {
    return this.#starts[sentence];
  }

  lengthOf(sentence: number) {
    return this.#starts[sentence + 1] - this.#starts[sentence];
  }

  setActual(sentence: number, seconds: number) {
    if (this.#actual[sentence] !== undefined) return;
    this.#actual[sentence] = seconds;
    this.#actualTotal += seconds;
    this.#guessedForActual += this.#guesses[sentence];
    this.#recount();
  }

  /** The sentence being spoken at a time, and how far into it. */
  locate(seconds: number): { sentence: number; offset: number } {
    const target = Math.min(Math.max(seconds, 0), this.length);
    let sentence = this.#starts.findLastIndex((start) => start <= target);
    sentence = Math.min(sentence, this.#guesses.length - 1);
    return { sentence, offset: target - this.#starts[sentence] };
  }

  #recount() {
    const scale = this.#guessedForActual > 0 ? this.#actualTotal / this.#guessedForActual : 1;
    this.#starts = [0];
    for (let i = 0; i < this.#guesses.length; i++) {
      this.#starts.push(this.#starts[i] + (this.#actual[i] ?? this.#guesses[i] * scale));
    }
  }
}
