const SCRIPTS: [RegExp, string][] = [
  [/[\u3040-\u30ff]/g, "ja"],
  [/[\uac00-\ud7af]/g, "ko"],
  [/[\u4e00-\u9fff]/g, "zh"],
  [/[\u0600-\u06ff]/g, "ar"],
  [/[\u0590-\u05ff]/g, "he"],
  [/[\u0900-\u097f]/g, "hi"],
  [/[\u0e00-\u0e7f]/g, "th"],
  [/[\u0370-\u03ff]/g, "el"],
  [/[іїєґ]/gi, "uk"],
  [/[\u0400-\u04ff]/g, "ru"],
];

const COMMON_WORDS: Record<string, string> = {
  en: "the and of to in is that it was for with as on are this be at have not from but they you which",
  es: "el la los las de que y en un una es por con para se del no su al lo como más pero está",
  fr: "le la les des et est une dans que qui pour pas sur au avec ce il sont du cette mais nous plus",
  de: "der die das und ist nicht ein eine zu den mit von sich auf für im dem auch es wird sind bei",
  it: "il lo gli che di è un una per non con sono del della si più anche come nel ma alla questo",
  pt: "o os as que de não um uma para com é do da em se por mais como foi dos no na mas são",
  nl: "de het een en van is dat niet op te zijn met voor in er aan ook als maar bij wordt",
  sv: "och att det som en på är av för med den till inte har om ett jag var kan men",
  da: "og at det som en på er af for med den til ikke har om et jeg var kan men der",
  pl: "i w nie na się z że do to jest jak o ale po co od za przez są dla",
  tr: "ve bir bu için ile da de çok olarak daha gibi ne olan var kadar sonra ama en",
  id: "yang dan di ini itu dengan untuk tidak dari dalam akan pada adalah ke juga saya ada karena",
};

/** The two-letter language of a text. The words decide; what the page declares only settles doubtful cases. */
export function detectLanguage(text: string, declared: string | null): string {
  const sample = text.slice(0, 8000);
  const letters = sample.match(/\p{L}/gu)?.length ?? 0;
  for (const [pattern, lang] of SCRIPTS) {
    const share = (sample.match(pattern)?.length ?? 0) / (letters || 1);
    // A little kana makes a text Japanese, and a few Ukrainian letters make it Ukrainian.
    if (share > (lang === "ja" ? 0.1 : lang === "uk" ? 0.02 : 0.3)) return lang;
  }

  const words = sample.toLowerCase().match(/\p{L}+/gu) ?? [];
  const scores = Object.entries(COMMON_WORDS)
    .map(([lang, common]) => {
      const set = new Set(common.split(" "));
      return { lang, share: words.filter((word) => set.has(word)).length / (words.length || 1) };
    })
    .sort((a, b) => b.share - a.share);
  if (scores[0].share > 0.12 && scores[0].share > scores[1].share * 1.2) return scores[0].lang;
  return declared?.slice(0, 2).toLowerCase() || "en";
}
