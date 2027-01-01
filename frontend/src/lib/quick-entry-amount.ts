import { fromCents } from '@/lib/money';
import type { Direction } from '@/lib/quick-entry-kind';
import {
  consume,
  COUNT,
  countOf,
  dropPhrases,
  findPhrase,
  leadInStart,
  nextWord,
  phrase,
  phraseAt,
  type Token,
  wordAt,
  wordSet,
} from '@/lib/quick-entry-tokens';

/**
 * Amount and installments of a sentence. Every reader here gets the words
 * nobody else understood, so "12x no nubank de 100" reads as "12x de 100".
 */

/** Decimal(12,2), the largest amount the API stores. */
const MAX_CENTS = 999_999_999_999;

export type AmountIssue = { missing: boolean; message: string };
export type ReadAmount = { cents: number | null; issue: AmountIssue | null };

const AMOUNT =
  /^[+-]?(r\$)?(\d+|[1-9]\d{0,2}(?:\.\d{3})+)(?:,(\d{1,2}))?(reais|real)?$/;
const DOT_AMOUNT = /^[+-]?(r\$)?(\d+)()\.(\d{1,2})$/;
const CURRENCY_WORDS = wordSet(
  'reais real conto contos pila pilas pau paus mangos barao baroes',
);
const AMOUNT_LEAD_INS = wordSet(
  'a de por deu custou foi saiu veio ficou total valor uns umas os r$',
);

const ASK_ONE_AMOUNT = 'Escreva um valor só';
export const ASK_TOTAL = 'Escreva o valor total';
const ASK_CENTS = 'Escreva os centavos com vírgula, como 45,90';
const ASK_WHOLE = 'Escreva o valor inteiro, como 4500';
export const ASK_DIGITS = 'Escreva o valor em números';
export const ASK_LEFT = 'Lance só as parcelas que faltam, como "5x de 100"';

type AmountMatch = {
  index: number;
  end: number;
  cents: number;
  /** "R$ 18" beats "23,50", which beats a loose "99". */
  rank: number;
  /** "12 mil 5" is 12.005 or 12.500, "15 e 18" 15,18 or 33: what to ask. */
  unclear: string | null;
};

function isCentsWord(tokens: Token[], index: number) {
  return /^centavos?$/.test(wordAt(tokens, index));
}

/** What comes numbered: "apto 1201", "linha 474". */
const NUMBERED = wordSet(
  'apto apartamento ap apt aro bloco sala lote linha onibus br km quarto fps',
);
/** These too, but only with a small number. */
const VERSION =
  /^(xbox 360|(iphone|galaxy|xbox|redmi|posto|windows|playstation|ps|fifa|ipad|kindle) \d{1,2}|tv [2-9]\d)$/;

function isVersion(tokens: Token[], index: number) {
  return (
    VERSION.test(phraseAt(tokens, index - 1, 2)) ||
    // "windows 11 pro 149"
    (/^\d{1,2}$/.test(wordAt(tokens, index)) &&
      /^(pro|plus|max|ultra|lite)$/.test(nextWord(tokens, index)))
  );
}

/** A name that happens to be a number: the 99 ride, the 7 Belo candy. */
function isNumberInName(tokens: Token[], index: number) {
  const { norm } = tokens[index]!;
  const before = wordAt(tokens, index - 1);
  return (
    (norm === '99' &&
      (index === 0 || /^(da|na|no|corrida|app|uber|taxi)$/.test(before))) ||
    (norm === '7' && wordAt(tokens, index + 1) === 'belo') ||
    // "km 45" of a road, but "corrida 10 km 80" costs 80.
    (NUMBERED.has(before) &&
      !(Number(wordAt(tokens, index - 2) || Infinity) < Number(norm))) ||
    isVersion(tokens, index) ||
    // "parcela 3 de 12"
    /^parcela \d{1,2} de \d/.test(phraseAt(tokens, index - 1, 4)) ||
    /^parcela \d{1,2} de$/.test(phraseAt(tokens, index - 3, 3)) ||
    // "ipva 2026 1350", "filme 007"
    /^(20[23]\d|0\d+)$/.test(norm)
  );
}

const MEASURE =
  /^(k?g|m[gl]|l|lt|litros?|km|c?m|mm|(?:qu|k)ilos?|gramas?|metros?|un|unidades?|duzias?|polegadas?|h|horas?|min|minutos?|mcg|cps|capsulas?|comprimidos?|doses?|saches?|folhas?|paginas?|fraldas?|btus?|fios|[gtm]b|megas?|gigas?|pol|w|v|anos?|dias?|noites?|pessoas?|latas?|caixas?|garrafas?|pacotes?|pct|cx|fls|itens|coisas|pecas?|pedacos?|fatias?|cores|materias)$/;
/** Describes the thing instead of counting it: "tv 55 polegadas". */
const SIZE =
  /^(g|gramas?|m[gl]|c?m|mm|km|[gtm]b|megas?|gigas?|pol|polegadas?|w|v|anos?|pessoas?)$/;
const NOT_PLURAL = wordSet(
  'gas onibus tenis lapis mes mais mas tres dois antes depois atras das dos nas nos aos pros pos reais contos pilas paus mangos centavos vezes parcelas juros casas lojas americanas correios iguais fixas',
);
const CONNECTORS = wordSet(
  'de do da dos das no na nos nas em com pra para por',
);

export function isMeasure(tokens: Token[], index: number) {
  const next = nextWord(tokens, index);
  // "presente 100 dia das mães", "flores 80 ano novo"
  const single = /^(dia|noite|ano|caixa)$/.test(next);
  return MEASURE.test(next) && !(single && wordAt(tokens, index) !== '1');
}

