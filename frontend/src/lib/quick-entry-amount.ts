import { fromCents } from '@/lib/money';
import type { Direction } from '@/lib/quick-entry-kind';
import {
  consume,
  countOf,
  leadInStart,
  nextWord,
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
  'a de por deu custou foi saiu ficou total valor uns umas os r$',
);

const ASK_ONE_AMOUNT = 'Escreva um valor só';
const ASK_TOTAL = 'Escreva o valor total';
const ASK_FINAL = 'Escreva só o valor final, já com a conta feita';
const ASK_CENTS = 'Escreva os centavos com vírgula, como 45,90';
const ASK_WHOLE = 'Escreva o valor inteiro, como 4500';
const ASK_DIGITS = 'Escreva o valor em números';
const ASK_REAIS = 'Escreva o valor em reais';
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
  /^(k?g|m[gl]|l|lt|litros?|km|c?m|mm|(?:qu|k)ilos?|gramas?|metros?|un|unidades?|duzias?|polegadas?|h|horas?|min|minutos?|mcg|cps|capsulas?|comprimidos?|doses?|saches?|folhas?|paginas?|fraldas?|btus?|fios|[gtm]b|megas?|gigas?|pol|w|v|anos?|dias?|noites?|pessoas?|latas?|caixas?|garrafas?|pacotes?)$/;
/** Describes the thing instead of counting it: "tv 55 polegadas". */
const SIZE =
  /^(g|gramas?|m[gl]|c?m|mm|km|[gtm]b|megas?|gigas?|pol|polegadas?|w|v|anos?|pessoas?)$/;
const NOT_PLURAL = wordSet(
  'gas onibus tenis lapis mes mais mas tres dois antes depois atras das dos nas nos aos pros pos reais contos pilas paus mangos centavos vezes parcelas juros casas lojas americanas correios iguais fixas',
);
const CONNECTORS = wordSet(
  'de do da dos das no na nos nas em com pra para por',
);

