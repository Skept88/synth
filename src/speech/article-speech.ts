import type { Article } from "../../shared/types";
import { detectLanguage } from "./language";
import { type Sentence, splitSentences } from "./sentences";

/** What gets spoken for an article: its title, unless the text already opens with it, and then its text. */
export function articleSpeech({ title, text, lang: declared }: Article): { sentences: Sentence[]; lang: string } {
  const lang = detectLanguage(text, declared);
  const spoken = text.startsWith(title) ? text : `${title}\n\n${text}`;
  return { sentences: splitSentences(spoken, lang), lang };
}