/** "30 ovos", "2 pizzas": a number followed by a plural may count things. */
function isCount(tokens: Token[], index: number) {
  const next = nextWord(tokens, index);
  return /^[a-z]{2,}s$/.test(next) && !NOT_PLURAL.has(next);
}

function isQuantity(tokens: Token[], index: number) {
  return isMeasure(tokens, index) || isCount(tokens, index);
}

/** Nothing but "o", "com" or "de" comes before it. */
function isFirst(tokens: Token[], index: number) {
  return tokens
    .slice(0, index)
    .every(
      ({ norm, used }) =>
        used ||
        CONNECTORS.has(norm) ||
        /^(o|a|um|uma|uns|umas|r\$)s?$/.test(norm),
    );
}

/** "12 mil 500" and "12 mil e 500"; null when the digits are something else. */
function hundredsAt(tokens: Token[], index: number) {
  const linked = nextWord(tokens, index - 1) === 'e';
  const at = linked ? index + 1 : index;
  const digits = nextWord(tokens, at - 1);
  if (!/^\d{1,3}$/.test(digits) || isCentsWord(tokens, at + 1)) return null;
  const next = nextWord(tokens, at);
  if (!linked && (MEASURE.test(next) || INSTALLMENT_UNIT.test(next))) {
    return null;
  }
  const loose = digits.length < 3 && /^[a-z]/.test(next);
  return {
    cents: Number(digits) * 100,
    end: at + 1,
    unclear:
      !linked &&
      (digits.length === 1 ||
        isCount(tokens, at) ||
        (loose && !CONNECTORS.has(next) && !CURRENCY_WORDS.has(next))),
  };
}

const INSTALLMENT_UNIT =
  /^(x|vez|vezes|pagamentos|parcelas?|prestac(ao|oes)|mensalidades?|mensais)$/;

/** What follows "45" in "45 e 90", "45 reais e 5 centavos", "1 e 800". */
function spokenAt(
  tokens: Token[],
  at: number,
  cents: number,
  currency: string,
) {
  const written = nextWord(tokens, at);
  if (nextWord(tokens, at - 1) !== 'e' || isQuantity(tokens, at + 1)) {
    return null;
  }
  const part = Number(written);
  const either = (one: number, other: number) =>
    `Escreva "R$ ${plain(one)}" ou "R$ ${plain(other)}"`;
  // "1 e 800" is how people say 1.800.
  if (/^\d{3}$/.test(written) && cents < 1_000) {
    const whole = cents * 1000 + part * 100;
    const unclear = either(whole, part * 100);
    return { cents: whole, end: at + 2, marked: false, unclear };
  }
  const named = isCentsWord(tokens, at + 2);
  if (!/^\d{2}$/.test(written) && !(named && /^\d$/.test(written))) return null;
  // "10 e 15 reais"
  const again = CURRENCY_WORDS.has(wordAt(tokens, at + 2));
  // "uber 15 e 18" may be two rides; nobody says "15 e 90" for them.
  const price =
    named ||
    CURRENCY_WORDS.has(currency) ||
    /^[09]|9$/.test(written) ||
    (part === 50 && cents < 2_000) ||
    part * 100 >= cents * 10;
  return {
    cents: cents + part,
    end: at + (named || again ? 3 : 2),
    marked: named || again,
    unclear: price && !again ? null : either(cents + part, cents + part * 100),
  };
}

function amountAt(tokens: Token[], index: number): AmountMatch | null {
  const token = tokens[index];
  if (!token || token.used) return null;
  const dotted = DOT_AMOUNT.exec(token.norm);
  const match = dotted ?? AMOUNT.exec(token.norm);
  if (!match) return null;

  const decimals = dotted ? dotted[4] : match[3];
  let cents =
    Number(match[2]!.replace(/\./g, '')) * 100 +
    Number((decimals ?? '').padEnd(2, '0'));
  let end = index + 1;
  let unclear: string | null = null;
  // "50 centavos"
  if (!decimals && isCentsWord(tokens, end)) {
    return { index, end: end + 1, cents: cents / 100, rank: 3, unclear };
  }
  if (nextWord(tokens, end - 1) === 'mil') {
    cents *= 1000;
    end += 1;
    const rest = decimals ? null : hundredsAt(tokens, end);
    if (rest) {
      cents += rest.cents;
      end = rest.end;
      unclear = rest.unclear ? ASK_WHOLE : null;
    }
  }
  let marked =
    match[1] != null ||
    (!dotted && match[4] != null) ||
    wordAt(tokens, index - 1) === 'r$' ||
    CURRENCY_WORDS.has(wordAt(tokens, end));
  // "4 paus" are 4 thousand, "80 paus" may be 80.
  const currency = wordAt(tokens, end);
  if (
    /^bar(ao|oes)$/.test(currency) ||
    (/^paus?$/.test(currency) && cents < 2_000)
  ) {
    unclear = ASK_WHOLE;
  }
  if (CURRENCY_WORDS.has(currency)) end += 1;
  const spoken = decimals ? null : spokenAt(tokens, end, cents, currency);
  if (spoken) {
    ({ cents, end } = spoken);
    unclear ??= spoken.unclear;
    marked ||= spoken.marked;
  }
  // "1,5 kg" is a weight and "gol 1.0" an engine, not money with cents.
  const precise =
    decimals != null &&
    !isMeasure(tokens, index) &&
    !/^\d\.\d$/.test(token.norm);
  // "Xbox 360 por 90", "blusas 2 por 30", but not "foto 3 por 4"
  const lead = wordAt(tokens, index - 1);
  const introduced =
    (/^(deu|custou|saiu|ficou|total|valor)$/.test(lead) ||
      (lead === 'por' &&
        !/^(\d por \d|\d\d por \d\d?)$/.test(
          phraseAt(tokens, index - 2, 3),
        ))) &&
    !isQuantity(tokens, index);
  const strong = precise || spoken != null || introduced;
  return { index, end, cents, rank: marked ? 3 : strong ? 2 : 1, unclear };
}

