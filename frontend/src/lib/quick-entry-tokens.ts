/** Words of a quick entry sentence, marked as readers understand them. */
export type Token = {
  raw: string;
  norm: string;
  used: boolean;
  /** Position in the sentence, kept when only the unused ones are listed. */
  at: number;
};

/** Lower case, without accents. */
export function fold(text: string) {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function foldName(name: string) {
  return fold(name).trim().replace(/\s+/g, ' ');
}

/** Separates what people glue together: "mercado45,90", "dia7", "89,90/mês". */
function unglue(text: string) {
  return (
    text
      // "100/mês", "100 p/mês", "100 p/ mês"
      .replace(/(?:(^|\s)p)?\/\s*(?=(?:m[eê]s|semana)(?:\s|$))/giu, ' por ')
      // "Rs 12", "rs12"
      .replace(/(^|\s)rs\.?\s*(?=\d)/giu, '$1R$ ')
      .replace(/(^|\s)(dia)(?=\d)/giu, '$1$2 ')
      // "12x89,90", "12xR$89,90", "100+50"; "foto 3x4" is a size.
      .replace(/(^|\s)(\d{1,3}x)(?=\d[\d.,]|r\$)/giu, '$1$2 ')
      .replace(/(\d)\+(?=\d|r\$)/giu, '$1 + ')
      .replace(/(\p{L})(?=(?:\d{1,3}(?:\.\d{3})+|\d+),\d{1,2}(?!\d))/gu, '$1 ')
      // Not "1,50kg": units are short.
      .replace(/(\d,\d{2})(?=\p{L}{3})/gu, '$1 ')
  );
}

export function tokenize(text: string): Token[] {
  return unglue(text)
    .split(/\s+/)
    .filter(Boolean)
    .map((raw, at) => {
      const norm = fold(raw).replace(/^[("']+|[,;:!?.)"']+$/g, '');
      // Loose punctuation belongs to no field and never to the name.
      return { raw, norm, used: !/[\p{L}\p{N}$]/u.test(norm), at };
    });
}

export function consume(tokens: Token[], start: number, count = 1) {
  for (const token of tokens.slice(start, start + count)) token.used = true;
}

/** Whether unused tokens from `start` match the words, one by one. */
export function matches(tokens: Token[], start: number, words: string[]) {
  return words.every((word, offset) => {
    const token = tokens[start + offset];
    return token != null && !token.used && token.norm === word;
  });
}

/** Unused token at `index`, or '' when there is none. */
export function wordAt(tokens: Token[], index: number) {
  const token = tokens[index];
  return token && !token.used ? token.norm : '';
}

/** The word right after `index` in the sentence, with nothing in between. */
export function nextWord(tokens: Token[], index: number) {
  const token = tokens[index];
  const next = tokens[index + 1];
  return token && next?.at === token.at + 1 ? wordAt(tokens, index + 1) : '';
}

/** `count` unused words from `index` as one string. */
export function phraseAt(tokens: Token[], index: number, count: number) {
  return Array.from({ length: count }, (_, offset) =>
    wordAt(tokens, index + offset),
  ).join(' ');
}

/** Index of the first of the `words` sitting right before `index`. */
export function leadInStart(
  tokens: Token[],
  index: number,
  words: Set<string>,
) {
  let start = index;
  while (words.has(wordAt(tokens, start - 1))) start -= 1;
  return start;
}

export function wordSet(words: string) {
  return new Set(words.split(' '));
}

const NUMBER_WORDS = new Map([
  ['um', 1],
  ['uma', 1],
  ['dois', 2],
  ['duas', 2],
  ['tres', 3],
  ['quatro', 4],
  ['cinco', 5],
  ['seis', 6],
  ['sete', 7],
  ['oito', 8],
  ['nove', 9],
  ['dez', 10],
  ['onze', 11],
  ['doze', 12],
  ['quinze', 15],
  ['dezoito', 18],
  ['vinte', 20],
]);

/** "12" or "doze"; null for anything else. */
export function countOf(word: string): number | null {
  if (/^\d{1,3}$/.test(word)) return Number(word);
  return NUMBER_WORDS.get(word) ?? null;
}
