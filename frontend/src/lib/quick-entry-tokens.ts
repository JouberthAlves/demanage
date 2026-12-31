import {
  JOINT,
  namedNumbers,
  respell,
  unglue,
} from '@/lib/quick-entry-spelling';

/** Words of a quick entry sentence, marked as readers understand them. */
export type Token = {
  raw: string;
  /** Usual spelling, without accents. "#42" is a number of the name. */
  norm: string;
  used: boolean;
  /** Position in the sentence, kept when only the unused ones are listed. */
  at: number;
  /** Written without a space before the next one: "10x15". */
  joined: boolean;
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

export function tokenize(text: string): Token[] {
  const words = unglue(text).split(/\s+/).filter(Boolean);
  const bare = words.map((word) =>
    fold(word)
      .replace(JOINT, '')
      .replace(/^[("']+|[,;:!?.)"']+$/g, ''),
  );
  const norms = bare.map((word, at) =>
    respell(word, bare[at - 1] ?? '', bare[at + 1] ?? ''),
  );
  const named = namedNumbers(norms);
  return words.map((word, at) => ({
    raw: word.replace(JOINT, ''),
    norm: named.has(at) ? `#${norms[at]}` : norms[at]!,
    // Loose punctuation belongs to no field and never to the name.
    used: !/[\p{L}\p{N}$]/u.test(norms[at]!),
    at,
    joined: word.endsWith(JOINT),
  }));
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

export type Phrase = { start: number; end: number; match: RegExpExecArray };

/** Whole words, from the first one: phrase('por (mes|semana)'). */
export function phrase(pattern: string) {
  return new RegExp(`^(?:${pattern})(?= |$)`);
}

/** The first unread words, one right after the other, that say this. */
export function findPhrase(tokens: Token[], pattern: RegExp): Phrase | null {
  for (const start of tokens.keys()) {
    if (wordAt(tokens, start) === '') continue;
    const match = pattern.exec(phraseAt(tokens, start, 7));
    if (!match) continue;
    return { start, end: start + match[0].split(' ').length, match };
  }
  return null;
}

/** Marks every one of them as read. */
export function dropPhrases(tokens: Token[], pattern: RegExp) {
  for (;;) {
    const found = findPhrase(tokens, pattern);
    if (!found) return;
    consume(tokens, found.start, found.end - found.start);
  }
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

/**
 * Banks people call by one word of the card's name ("no nubank" for "Nubank
 * Ultravioleta"). Any other word could be a place: "no mercado" is not
 * "Mercado Pago".
 */
const BANK_WORDS = wordSet(
  'nubank nu roxinho inter itau bradesco santander c6 picpay neon xp btg sicoob sicredi banrisul digio will',
);
/** Brands written like a bank when the card is not registered. */
const CARD_BRANDS = wordSet('visa mastercard elo amex hipercard');

export function isBank(word: string) {
  return BANK_WORDS.has(word) || CARD_BRANDS.has(word);
}

/** What people pay every month, never who sent them money. */
export const BILLS =
  '(contas?|luz|agua|energia|gas|internet|telefone|condominio|aluguel|iptu|ipva|das|darf|inss|mei|impostos?|escola|faculdade|creche|academia|mensalidades?|parcelas?|prestac(ao|oes)|financiamento|consorcio|seguro|plano|boletos?|faturas?|multas?|taxas?|tarifas?|anuidade|dividas?|netflix|spotify|disney|hbo|globoplay|youtube|icloud)';

const BILL = phrase(BILLS);

export function isBill(word: string) {
  return BILL.test(word);
}

const DATE_WORD =
  /^(hoje|hj|ontem|anteontem|amanha|agora|dia|mes|semana|passad[oa]|proxim[oa]|(domingo|segunda|terca|quarta|quinta|sexta|sabado)(-feira)?|janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|\d{1,2}[/-]\S+)$/;

/** Says when, whatever is around it. */
export function isDateWord(word: string) {
  return DATE_WORD.test(word);
}

/** In order, from one to twenty; "|" for two ways to say the same. */
const NUMBER_WORDS =
  'um|uma dois|duas tres quatro cinco seis sete oito nove dez onze doze treze quatorze|catorze quinze dezesseis dezessete dezoito dezenove vinte'.split(
    ' ',
  );

/** The same words inside a pattern. */
export const COUNT_WORD = `(${NUMBER_WORDS.join('|')})`;
export const COUNT = `(\\d{1,3}|${COUNT_WORD})`;

/** "12" or "doze"; null for anything else. */
export function countOf(word: string): number | null {
  if (/^\d{1,3}$/.test(word)) return Number(word);
  const at = NUMBER_WORDS.findIndex((said) => said.split('|').includes(word));
  return at < 0 ? null : at + 1;
}