function amountsIn(tokens: Token[]) {
  return [...tokens.keys()]
    .map((index) => amountAt(tokens, index))
    .filter((match) => match != null);
}

/** "5k", "4,5k": thousands, unless the price is also there ("corrida 10k 80"). */
export function expandThousands(tokens: Token[]) {
  const priced = amountsIn(tokens).some(
    ({ index }) => !INSTALLMENT_UNIT.test(nextWord(tokens, index)),
  );
  const token = tokens.find(
    ({ norm, used }) => !used && /^(r\$)?\d{1,3}([.,]\d{1,2})?k$/.test(norm),
  );
  // "tv 4k" is the screen, but "2k e 300" one value.
  const linked = token && nextWord(tokens, tokens.indexOf(token)) === 'e';
  if (!token || ((priced || /^[48]k$/.test(token.norm)) && !linked)) return;
  const thousands = Number(token.norm.replace(/[r$k]/g, '').replace(',', '.'));
  token.norm = `r$${Math.round(thousands * 1000)}`;
}

/** Whether the number says something else than how much it cost. */
function isOtherNumber(tokens: Token[], { index, rank }: AmountMatch) {
  if (rank > 1) return false;
  return isNumberInName(tokens, index) || isQuantity(tokens, index);
}

function largest(matches: AmountMatch[]) {
  return matches.reduce<AmountMatch | null>(
    (top, match) => (!top || match.cents > top.cents ? match : top),
    null,
  );
}

function pickAmount(tokens: Token[]): AmountMatch | null {
  const found = amountsIn(tokens);
  const best = Math.max(0, ...found.map(({ rank }) => rank));
  if (best !== 1) return found.find(({ rank }) => rank === best) ?? null;

  // "99 23" is a R$ 23 ride with 99. When only names are left, they win.
  const free = found.filter(
    ({ index }) => !isMeasure(tokens, index) && !isNumberInName(tokens, index),
  );
  if (free.length === 0) {
    const named = found.filter(({ index }) => !isMeasure(tokens, index));
    return largest(named.length > 0 ? named : found);
  }
  // "30 ovos 22" costs 22, but "1 tênis 300 marcas" costs 300: a count never
  // comes after a smaller value.
  let top = largest(free.filter(({ index }) => !isCount(tokens, index)));
  for (const match of free) {
    const later = top && match.index > top.index && match.cents > top.cents;
    if (!top || later) top = match;
  }
  return top;
}

/** The value and every number that neither the name nor a count explains. */
function pricesIn(tokens: Token[]) {
  const chosen = pickAmount(tokens);
  return amountsIn(tokens).filter(
    (match) =>
      !isOtherNumber(tokens, match) ||
      (match.index === chosen?.index && !isMeasure(tokens, match.index)),
  );
}

/** "100" or "99,90", the way people write it. */
export function plain(cents: number) {
  return cents % 100 === 0
    ? String(cents / 100)
    : fromCents(cents).toFixed(2).replace('.', ',');
}

function refuseAmount(message: string, missing = false): ReadAmount {
  return { cents: null, issue: { missing, message } };
}

function checkAmount(cents: number): ReadAmount {
  if (cents <= 0) return refuseAmount('O valor precisa ser maior que zero');
  if (cents > MAX_CENTS) {
    return refuseAmount('O valor vai até R$ 9.999.999.999,99');
  }
  return { cents, issue: null };
}

// ------------------------------------------------------------ second meanings

/** "com multa de 24", "entrega 8": added to the price or part of it? */
const FEE = /^(multa|juros|taxa|frete|entrega|gorjeta|troco|cashback|cupom)$/;

/** "R$ 45": how the question "is 45 the value?" is answered. */
function isConfirmed(tokens: Token[], { index }: AmountMatch) {
  return [tokens[index], tokens[index - 1]].some((token) =>
    token?.norm.startsWith('r$'),
  );
}

function askWhich({ cents }: AmountMatch) {
  return `Se ${plain(cents)} é o valor, escreva "R$ ${plain(cents)}"`;
}

const LINKS = wordSet('de do da com e r$ por');

/** One thing: "ovos", "pao de queijo com cafe". Never two loose words. */
function isOneThing(said: string) {
  const [head, ...rest] = said.split(' ');
  return (
    head !== '' &&
    rest.every(
      (word, at) =>
        LINKS.has(word) || (word !== '' && LINKS.has(rest[at - 1] ?? '')),
    )
  );
}

/** "80 em 5 cervejas" and "30 ovos 22", but not "90 lucas uber 15". */
function isRealCount(tokens: Token[], other: AmountMatch, chosen: AmountMatch) {
  // "mercado 20 100 pães": the value may be the count.
  const unsure = chosen.rank === 1 && isCount(tokens, chosen.index);
  const first = isFirst(tokens, other.index);
  // "mercado 100 2 sacolas", but "jantar 90 uber 20 santos" are two.
  if (other.index > chosen.index) {
    const apart = tokens
      .slice(chosen.end, other.index)
      .some(({ norm, used }) => !used && !CONNECTORS.has(norm));
    const small = other.cents < 500 || isFirst(tokens, chosen.index);
    return !unsure && (!apart || small);
  }
  if (unsure && !first) return false;
  if (other.cents <= chosen.cents) return true;
  const things = phraseAt(tokens, other.end, chosen.index - other.end);
  return first && isOneThing(things);
}

/**
 * "45 90", "100 + 50", "mercado 200 150": which one was paid? Every number
 * has to be the value, a count or part of the name.
 */
