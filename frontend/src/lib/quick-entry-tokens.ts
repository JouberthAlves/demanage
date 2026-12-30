/** Words of a quick entry sentence, marked as readers understand them. */
export type Token = { raw: string; norm: string; used: boolean };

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
      .replace(/\/(?=(?:m[eê]s|semana)(?:\s|$))/giu, ' por ')
      .replace(/(^|\s)(dia)(?=\d)/giu, '$1$2 ')
      .replace(/(\p{L})(?=(?:\d{1,3}(?:\.\d{3})+|\d+),\d{1,2}(?!\d))/gu, '$1 ')
      // Not "1,50kg": units are short.
      .replace(/(\d,\d{2})(?=\p{L}{3})/gu, '$1 ')
  );
}

export function tokenize(text: string): Token[] {
  return unglue(text)
    .split(/\s+/)
    .filter(Boolean)
    .map((raw) => {
      const norm = fold(raw).replace(/^[("']+|[,;:!?.)"']+$/g, '');
      // Loose punctuation belongs to no field and never to the name.
      return { raw, norm, used: !/[\p{L}\p{N}$]/u.test(norm) };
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
