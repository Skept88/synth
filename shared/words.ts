/** Counts words in spaced scripts, and pairs of characters in scripts written without spaces. */
export function countWords(text: string): number {
  const unspaced = text.match(/[\u3040-\u30ff\u3400-\u9fff\u0e00-\u0e7f]/g)?.length ?? 0;
  const spaced = text.replace(/[\u3040-\u30ff\u3400-\u9fff\u0e00-\u0e7f]/g, " ").match(/\S+/g)?.length ?? 0;
  return spaced + Math.round(unspaced / 2);
}