function rivalOf(tokens: Token[], chosen: AmountMatch): string | null {
  const fee = tokens.some(({ norm, used }) => !used && FEE.test(norm));
  const confirmed = isConfirmed(tokens, chosen);
  const which = confirmed ? ASK_ONE_AMOUNT : askWhich(chosen);
  for (const other of amountsIn(tokens)) {
    if (other.index < chosen.end && other.end > chosen.index) continue;
    if (other.rank > 1) return ASK_ONE_AMOUNT;
    if (isMeasure(tokens, other.index)) continue;
    const before = other.index < chosen.index;
    const [first, last] = before ? [other, chosen] : [chosen, other];
    const between = tokens
      .slice(first.end, last.index)
      .map(({ raw, norm }) => (raw === '+' ? 'mais' : norm));
    const { norm } = tokens[other.index]!;
    const year = /^(19|20)\d\d$/.test(norm);
    // "corrida 10 km 5 + 30", "tv 43 e 800", "padaria 12 14.07"
    if (
      between.join() === 'e' ||
      between.join() === 'mais' ||
      /^\d{1,2}\.(0[1-9]|1[0-2])$/.test(tokens[chosen.index]!.norm)
    ) {
      return ASK_ONE_AMOUNT;
    }
    if (isNumberInName(tokens, other.index)) {
      // "quarto 250 taxa 30", "posto 50 lanche 15"
      const model = other.cents < 10_000 && isVersion(tokens, other.index);
      const loose = model || (fee && !year);
      if (loose && other.cents > chosen.cents) return ASK_ONE_AMOUNT;
      continue;
    }
    if (isCount(tokens, other.index)) {
      const smaller = before || other.cents < chosen.cents;
      if (confirmed && smaller) continue;
      if (!isRealCount(tokens, other, chosen)) return which;
      continue;
    }
    // "1 pizza e 1 coca 60"
    const linked = between.some((word) => /^(e|mais)$/.test(word));
    if (fee || (linked && other.cents > 100)) return ASK_ONE_AMOUNT;

    const touching =
      first.end === leadInStart(tokens, last.index, wordSet('r$'));
    // "tv 1 200,00", "tv 2 500", "carro 12 500", but not "jantar pra 2 150"
    // nor "tênis 42 299"
    const pair = phraseAt(tokens, first.index, last.index - first.index + 1);
    if (
      /^([1-9] \d{3}(\D*|,\d+)|[12]\d \d\d0\D*|[1-9]\d \d{3},00)$/.test(pair) &&
      !/^(pra|para)$/.test(wordAt(tokens, first.index - 1))
    ) {
      const whole = first.cents * 1000 + last.cents;
      return `Escreva "R$ ${plain(whole)}" ou "R$ ${plain(last.cents)}"`;
    }
    const ratio = chosen.cents / other.cents;
    const minor = year || other.cents < 5_000 || ratio >= 10;
    if (confirmed && minor) continue;
    // "45 90", "42 5"
    if (
      chosen.rank === 1 &&
      /^\d+ \d{1,2}$/.test(pair) &&
      last.end === last.index + 1
    ) {
      return ASK_CENTS;
    }
    if (before) {
      // "Xbox 360 500 reais", "Xbox 360 por 1200": it says which is the price.
      const priced =
        chosen.rank > 1 &&
        first.end === leadInStart(tokens, last.index, AMOUNT_LEAD_INS);
      // "livro 1984 39,90", "fone 520 249,90", but not "gasolina 200 5,89"
      if (priced && (chosen.rank === 3 || !touching || year || ratio > 0.1)) {
        continue;
      }
      const model =
        touching &&
        chosen.rank === 1 &&
        (isCount(tokens, chosen.index) ? ratio >= 100 : minor);
      // "13 salário 2500" is one thing, "mercado 20 aluguel 1200" may be two.
      const lead =
        other.cents <= 100 ||
        (isFirst(tokens, other.index) && (ratio >= 10 || other.cents < 500));
      if (model || (!touching && lead)) continue;
    }
    if (touching && chosen.rank === 1) {
      return askWhich(last);
    }
    return minor ? which : ASK_ONE_AMOUNT;
  }
  // "mercado 1,500 20"
  const unread = tokens.some(
    ({ norm, used }, index) =>
      !used &&
      (index < chosen.index || index >= chosen.end) &&
      /^[+-]?\d[\d.,]*$/.test(norm) &&
      !amountAt(tokens, index),
  );
  return unread ? ASK_ONE_AMOUNT : null;
}

/** "3 camisas", "30 litros", "3x pizza": more than one of something. */
function isSeveral(tokens: Token[], index: number) {
  const word = wordAt(tokens, index);
  if (/^\d{1,2}x$/.test(word)) return true;
  const count = countOf(word);
  const next = nextWord(tokens, index);
  if (count == null || count < 2 || SIZE.test(next)) return false;
  return (
    isQuantity(tokens, index) ||
    (isFirst(tokens, index) && /^[a-z]{3}/.test(next))
  );
}

/** "coca 2l" is a size, "gasolina 30l" is not. */
const WEIGHT = /^(?!1kg)\d+([.,]\d+)?(kg|lt|litros?|un)$|^\d{2,}l$/;