function isMeasure(tokens: Token[], index: number) {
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
  // "Xbox 360 por 90": introduced as the price, unlike "foto 3 por 4".
  const lead = wordAt(tokens, index - 1);
  const introduced =
    (/^(deu|custou|saiu|ficou|total|valor)$/.test(lead) ||
      (lead === 'por' &&
        !(
          /^\d{1,2}$/.test(token.norm) &&
          /^\d{1,2}$/.test(wordAt(tokens, index - 2))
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
function plain(cents: number) {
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

const bareInteger = (tokens: Token[], { index, end }: AmountMatch) =>
  end === index + 1 && /^\d+$/.test(tokens[index]!.norm);

/** "30 e café 8", "100 + 50" */
function isLinked(tokens: Token[], from: number, to: number) {
  return tokens
    .slice(from, to)
    .some(({ norm, raw }) => /^(e|mais)$/.test(norm) || raw === '+');
}

/** "com multa de 24", "entrega 8": added to the price or part of it? */
const FEE = /^(multa|juros|taxa|frete|entrega|gorjeta|troco|cashback|cupom)$/;

/** "R$ 45": how the question "is 45 the value?" is answered. */
function isConfirmed(tokens: Token[], { index }: AmountMatch) {
  return [tokens[index], tokens[index - 1]].some((token) =>
    token?.norm.startsWith('r$'),
  );
}

/** "80 em 5 cervejas" and "30 ovos 22", but not "90 lucas uber 15". */
function askCounted(tokens: Token[], other: AmountMatch, chosen: AmountMatch) {
  const unsure = chosen.rank === 1 && isCount(tokens, chosen.index);
  const first = isFirst(tokens, other.index);
  if (other.index > chosen.index) {
    // "mercado 100 2 sacolas", but "jantar 90 uber 20 santos" are two.
    const between = tokens.slice(chosen.end, other.index);
    const apart = between.some(
      ({ norm, used }) => !used && !CONNECTORS.has(norm),
    );
    const small = other.cents < 500 || isFirst(tokens, chosen.index);
    return unsure || (apart && !small);
  }
  if (unsure && !first) return true;
  if (other.cents <= chosen.cents) return false;
  const things = phraseAt(tokens, other.end, chosen.index - other.end);
  const next = nextWord(tokens, chosen.index);
  return (
    !first ||
    !/^\S+( (de|do|da|com|e|r\$|por)( \S+)?)*$/.test(things) ||
    (chosen.rank === 1 && /^[a-z]/.test(next) && !CONNECTORS.has(next))
  );
}

/** Whether a number written before the value is clearly part of the name. */
function isPartOfName(
  tokens: Token[],
  other: AmountMatch,
  chosen: AmountMatch,
) {
  const ratio = chosen.cents / other.cents;
  const touching =
    other.end === leadInStart(tokens, chosen.index, wordSet('r$'));
  if (touching) {
    // "iphone 15 5000 marcas", but "mercado 20 100 pães" may have cost 20.
    const unsure = chosen.rank === 1 && isCount(tokens, chosen.index);
    return unsure ? ratio >= 100 : other.cents < 5_000 || ratio >= 10;
  }
  // "13 salário 2500" is one thing, "mercado 20 aluguel 1200" may be two.
  return (
    other.cents <= 100 ||
    (isFirst(tokens, other.index) && (ratio >= 10 || other.cents < 500))
  );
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
    const [first, last] =
      other.index < chosen.index ? [other, chosen] : [chosen, other];
    const year = /^(19|20)\d\d$/.test(tokens[other.index]!.norm);
    // "padaria 12 14.07": the 14th of July?
    if (/^\d{1,2}\.(0[1-9]|1[0-2])$/.test(tokens[chosen.index]!.norm)) {
      return ASK_ONE_AMOUNT;
    }
    // "corrida 10 km 5 + 30"
    const between = tokens.slice(first.end, last.index);
    if (between.some(({ raw }) => raw === '+')) return ASK_ONE_AMOUNT;
    // "tv 43 e 800"
    if (between.map(({ norm }) => norm).join() === 'e') return ASK_ONE_AMOUNT;
    if (isNumberInName(tokens, other.index)) {
      // "quarto 250 taxa 30", "posto 50 lanche 15"
      const model = other.cents < 10_000 && isVersion(tokens, other.index);
      const loose = model || (fee && !year);
      if (loose && other.cents > chosen.cents) return ASK_ONE_AMOUNT;
      continue;
    }
    if (isCount(tokens, other.index)) {
      const smaller = other === first || other.cents < chosen.cents;
      const sure = confirmed && smaller;
      if (!sure && askCounted(tokens, other, chosen)) return which;
      continue;
    }
    if (fee) return ASK_ONE_AMOUNT;

    // "1 pizza e 1 coca 60"
    if (other.cents > 100 && isLinked(tokens, first.end, last.index)) {
      return ASK_ONE_AMOUNT;
    }
    const lead = leadInStart(tokens, last.index, wordSet('r$'));
    const touching = first.end === lead;
    // "Xbox 360 500 reais", "Xbox 360 por 1200": it says which is the price.
    const led = leadInStart(tokens, last.index, AMOUNT_LEAD_INS);
    const priced = chosen.rank === 3 || (chosen.rank === 2 && led < lead);
    // "tv 1 200,00", "tv 2 500", but not "jantar pra 2 150"
    const pair = phraseAt(tokens, first.index, last.index - first.index + 1);
    if (
      /^([1-9] \d{3}(\D*|,\d+)|[1-9]\d \d{3},00)$/.test(pair) &&
      !/^(pra|para)$/.test(wordAt(tokens, first.index - 1))
    ) {
      const whole = first.cents * 1000 + last.cents;
      return `Escreva "R$ ${plain(whole)}" ou "R$ ${plain(last.cents)}"`;
    }
    if (priced && other === first && first.end === led) continue;
    // "livro 1984 39,90", "calça 44 189,90"
    const size =
      other.cents < 5_000 || (year && !/0$/.test(tokens[other.index]!.norm));
    if (chosen.rank === 2 && other === first && touching && size) continue;
    if (
      touching &&
      bareInteger(tokens, last) &&
      /^\d{1,2}$/.test(tokens[last.index]!.norm) &&
      !/[.,]/.test(tokens[first.index]!.norm)
    ) {
      return ASK_CENTS;
    }
    // "gol 2012 revisão R$ 1500", but "mercado 150 uber R$ 200" are two.
    const minor =
      year || other.cents < 5_000 || chosen.cents >= other.cents * 10;
    if (confirmed && minor) continue;
    if (other === last || !isPartOfName(tokens, other, chosen)) {
      if (touching && chosen.rank === 1) return askWhich(last);
      return minor ? which : ASK_ONE_AMOUNT;
    }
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

function askWhich({ cents }: AmountMatch) {
  return `Se ${plain(cents)} é o valor, escreva "R$ ${plain(cents)}"`;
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

const EACH_ONE =
  /^(o|a|por) ((?:qu|k)ilo|kg|litro|metro|un|unidade|duzia|hora|peca|pessoa|par|pacote|caixa)$/;

/** "3 camisas de 50", "4 pneus a 380", "4,40 x 2": one or all of them? */
function eachOrAll(tokens: Token[], chosen: AmountMatch): string | null {
  const lead = leadInStart(tokens, chosen.index, wordSet('r$'));
  const said = wordAt(tokens, lead - 1);
  // "carne 2kg x 45", "30 litros x 5,89", "45 x 2kg"
  const before = wordAt(tokens, lead - 2);
  if (said === 'x' && (/^\d/.test(before) || MEASURE.test(before))) {
    return ASK_TOTAL;
  }
  if (said === 'de' || said === 'a') {
    const words = tokens.slice(0, lead - 1);
    if (words.some((_, index) => isSeveral(tokens, index))) return ASK_TOTAL;
    // "gasolina 150 a 5,99", "picanha 2kg a 79,90"
    const paid = (index: number) => {
      const match = amountAt(tokens, index);
      return match != null && !isOtherNumber(tokens, match);
    };
    if (
      said === 'a' &&
      words.some(({ norm }, index) => paid(index) || WEIGHT.test(norm))
    ) {
      return ASK_TOTAL;
    }
    // "2 pix de 50", "dois pix de 50"
    const count = countOf(before) ?? 0;
    const named =
      count < 2 ||
      count > 99 ||
      isNumberInName(tokens, lead - 2) ||
      /^(parcelas?|tenis|calca|sapato|bota|sandalia)$/.test(
        wordAt(tokens, lead - 3),
      );
    if (!named) {
      // "passagens 2 a 340"; in "sofá 10 de 99,90" an "x" may be missing.
      const apart = tokens[lead - 2]!.at + 1 < tokens[lead - 1]!.at;
      return said === 'a' || apart
        ? ASK_TOTAL
        : `Escreva "${count}x de ${plain(chosen.cents)}" ou tire o "de"`;
    }
  }
  if (
    tokens.some(({ norm, used }) => !used && norm === 'cada') ||
    EACH_ONE.test(phraseAt(tokens, chosen.end, 2)) ||
    // "hotel 300 a diária 3 noites", but not "faxina 150 a diária"
    (/^(a|por) (diaria|noite|sessao|aula)$/.test(
      phraseAt(tokens, chosen.end, 2),
    ) &&
      tokens.some((_, index) => isSeveral(tokens, index)))
  ) {
    return ASK_TOTAL;
  }
  const times = wordAt(tokens, chosen.end) === 'x' ? chosen.end + 1 : -1;
  return /^\d/.test(wordAt(tokens, times)) ? ASK_TOTAL : null;
}

/** "mil e 500", "duzentos e 50": the digits are only a part of it. */
const SPELLED = wordSet(
  'mil milhao milhoes cem cento duzentos trezentos quatrocentos quinhentos seiscentos setecentos oitocentos novecentos vinte trinta quarenta cinquenta sessenta setenta oitenta noventa',
);

function isPartlySpelled(tokens: Token[], { index, end, rank }: AmountMatch) {
  // "mil e 200 reais", "2 mil e meio", "50 reais e noventa", "1 milhão"
  const lead = leadInStart(tokens, index, wordSet('r$'));
  const before = wordAt(tokens, lead - 1);
  const after = wordAt(tokens, end);
  const linked = after === 'e' ? wordAt(tokens, end + 1) : after;
  // "50 reais e cinco", but not "60 e uma coca"
  const cents =
    /^[a-z]/.test(linked) &&
    countOf(linked) != null &&
    !/^[a-z]/.test(wordAt(tokens, end + 2));
  if (
    SPELLED.has(before === 'e' ? wordAt(tokens, lead - 2) : before) ||
    SPELLED.has(linked) ||
    (after === 'e' && (/^(mei[oa]|poucos?)$/.test(linked) || cents))
  ) {
    return true;
  }
  return (
    rank < 3 &&
    tokens.some(
      ({ norm, used }, at) =>
        !used && (at < index || at >= end) && SPELLED.has(norm),
    )
  );
}

/** "200 com 20% de desconto", "200 metade no pix": the sum is still to do. */
function unfinishedMath(tokens: Token[]): string | null {
  const words = tokens.filter(({ used }) => !used).map(({ norm }) => norm);
  if (/\b(metade|meio a meio)\b/.test(words.join(' '))) {
    return 'Escreva quanto você pagou, sem "metade"';
  }
  const percent = tokens.findIndex(
    ({ norm, used }) => !used && /^[+-]?\d+([.,]\d+)?%$/.test(norm),
  );
  if (percent < 0 || /^inclus[oa]s?$/.test(wordAt(tokens, percent + 1))) {
    return null;
  }
  // "180 + 10%", "120 10%", "180 mais os 10%"; "chocolate 70%" is a name.
  const at = tokens[percent - 1]?.norm === 'os' ? percent - 1 : percent;
  const before = tokens[at - 1];
  const changes =
    /^[+-]/.test(tokens[percent]!.norm) ||
    /^d[oa]$/.test(wordAt(tokens, percent + 1)) ||
    /^(com|mais|menos|e|reais|mil)$|\d$/.test(before?.norm ?? '') ||
    /^[+-]$/.test(before?.raw ?? '') ||
    words.some((word) =>
      /^(desconto|off|gorjeta|servico|juros|multa|taxa|acrescimo)$/.test(word),
    );
  return changes ? ASK_FINAL : null;
}

/** "us$ 20", "50 euros" */
function isForeign(tokens: Token[], { index, end }: AmountMatch) {
  return (
    /^(us?\$|usd)$/.test(wordAt(tokens, index - 1)) ||
    /^(dolar|dolares|usd|euros?|eur)$/.test(wordAt(tokens, end))
  );
}

/** Amount of a sentence without installments, or the total of them. */
function readAmount(tokens: Token[]): ReadAmount {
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
    (isForeign(tokens, match) ? ASK_REAIS : null) ??
    unfinishedMath(tokens) ??
    (isPartlySpelled(tokens, match) ? ASK_DIGITS : null) ??
    match.unclear ??
    eachOrAll(tokens, match) ??
    rivalOf(tokens, match);
  let start = leadInStart(tokens, match.index, AMOUNT_LEAD_INS);
  // "no total de 50"
  if (/^(no|o)$/.test(wordAt(tokens, start - 1)) && start < match.index) {
    if (/^(total|valor)$/.test(wordAt(tokens, start))) start -= 1;
  }
  consume(tokens, start, match.end - start);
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

const INSTALLMENT_LEAD_INS = wordSet(
  'em ate parcelado parcelada parcelados parceladas dividido dividida',
);
const INSTALLMENT_UNIT =
  /^(x|vez|vezes|pagamentos|parcelas?|prestac(ao|oes)|mensalidades?|mensais)$/;
const EACH_WORD = /^(parcelas?|prestac(ao|oes)|mensalidades?)$/;

export type Installments = {
  count: number;
  /** Value of each one; null when it has to be read from the sentence. */
  each: ReadAmount | null;
  /** What `readAmount` finds is the total, not each one. */
  divide: boolean;
};

type Count = { count: number; start: number; end: number; lead: string };

/** "12x", "12 vezes", "doze parcelas", "em 12 meses", "parcelei em 12". */
function countAt(tokens: Token[], index: number, split: boolean): Count | null {
  const { norm, used } = tokens[index]!;
  if (used) return null;
  const glued = /^(\d{1,3})x$/.exec(norm);
  let count = glued ? Number(glued[1]) : countOf(norm);
  if (count == null) return null;
  let first = index;
  // "vinte e quatro vezes"
  if (/^(vinte|trinta) e$/.test(phraseAt(tokens, index - 2, 2))) {
    count += wordAt(tokens, index - 2) === 'vinte' ? 20 : 30;
    first = index - 2;
  }

  const unit = glued ? 'x' : nextWord(tokens, index);
  const before = wordAt(tokens, first - 1);
  const leadStart = leadInStart(
    tokens,
    first,
    unit === 'vez' ? wordSet('de em') : INSTALLMENT_LEAD_INS,
  );
  // "carro 900 parcela 3/12", "academia 120 mensalidade": one of them.
  const single =
    /^(parcela|prestacao|mensalidade)$/.test(unit) &&
    count !== 1 &&
    wordAt(tokens, index + 2) !== 'de';
  const counted =
    glued != null ||
    (INSTALLMENT_UNIT.test(unit) && !single && (unit !== 'vez' || count === 1));
  const months =
    /^mes(es)?$/.test(unit) &&
    (/^(em|por|durante)$/.test(before) ||
      (wordAt(tokens, index + 2) === 'de' &&
        amountAt(tokens, index + 3) != null));
  // "parcelei 1200 em 12", but not "dividi 80 em 2 mercados"
  const bare =
    !counted &&
    !months &&
    before === 'em' &&
    (split || first - leadStart > 1) &&
    !isQuantity(tokens, index);
  if (!counted && !months && !bare) return null;
  // "parcela 3 de 12", but "300 a parcela 5x"
  if (/^parcelas?$/.test(before) && glued == null) return null;

  const spanned = /^(por|durante)$/.test(before);
  return {
    count,
    start: spanned ? first - 1 : leadStart,
    end: glued != null || bare ? index + 1 : index + 2,
    lead: spanned || leadStart < first ? before : '',
  };
}

/** "12x", or the word after a loose "12". */
function unitOf(tokens: Token[], index: number) {
  const { norm } = tokens[index]!;
  return /x$/.test(norm) ? norm : nextWord(tokens, index);
}

function amountEndingAt(tokens: Token[], end: number): AmountMatch | null {
  for (let index = Math.max(0, end - 6); index < end; index += 1) {
    const match = amountAt(tokens, index);
    if (match?.end === end) return match;
  }
  return null;
}

/** Drops "sem juros", "iguais", "cada parcela" and the like. */
function skipExtras(tokens: Token[], index: number) {
  let end = index;
  for (;;) {
    if (/^(sem|com) juros$/.test(phraseAt(tokens, end, 2))) end += 2;
    else if (wordAt(tokens, end) === 'cada') {
      end += /^(uma?|parcela|mes)$/.test(wordAt(tokens, end + 1)) ? 2 : 1;
    } else if (/^(iguais|fixas|mensais|so)$/.test(wordAt(tokens, end)))
      end += 1;
    else return end;
  }
}

/** "parcelas de 250", "199,90 a parcela": where the words around it start. */
function eachSaid(tokens: Token[], match: AmountMatch) {
  const lead = leadInStart(tokens, match.index, wordSet('de r$'));
  if (EACH_WORD.test(wordAt(tokens, lead - 1))) {
    const start = leadInStart(tokens, lead - 1, wordSet('com em a as'));
    return { start, count: lead - start };
  }
  return /^(a|cada|por|de) (parcela|prestacao|mensalidade)$/.test(
    phraseAt(tokens, match.end, 2),
  )
    ? { start: match.end, count: 2 }
    : null;
}

/** Uses up the amounts too, so a refused sentence leaves a clean name. */
function refuseParts(tokens: Token[], count: number, message: string) {
  const each = refuseAmount(message);
  const match = pickAmount(tokens);
  if (match) {
    const start = leadInStart(tokens, match.index, AMOUNT_LEAD_INS);
    consume(tokens, start, match.end - start);
  }
  return { count, each, divide: false };
}

function askParts(count: number, cents?: number) {
  // "coca 5,50 x2" is more likely two of them.
  if (cents != null && count > 1 && cents < 2_000 && count <= 6) {
    return ASK_TOTAL;
  }
  return cents == null
    ? `Escreva "${count}x de 100" ou "1200 em ${count}x"`
    : `Escreva "${count}x de ${plain(cents)}" ou "${plain(cents)} em ${count}x"`;
}

/** Paid before each month comes: "caução 3 meses de 1200". */
const ADVANCE = /^(caucao|aluguel|(adiantad|atrasad)[oa]s?)$/;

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
  { split, monthly, monthlyAt, settled, thisMonth }: InstallmentOptions,
): Installments | null {
  for (const index of tokens.keys()) {
    const found = countAt(tokens, index, split);
    if (!found) continue;
    const { count, start, lead } = found;
    const ask = (message: string) => {
      consume(tokens, start, end - start);
      return refuseParts(tokens, count, message);
    };

    let end = skipExtras(tokens, found.end);
    const withInterest = tokens.some(
      ({ norm, used }, at) =>
        at >= found.end &&
        !used &&
        /^(juros|acrescimos?)$/.test(norm) &&
        tokens[at - 1]!.norm !== 'sem',
    );
    const saysOf = wordAt(tokens, end) === 'de';
    const valueAt = saysOf ? end + 1 : end;
    const each =
      amountAt(tokens, valueAt) ??
      (wordAt(tokens, valueAt) === 'r$' ? amountAt(tokens, valueAt + 1) : null);
    const value =
      each && (saysOf || !isOtherNumber(tokens, each)) ? each : null;
    if (count < 1) return ask(askParts(12));
    const isTimes = /x$|^vezes$/.test(unitOf(tokens, index));
    if (count > 1 && isTimes && thisMonth) {
      return ask(`${ASK_TOTAL} ou tire "${thisMonth}"`);
    }
    if (count > 1 && value && !isTimes && lead !== 'em') {
      const months = /^meses$/.test(nextWord(tokens, index));
      const advance = tokens.some(({ norm }) => ADVANCE.test(norm));
      if (settled || (months && advance)) {
        const parts = `${count}x de ${plain(value.cents)}`;
        return ask(
          `Se ainda faltam, escreva "${parts}". Se não, o valor total`,
        );
      }
    }
    // "1 + 5x de 300" is 6 times, "100 + 5x de 200" is a down payment.
    const added = tokens[start - 1];
    if (added && (added.raw === '+' || /^(mais|e)$/.test(added.norm))) {
      const down = amountEndingAt(tokens, start - 1);
      if (down) {
        const once = down.cents === 100;
        consume(tokens, down.index, start - down.index);
        return ask(
          once
            ? `Escreva "${count + 1}x de ${plain(value?.cents ?? 10_000)}"`
            : 'Lance a entrada e as parcelas separadas',
        );
      }
    }

    if (value) {
      if (value.unclear) return ask(value.unclear);
      if (isPartlySpelled(tokens, { ...value, rank: 3 })) {
        return ask(ASK_DIGITS);
      }
      // "10x de 1500 no total", unlike "12x 100 total 1200"
      const whole = wholeLength(tokens, value.end);
      const after = value.end + whole;
      if (
        whole > 0 &&
        count > 1 &&
        !amountAt(tokens, after) &&
        !/^(de|r\$)$/.test(wordAt(tokens, after))
      ) {
        end = after;
        return ask(askParts(count, value.cents));
      }
      end = skipExtras(tokens, value.end);
      const spaced = nextWord(tokens, index) === 'x';
      if (!saysOf && lead === '') {
        // "10x15 20", "100 x 12", "coca 2x 8,50"
        const small =
          (count <= 4 && value.cents * count < 10_000) ||
          (count <= 6 && isFirst(tokens, index)) ||
          (isTimes && count > 1 && value.cents < 2_000);
        const price = amountAt(tokens, end);
        const measures = price != null;
        const near = price && price.cents / (value.cents * count);
        // "quadro 40x60 89,90", unlike "tv 10x150 1350"
        const sized = tokens[index]!.joined && bareInteger(tokens, value);
        if (sized && near && (near < 0.5 || near > 1.2)) {
          tokens[index]!.raw += tokens[valueAt]!.raw;
          tokens[index]!.norm = `#${tokens[index]!.norm}`;
          tokens[valueAt]!.used = true;
          continue;
        }
        const swapped =
          spaced && bareInteger(tokens, value) && value.cents < count * 100;
        if (swapped) {
          consume(tokens, start, end - start);
          return refuseParts(
            tokens,
            value.cents / 100,
            `Escreva "${plain(value.cents)}x de ${count}"`,
          );
        }
        if (small || measures) {
          consume(tokens, start, end - start);
          const message = `Se parcelou, escreva "${count}x de ${plain(value.cents)}"`;
          return refuseParts(tokens, count, message);
        }
      }
      // "tv em 10x 2500": written like that it is often the total.
      if (
        !saysOf &&
        lead === 'em' &&
        skipExtras(tokens, found.end) >= valueAt
      ) {
        return ask(askParts(count, value.cents));
      }
      const total = amountEndingAt(tokens, start);
      consume(tokens, start, end - start);
      return withTotal(tokens, count, value, total);
    }

    // "99,90 cada em 10x", "100 por mês em 12x"
    const said = wordAt(tokens, start - 1) === 'cada';
    const total = amountEndingAt(tokens, said ? start - 1 : start);
    const picked = pickAmount(tokens);
    const part = picked && eachSaid(tokens, picked);
    const perMonth =
      said ||
      part != null ||
      (total != null && tokens[total.end - 1]!.at + 1 === monthlyAt) ||
      (monthly && /^(por|durante)$/.test(lead));
    const amounts = pricesIn(tokens);
    const written = total?.cents ?? picked?.cents;

    if (lead === '' && !perMonth) {
      // "2x pizza 80" is a quantity.
      const next = wordAt(tokens, end);
      const things = /^[a-z]{2,}/.test(next) && !CONNECTORS.has(next);
      const quantity = /x$/.test(unitOf(tokens, index));
      if (quantity && things && index === 0 && count <= 6) continue;
      if (amounts.length > 0 && count > 1) {
        return ask(askParts(count, written));
      }
    }
    if (/^(por|durante)$/.test(lead) && !perMonth && amounts.length > 0) {
      return ask(askParts(count, written));
    }
    if (withInterest && !perMonth && count > 1) {
      return ask(`Com juros, escreva a parcela: "${count}x de 100"`);
    }
    // "em 12x a tv de 1200": the total or each one?
    const before = amounts.filter(({ index: at }) => at < start);
    if (!perMonth && amounts.length > 0 && count > 1) {
      if (before.length === 0) return ask(askParts(count, written));
      // "tênis 42 em 3x": the size or the value?
      const best = Math.max(...before.map(({ cents }) => cents));
      if (best < 5_000 && before.every(({ rank }) => rank === 1)) {
        const each = best < count * 100 ? 10_000 : Math.round(best / count);
        return ask(`Escreva a parcela, como "${count}x de ${plain(each)}"`);
      }
    }
    // "parcela da tv 150 em 10x" speaks of each one, "150 em 10x" of all.
    const eachFirst = tokens
      .slice(0, picked?.index ?? 0)
      .some(({ norm, used }) => !used && EACH_WORD.test(norm));
    if (!perMonth && count > 1 && eachFirst) {
      return ask(askParts(count, picked?.cents));
    }
    consume(tokens, start, end - start);
    if (said) consume(tokens, start - 1);
    if (part) consume(tokens, part.start, part.count);
    return { count, each: null, divide: !perMonth };
  }
  return null;
}

/** "12x de 100" with whatever total or down payment is also written. */
function withTotal(
  tokens: Token[],
  count: number,
  value: AmountMatch,
  adjacent: AmountMatch | null,
): Installments {
  const whole = value.cents * count;
  const drop = (match: AmountMatch) => {
    let start = leadInStart(tokens, match.index, AMOUNT_LEAD_INS);
    if (start < match.index && /^(no|o)$/.test(wordAt(tokens, start - 1))) {
      start -= 1;
    }
    consume(tokens, start, match.end - start);
  };
  // "1000 em 10x de 110": the price, with interest or a discount.
  const year = adjacent != null && isOtherNumber(tokens, adjacent);
  const near = adjacent && Math.abs(adjacent.cents - whole) <= whole / 100;
  // "Copa 2026 3x de 116,66" has a year before it, not a total.
  if (adjacent && adjacent.cents > value.cents && (!year || near)) {
    const ratio = adjacent.cents / whole;
    // "tênis 42 5x de 39,90": too little to be the price or a down payment.
    const size = ratio < 0.9 && adjacent.rank === 1 && adjacent.cents < 10_000;
    if (!size && (ratio < 0.5 || ratio > 1.1)) {
      return refuseParts(tokens, count, ASK_ONE_AMOUNT);
    }
    if (!size) drop(adjacent);
  }
  // "1200 em 12x de 100": the total repeats what is already known.
  for (const position of tokens.keys()) {
    const other = amountAt(tokens, position);
    if (!other || isMeasure(tokens, position)) continue;
    if (Math.abs(other.cents - whole) <= count) drop(other);
  }
  const sum = unfinishedMath(tokens);
  if (sum) return refuseParts(tokens, count, sum);
  const fee = tokens.some(({ norm, used }) => !used && FEE.test(norm));
  const confirmed = isConfirmed(tokens, value);
  for (const match of amountsIn(tokens)) {
    if (isOtherNumber(tokens, match)) continue;
    const after = match.index > value.index;
    const larger = match.cents > value.cents;
    // "12x de 100 mais frete 50"
    const linked = after && isLinked(tokens, value.end, match.index);
    if (
      match.rank > 1 ||
      fee ||
      linked ||
      (larger && (after || match.cents >= 10_000))
    ) {
      return refuseParts(tokens, count, ASK_ONE_AMOUNT);
    }
    if (after && !confirmed) return refuseParts(tokens, count, askWhich(value));
  }
  return { count, each: checkAmount(value.cents), divide: false };
}

/** "12x de 100, primeira parcela em janeiro" says nothing more. */
function dropInstallmentWords(tokens: Token[]) {
  for (const index of tokens.keys()) {
    if (/^(sem|com|mais) (juros|acrescimo)$/.test(phraseAt(tokens, index, 2))) {
      consume(tokens, index, 2);
    }
    if (/^(falta|faltam|restam)$/.test(wordAt(tokens, index))) {
      consume(tokens, index);
    }
    if (/^primeir[ao]$/.test(wordAt(tokens, index))) {
      const left = tokens.slice(index + 1).every(({ used }) => used);
      const start = leadInStart(tokens, index, wordSet('a o com'));
      if (left) consume(tokens, start, index - start + 1);
    }
    if (!/^parcelas?$/.test(wordAt(tokens, index))) continue;
    const start = leadInStart(
      tokens,
      index,
      wordSet('a as com primeira 1a 1ª cada por'),
    );
    consume(tokens, start, index - start + 1);
  }
}

/** Value of one installment, or of the whole thing when there are none. */
export function readTotalOrEach(
  tokens: Token[],
  parts: Installments | null,
  split: Direction['split'],
): ReadAmount {
  for (const index of tokens.keys()) {
    const about =
      /^(mais ou menos|cerca de|em torno de|aprox\w*|quase)(?= |$)/.exec(
        phraseAt(tokens, index, 3),
      )?.[0];
    if (about) consume(tokens, index, about.split(' ').length);
  }
  const read = totalOrEach(tokens, parts, split);
  // A lone "R$" is an amount still being typed, never part of the name.
  for (const token of tokens) if (token.norm === 'r$') token.used = true;
  return read;
}

/** "em 3", "por 4 pessoas" of a shared bill. */
function dropPeople(tokens: Token[]) {
  for (const index of tokens.keys()) {
    if (!/^(em|por|entre|pra|para) \d{1,2}$/.test(phraseAt(tokens, index, 2))) {
      continue;
    }
    const people = /^(pessoas?|amigos)$/.test(wordAt(tokens, index + 2));
    consume(tokens, index, people ? 3 : 2);
  }
}

const PAPERS = /^(boletos|cheques|parcelas|prestacoes|vezes|meses)$/;
/** Sold by the month, so "12 meses" is what was bought. */
const BY_MONTH =
  /^(garantia|seguro|assinatura|plano|academia|curso|netflix|disney|spotify|vacina|bebe|aluguel)$/;

/** "1200 em 12", "em cinco", "em 5 boletos", "em várias vezes", "300 5 meses" */
function readLackingCount(tokens: Token[]): ReadAmount | null {
  for (const index of tokens.keys()) {
    const word = wordAt(tokens, index);
    const count = countOf(word) ?? 0;
    const next = nextWord(tokens, index);
    const refuseAt = (start: number, end: number, cents?: number) => {
      consume(tokens, start, end - start);
      const each = readAmount(tokens);
      if (each.cents == null && cents == null) return each;
      return refuseAmount(
        count > 1
          ? askParts(count, cents ?? each.cents!)
          : 'Em quantas vezes? Escreva "12x de 100"',
      );
    };
    const total = amountEndingAt(tokens, index);
    if (next === 'meses' && count > 1) {
      const after = amountAt(tokens, index + 2);
      const guaranteed = tokens.some(({ norm }) =>
        total ? /^(garantia|seguro|bebe)$/.test(norm) : BY_MONTH.test(norm),
      );
      if ((total || after) && !guaranteed) {
        return refuseAt(index, index + 2, (total ?? after)!.cents);
      }
    }
    if (wordAt(tokens, index - 1) !== 'em') continue;
    const before = amountEndingAt(tokens, index - 1);
    const papers = PAPERS.test(next);
    if (count > 1) {
      const alone = /^\d/.test(word)
        ? !isQuantity(tokens, index)
        : /^(\d.*|r\$)?$/.test(next);
      // "sofá em cinco 1500", but not "jantar em dois 90"
      const spelled = /^[a-z]/.test(word) && count > 2;
      if (!papers && !(alone && (before || spelled))) continue;
      return refuseAt(index - 1, index + (papers ? 2 : 1), before?.cents);
    }
    // "em várias vezes", "em parcelas", "em 5xs"
    if (papers || (PAPERS.test(word) && before) || /^\d{1,2}x/.test(word)) {
      return refuseAt(index - 1, index + (papers ? 2 : 1));
    }
  }
  return null;
}

function totalOrEach(
  tokens: Token[],
  parts: Installments | null,
  split: Direction['split'],
): ReadAmount {
  // A bill split among friends is never paid in installments.
  if (
    split === 'rachei' ||
    tokens.some(({ norm, used }) => !used && /^rachad[oa]s?$/.test(norm))
  ) {
    if (!parts?.each) readAmount(tokens);
    dropPeople(tokens);
    return refuseAmount('Escreva só a sua parte, sem "rachei"');
  }
  if (parts && parts.count !== 1) {
    for (const index of tokens.keys()) {
      if (phraseAt(tokens, index, 2) === 'sem entrada') {
        consume(tokens, index, 2);
      }
    }
    // "entrada 200 + 10x de 100" are two expenses.
    const down = tokens.some(
      ({ norm, used }) => !used && /^(entrada|sinal)$/.test(norm),
    );
    const read = parts.each ?? readAmount(tokens);
    const repeated = tokens.some(
      ({ norm, used }) => !used && /^\d{1,3}x$/.test(norm),
    );
    // "10x de 150, segunda parcela dia 5"
    const late = tokens.some((_, index) =>
      /^(segunda|terceira|quarta|quinta|ultima|[2-9][aª]) parcela$/.test(
        phraseAt(tokens, index, 2),
      ),
    );
    dropInstallmentWords(tokens);
    if (late) return refuseAmount(ASK_LEFT);
    if (down) return refuseAmount('Lance a entrada e as parcelas separadas');
    if (repeated) return refuseAmount('Escreva uma compra de cada vez');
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

  const divided = tokens.find(
    ({ norm, used }) => !used && /^(parcelad|dividid)[oa]s?$/.test(norm),
  );
  if (split === 'parcelei' || divided?.norm.startsWith('parcelad')) {
    readAmount(tokens);
    if (divided) divided.used = true;
    return refuseAmount('Em quantas vezes? Escreva "12x de 100"');
  }
  const plural = pickAmount(tokens);
  const loose = plural && eachSaid(tokens, plural);
  // "sofá parcelas de 200"
  if (loose && /s$/.test(tokens[loose.start + loose.count - 1]!.norm)) {
    consume(tokens, loose.start, loose.count);
    readAmount(tokens);
    return refuseAmount('Em quantas vezes? Escreva "12x de 100"');
  }
  if (split === 'dividi' || divided) {
    readAmount(tokens);
    dropPeople(tokens);
    return refuseAmount('Escreva "2x de 100" ou só a sua parte');
  }
  const lacking = readLackingCount(tokens);
  if (lacking) return lacking;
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