/** "3 camisas de 50", "4 pneus a 380", "4,40 x 2": one or all of them? */
function eachOrAll(tokens: Token[], chosen: AmountMatch): string | null {
  const lead = leadInStart(tokens, chosen.index, wordSet('r$'));
  const said = wordAt(tokens, lead - 1);
  const before = wordAt(tokens, lead - 2);
  // "carne 2kg x 45", "30 litros x 5,89", "4,40 x 2"
  if (
    (said === 'x' && (/^\d/.test(before) || MEASURE.test(before))) ||
    /^x \d/.test(phraseAt(tokens, chosen.end, 2))
  ) {
    return ASK_TOTAL;
  }
  if (said !== 'de' && said !== 'a') return null;
  const words = [...tokens.keys()].slice(0, lead - 1);
  // "gasolina 150 a 5,99", "picanha 2kg a 79,90"
  const paid = words.some((index) => {
    const match = amountAt(tokens, index);
    const other = match && !isOtherNumber(tokens, match);
    return other || WEIGHT.test(wordAt(tokens, index));
  });
  const several = words.some((index) => isSeveral(tokens, index));
  if (several || (said === 'a' && paid)) return ASK_TOTAL;
  // "2 pix de 50", "passagens 2 a 340", "sofá 10 de 99,90"
  const count = countOf(before) ?? 0;
  const named =
    count < 2 ||
    count > 99 ||
    isNumberInName(tokens, lead - 2) ||
    /^parcelas?$/.test(wordAt(tokens, lead - 3));
  if (named) return null;
  const apart = tokens[lead - 2]!.at + 1 < tokens[lead - 1]!.at;
  return said === 'a' || apart
    ? ASK_TOTAL
    : `Escreva "${count}x de ${plain(chosen.cents)}" ou tire o "de"`;
}

const SALE = phrase('de \\d\\S* por \\d\\S*');

/** Amount of a sentence without installments, or the total of them. */
function readAmount(tokens: Token[]): ReadAmount {
  // "camisa de 99 por 79": only the last one was paid.
  const sale = findPhrase(tokens, SALE)?.start;
  if (sale != null) {
    const [was, now] = [amountAt(tokens, sale + 1), amountAt(tokens, sale + 3)];
    if (was && now && was.cents > now.cents) consume(tokens, sale, 2);
  }
  const match = pickAmount(tokens);
  if (!match) {
    const unreadable = tokens.find(
      ({ used, norm }) =>
        !used &&
        /^[+-]?(r\$)?\d[\d.,]*([.,]\d+|x\d+)$/.test(norm) &&
        !/^\d+x\d+$/.test(norm),
    );
    // "cem reais"
    const spelled = tokens.find(
      ({ used, norm }) => !used && /^(reais|centavos)$/.test(norm),
    );
    if (spelled) {
      spelled.used = true;
      return refuseAmount(ASK_DIGITS);
    }
    if (!unreadable) return refuseAmount('Falta o valor', true);
    unreadable.used = true;
    return /x/.test(unreadable.norm)
      ? refuseAmount(ASK_TOTAL)
      : refuseAmount('Não entendi o valor. Escreva como 45,90');
  }

  if (match.rank === 1 && isOtherNumber(tokens, match)) {
    const { index } = match;
    const { norm } = tokens[index]!;
    if (isMeasure(tokens, index)) return refuseAmount('Falta o valor', true);
    // "2 pizzas" is still being typed; "200 compras" may be the value. After
    // the name it is the value: "jantar 90 lucas".
    const counts =
      isCount(tokens, index) &&
      (isFirst(tokens, index) ||
        match.cents < 500 ||
        /^(de|com|pra|para|em)$/.test(wordAt(tokens, index - 1)));
    if (counts || /^20\d{2}$/.test(norm)) {
      return match.cents <= 1200
        ? refuseAmount('Falta o valor', true)
        : refuseAmount(askWhich(match));
    }
  }

  const issue =
    match.unclear ?? eachOrAll(tokens, match) ?? rivalOf(tokens, match);
  takeAmount(tokens, match);
  consume(tokens, match.end, wholeLength(tokens, match.end));
  return issue ? refuseAmount(issue) : checkAmount(match.cents);
}

/** Words of "no total", "ao todo" and the like at `index`. */
function wholeLength(tokens: Token[], index: number) {
  const words = phraseAt(tokens, index, 3);
  const found = /^(ao todo|tudo|((no|ao|de|o|valor) )?total)\b/.exec(words);
  return found ? found[0].split(' ').length : 0;
}

// --------------------------------------------------------------- installments

const EACH_WORD = '(parcelas?|prestac(ao|oes)|mensalidades?)';
const EXTRAS = phrase(
  '(sem|com) juros|cada( uma?| parcela| mes)?|iguais|fixas|mensais|so',
);
/** Paid before each month comes: "caução 3 meses de 1200". */
const ADVANCE = /^(caucao|aluguel|(adiantad|atrasad)[oa]s?)$/;

export type Installments = {
  count: number;
  /** Value of each one; null when it has to be read from the sentence. */
  each: ReadAmount | null;
  /** What `readAmount` finds is the total, not each one. */
  divide: boolean;
};

type Count = {
  count: number;
  start: number;
  end: number;
  /** "em", "por" and the like. */
  lead: string;
  /** "12x" and "12 vezes", unlike "12 parcelas" and "12 meses". */
  times: boolean;
  months: boolean;
  /** "1200 em 12", "300 5 meses": is it the total or each one? */
  unsure: boolean;
};

/** Sold by the month, so "12 meses" is what was bought. */
const BY_MONTH =
  /^(garantia|seguro|assinatura|plano|academia|curso|netflix|disney|spotify|vacina|bebe|aluguel)$/;

const COUNTED = phrase(
  `(?<tens>(vinte|trinta) e )?(?<n>${COUNT})(?<unit>x| (x|vez(es)?|pagamentos|boletos|cheques|${EACH_WORD}|mensais|mes(es)?))?`,
);

/** "12x", "12 vezes", "doze parcelas", "em 12 meses", "parcelei em 12". */
function countAt(tokens: Token[], start: number, split: boolean): Count | null {
  const found = COUNTED.exec(phraseAt(tokens, start, 4));
  if (!found) return null;
  const { tens = '', n = '', unit = '' } = found.groups!;
  const ten = tens === '' ? 0 : tens.startsWith('vinte') ? 20 : 30;
  const count = countOf(n)! + ten;
  const end = start + found[0].split(' ').length;
  const before = wordAt(tokens, start - 1);
  const months = unit.startsWith(' mes');
  const papers = /boletos|cheques/.test(unit);
  const spanned = /^(por|durante)$/.test(before);
  const leadStart = spanned
    ? start - 1
    : leadInStart(
        tokens,
        start,
        wordSet(
          'em ate parcelado parcelada parcelados parceladas dividido dividida',
        ),
      );
  const of = wordAt(tokens, end) === 'de';
  // "carro 900 parcela 3/12", "academia 120 mensalidade": one of them.
  const one = / (parcela|prestacao|mensalidade|vez)$/.test(unit) && count !== 1;
  const skipped =
    (one && (unit === ' vez' || !(of || before === 'em'))) ||
    // "parcela 3 de 12", but "300 a parcela 5x"
    (/^parcelas?$/.test(before) && unit !== 'x') ||
    (count < 2 && !of && unit === '') ||
    (papers && before !== 'em') ||
    // "dividi 80 em 2 mercados"
    (unit === '' && (before !== 'em' || isQuantity(tokens, start)));
  if (skipped) return null;
  const value = amountEndingAt(tokens, leadStart);
  // "sofá em cinco 1500", but not "jantar em dois 90"
  const spelled =
    /^[a-z]/.test(n) && count > 2 && !/^[a-z]/.test(wordAt(tokens, end));
  const bare = unit === '' && !(split || start - leadStart > 1);
  const loose =
    months &&
    !/^(em|por|durante)$/.test(before) &&
    !(of && amountAt(tokens, end + 1));
  if (bare && !value && !spelled) return null;
  if (loose) {
    const sold = tokens.some(({ norm }) =>
      value ? /^(garantia|seguro|bebe)$/.test(norm) : BY_MONTH.test(norm),
    );
    if (count < 2 || sold || !(value ?? amountAt(tokens, end))) return null;
  }
  return {
    count,
    start: leadStart,
    end,
    lead: leadStart < start ? before.replace('ate', 'em') : '',
    times: /x$|vezes$/.test(unit),
    months,
    unsure: bare || loose || papers,
  };
}

function amountEndingAt(tokens: Token[], end: number): AmountMatch | null {
  for (let index = Math.max(0, end - 6); index < end; index += 1) {
    const match = amountAt(tokens, index);
    if (match?.end === end) return match;
  }
  return null;
}

/** Past "sem juros", "iguais", "cada parcela" and the like. */
function skipExtras(tokens: Token[], index: number) {
  let end = index;
  for (;;) {
    const extra = EXTRAS.exec(phraseAt(tokens, end, 2))?.[0];
    if (!extra) return end;
    end += extra.split(' ').length;
  }
}

/** "parcelas de 250", "199,90 a parcela": where the words around it start. */
function eachSaid(tokens: Token[], match: AmountMatch) {
  const lead = leadInStart(tokens, match.index, wordSet('de r$'));
  if (phrase(EACH_WORD).test(wordAt(tokens, lead - 1))) {
    const start = leadInStart(tokens, lead - 1, wordSet('com em a as'));
    return { start, count: lead - start };
  }
  return phrase('(a|cada|por|de) (parcela|prestacao|mensalidade)').test(
    phraseAt(tokens, match.end, 2),
  )
    ? { start: match.end, count: 2 }
    : null;
}

/** Marks a value as read, with the "de" or "no total de" before it. */
function takeAmount(tokens: Token[], match: AmountMatch) {
  let start = leadInStart(tokens, match.index, AMOUNT_LEAD_INS);
  if (start < match.index && /^(no|o)$/.test(wordAt(tokens, start - 1))) {
    start -= 1;
  }
  consume(tokens, start, match.end - start);
}

/** Uses up the amount too, so a refused sentence leaves a clean name. */
function refuseParts(tokens: Token[], count: number, message: string) {
  const match = pickAmount(tokens);
  if (match) takeAmount(tokens, match);
  return { count, each: refuseAmount(message), divide: false };
}

function askParts(count: number, cents?: number) {
  return cents == null
    ? `Escreva "${count}x de 100" ou "1200 em ${count}x"`
    : `Escreva "${count}x de ${plain(cents)}" ou "${plain(cents)} em ${count}x"`;
}

type InstallmentOptions = {
  /** The verb already said it: "parcelei a TV em 12". */
  split: boolean;
  /** Repeats every month: "90 todo mês por 6 meses". */
  monthly: boolean;
  /** Position in the sentence of "por mês". */
  monthlyAt: number | null;
  /** "paguei 2 meses de 90": all of them already went out or came in. */
  settled: boolean;
  /** "faxina 4x 160 no mês": times in a month, never one a month. */
  thisMonth: string | null;
};

/** "12x de 100", "12 parcelas de 99,90", "1200 em 12x", "300 em 3 vezes". */
export function readInstallments(
  tokens: Token[],
  options: InstallmentOptions,
): Installments | null {
  for (const index of tokens.keys()) {
    const found = countAt(tokens, index, options.split);
    if (!found) continue;
    const parts = readParts(tokens, index, found, options);
    if (parts) return parts;
  }
  return null;
}

function readParts(
  tokens: Token[],
  index: number,
  { count, start, end: counted, lead, times, months, unsure }: Count,
  { monthly, monthlyAt, settled, thisMonth }: InstallmentOptions,
): Installments | null {
  let end = skipExtras(tokens, counted);
  const ask = (message: string) => {
    consume(tokens, start, end - start);
    return refuseParts(tokens, count, message);
  };
  if (count < 1) return ask(askParts(12));
  if (unsure) {
    const value =
      amountEndingAt(tokens, start) ??
      amountAt(tokens, end) ??
      pickAmount(tokens);
    return ask(askParts(count, value?.cents));
  }
  if (count > 1 && times && thisMonth) {
    return ask(`${ASK_TOTAL} ou tire "${thisMonth}"`);
  }
  const saysOf = wordAt(tokens, end) === 'de';
  const valueAt = saysOf ? end + 1 : end;
  const marked = wordAt(tokens, valueAt) === 'r$' ? valueAt + 1 : valueAt;
  const each = amountAt(tokens, marked);
  const value = each && (saysOf || !isOtherNumber(tokens, each)) ? each : null;

  if (count > 1 && value && !times && lead !== 'em') {
    const advance = tokens.some(({ norm }) => ADVANCE.test(norm));
    if (settled || (months && advance)) {
      return ask(
        `Se ainda faltam, escreva "${count}x de ${plain(value.cents)}". Se não, o valor total`,
      );
    }
  }
  // "1 + 5x de 300" is 6 times, "100 + 5x de 200" is a down payment.
  const added = tokens[start - 1];
  const down =
    added && (added.raw === '+' || /^(mais|e)$/.test(added.norm))
      ? amountEndingAt(tokens, start - 1)
      : null;
  if (down) {
    consume(tokens, down.index, start - down.index);
    return ask(
      down.cents === 100
        ? `Escreva "${count + 1}x de ${plain(value?.cents ?? 10_000)}"`
        : 'Lance a entrada e as parcelas separadas',
    );
  }
  if (!value) {
    return readDivided(tokens, { count, start, end, lead, times }, index, {
      monthly,
      monthlyAt,
    });
  }

  if (value.unclear) return ask(value.unclear);
  // "10x de 1500 no total", unlike "12x 100 total 1200"
  const after = value.end + wholeLength(tokens, value.end);
  const isWhole =
    after > value.end &&
    !amountAt(tokens, after) &&
    !/^(de|r\$)$/.test(wordAt(tokens, after));
  if (isWhole && count > 1) {
    end = after;
    return ask(askParts(count, value.cents));
  }
  end = skipExtras(tokens, value.end);
  if (!saysOf && lead === '') {
    const price = amountAt(tokens, end);
    const glued = tokens[index]!.joined && /^\d+$/.test(tokens[marked]!.norm);
    const ratio = price ? price.cents / (value.cents * count) : 1;
    // "quadro 40x60 89,90", unlike "tv 10x150 1350"
    if (glued && (ratio < 0.5 || ratio > 1.2)) {
      tokens[index]!.raw += tokens[valueAt]!.raw;
      tokens[index]!.norm = `#${tokens[index]!.norm}`;
      tokens[valueAt]!.used = true;
      return null;
    }
    // "10x15 20", "coca 2x 8,50", "azulejo 30x60"
    const swapped = value.cents % 100 === 0 && value.cents < count * 100;
    const small =
      swapped ||
      (count <= 4 && value.cents * count < 10_000) ||
      (count <= 6 && isFirst(tokens, index)) ||
      (times && count > 1 && value.cents < 2_000) ||
      (glued && value.cents < 7_000);
    if (small || price) {
      // "geladeira 250 x 12"
      const text = swapped
        ? `${plain(value.cents)}x de ${count}`
        : `${count}x de ${plain(value.cents)}`;
      return ask(`Se parcelou, escreva "${text}". Se não, o valor total`);
    }
  }
  // "tv em 10x 2500": written like that it is often the total.
  if (!saysOf && lead === 'em' && skipExtras(tokens, counted) >= valueAt) {
    return ask(askParts(count, value.cents));
  }
  const total = amountEndingAt(tokens, start);
  consume(tokens, start, end - start);
  return withTotal(tokens, count, value, total);
}

/** "1200 em 12x", "99,90 cada em 10x", "100 por mês em 12x" */
function readDivided(
  tokens: Token[],
  { count, start, end, lead, times }: Omit<Count, 'months' | 'unsure'>,
  index: number,
  { monthly, monthlyAt }: Pick<InstallmentOptions, 'monthly' | 'monthlyAt'>,
): Installments | null {
  const ask = (message: string) => {
    consume(tokens, start, end - start);
    return refuseParts(tokens, count, message);
  };
  const said = wordAt(tokens, start - 1) === 'cada';
  const total = amountEndingAt(tokens, said ? start - 1 : start);
  const picked = pickAmount(tokens);
  const part = picked && eachSaid(tokens, picked);
  const spanned = /^(por|durante)$/.test(lead);
  const perMonth =
    said ||
    part != null ||
    (total != null && tokens[total.end - 1]!.at + 1 === monthlyAt) ||
    (monthly && spanned);
  const amounts = pricesIn(tokens);

  // "2x pizza 80" is a quantity, asked at the end.
  const next = wordAt(tokens, end);
  const things = /^[a-z]{2,}/.test(next) && !CONNECTORS.has(next);
  if (
    lead === '' &&
    !perMonth &&
    times &&
    things &&
    index === 0 &&
    count <= 6
  ) {
    return null;
  }
  if (!perMonth && count > 1 && amounts.length > 0) {
    // The value comes first and "em" says it is the whole: "1200 em 12x".
    const before = amounts.filter(({ index: at }) => at < start);
    const eachFirst = tokens
      .slice(0, picked?.index ?? 0)
      .some(({ norm, used }) => !used && phrase(EACH_WORD).test(norm));
    // Shops say "2.899,90 10x sem juros" of the whole price.
    const whole = lead === '' && phraseAt(tokens, end - 2, 2) === 'sem juros';
    const loose = lead === '' && !(whole && total);
    if (loose || spanned || before.length === 0 || eachFirst) {
      return ask(askParts(count, total?.cents ?? picked?.cents));
    }
    // "tênis 42 em 3x": the size or the value?
    const best = Math.max(...before.map(({ cents }) => cents));
    if (best < 5_000 && before.every(({ rank }) => rank === 1)) {
      const each = best < count * 100 ? 10_000 : Math.round(best / count);
      return ask(`Escreva a parcela, como "${count}x de ${plain(each)}"`);
    }
    const interest = tokens.some(
      ({ norm, used }, at) =>
        at >= start &&
        !used &&
        /^(juros|acrescimos?)$/.test(norm) &&
        tokens[at - 1]!.norm !== 'sem',
    );
    if (interest) {
      return ask(`Com juros, escreva a parcela: "${count}x de 100"`);
    }
  }
  consume(tokens, start, end - start);
  if (said) consume(tokens, start - 1);
  if (part) consume(tokens, part.start, part.count);
  return { count, each: null, divide: !perMonth };
}

/** "12x de 100" with whatever total or down payment is also written. */
function withTotal(
  tokens: Token[],
  count: number,
  value: AmountMatch,
  adjacent: AmountMatch | null,
): Installments {
  const whole = value.cents * count;
  const year = adjacent != null && isOtherNumber(tokens, adjacent);
  const near = adjacent && Math.abs(adjacent.cents - whole) <= whole / 100;
  // "1000 em 10x de 110": the price, with interest or a discount. "Copa 2026
  // 3x de 116,66" has a year before it, not a total.
  if (adjacent && adjacent.cents > value.cents && (!year || near)) {
    const ratio = adjacent.cents / whole;
    // "tênis 42 5x de 39,90": too little to be the price or a down payment.
    const size = ratio < 0.9 && adjacent.rank === 1 && adjacent.cents < 10_000;
    if (!size && (ratio < 0.5 || ratio > 1.1)) {
      return refuseParts(tokens, count, ASK_ONE_AMOUNT);
    }
    if (!size) takeAmount(tokens, adjacent);
  }
  // "1200 em 12x de 100": the total repeats what is already known.
  for (const position of tokens.keys()) {
    const other = amountAt(tokens, position);
    if (!other || isMeasure(tokens, position)) continue;
    if (Math.abs(other.cents - whole) <= count) takeAmount(tokens, other);
  }
  const fee = tokens.some(({ norm, used }) => !used && FEE.test(norm));
  const confirmed = isConfirmed(tokens, value);
  for (const match of amountsIn(tokens)) {
    if (isOtherNumber(tokens, match)) continue;
    const after = match.index > value.index;
    const larger = match.cents > value.cents;
    // "12x de 100 frete 50", "mercado 200 12x de 100"
    if (match.rank > 1 || fee || (larger && match.cents >= 10_000)) {
      return refuseParts(tokens, count, ASK_ONE_AMOUNT);
    }
    if (after && !confirmed) return refuseParts(tokens, count, askWhich(value));
  }
  return { count, each: checkAmount(value.cents), divide: false };
}

const ABOUT = phrase('mais ou menos|cerca de|em torno de|aprox\\w*|quase');
/** "12x de 100, primeira parcela em janeiro" says nothing more. */
const PART_WORDS = phrase(
  'faltam?|restam|sem entrada|(sem|com|mais) (juros|acrescimo)|((a|as|com|cada|por|primeira|1[aª]) )*parcelas?',
);
const ASK_COUNT = 'Em quantas vezes? Escreva "12x de 100"';

/** Value of one installment, or of the whole thing when there are none. */
export function readTotalOrEach(
  tokens: Token[],
  parts: Installments | null,
  split: Direction['split'],
): ReadAmount {
  dropPhrases(tokens, ABOUT);
  const read = totalOrEach(tokens, parts, split);
  // A lone "R$" is an amount still being typed, never part of the name.
  for (const token of tokens) if (token.norm === 'r$') token.used = true;
  return read;
}

function totalOrEach(
  tokens: Token[],
  parts: Installments | null,
  split: Direction['split'],
): ReadAmount {
  // A bill split among friends is never paid in installments.
  if (split === 'rach') {
    if (!parts?.each) readAmount(tokens);
    return refuseAmount('Escreva só a sua parte, sem "rachei"');
  }
  if (parts && parts.count !== 1) {
    // "10x de 150, segunda parcela dia 5"
    const late = findPhrase(
      tokens,
      phrase('(segunda|terceira|quarta|quinta|ultima|[2-9][aª]) parcela'),
    );
    const read = parts.each ?? readAmount(tokens);
    if (late) return refuseAmount(ASK_LEFT);
    dropPhrases(tokens, PART_WORDS);
    if (read.cents == null || !parts.divide) return read;
    const each = Math.round(read.cents / parts.count);
    // "89,90 em 12x" is more likely 12 times that than 7,49 a month.
    if (each > 0 && each < 1_000) {
      return refuseAmount(
        `Escreva "${parts.count}x de ${plain(read.cents)}" ou "${parts.count}x de ${plain(each)}"`,
      );
    }
    return checkAmount(each);
  }
  if (parts?.each) return parts.each;
  if (split) {
    readAmount(tokens);
    return refuseAmount(
      split === 'parcel' ? ASK_COUNT : 'Escreva "2x de 100" ou só a sua parte',
    );
  }
  // "tv x10 150" may be 10 installments; "poco x6 1599" is a phone.
  const times = tokens.find(
    ({ norm, used }) => !used && /^x\d{1,2}$/.test(norm),
  );
  const confirmed = tokens.some(({ norm }) => norm.startsWith('r$'));
  const read = readAmount(tokens);
  if (!times || confirmed || read.cents == null) return read;
  const value = plain(read.cents);
  return refuseAmount(
    `Escreva "${times.norm.slice(1)}x de ${value}" ou "R$ ${value}"`,
  );
}
