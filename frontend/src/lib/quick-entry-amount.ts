import { fromCents } from '@/lib/money';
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
  'reais real conto contos pila pilas pau paus mangos',
);
const AMOUNT_LEAD_INS = wordSet(
  'de por deu custou foi saiu ficou total valor uns umas r$',
);

const ASK_ONE_AMOUNT = 'Escreva um valor só';
const ASK_TOTAL = 'Escreva o valor total';
const ASK_FINAL = 'Escreva só o valor final, já com a conta feita';
const ASK_CENTS = 'Escreva os centavos com vírgula, como 45,90';

type AmountMatch = {
  index: number;
  end: number;
  cents: number;
  /** "R$ 18" beats "23,50", which beats a loose "99". */
  rank: number;
};

function isCentsWord(tokens: Token[], index: number) {
  return /^centavos?$/.test(wordAt(tokens, index));
}

/** What comes numbered: "apto 1201", "linha 474". */
const NUMBERED = wordSet(
  'apto apartamento ap apt aro bloco posto sala lote numero n nº linha onibus br km quarto',
);

/** A name that happens to be a number: the 99 ride, the 7 Belo candy. */
function isNumberInName(tokens: Token[], index: number) {
  const { norm } = tokens[index]!;
  const before = wordAt(tokens, index - 1);
  return (
    (norm === '99' &&
      (index === 0 || /^(da|na|no|corrida|app|uber|taxi)$/.test(before))) ||
    (norm === '7' && wordAt(tokens, index + 1) === 'belo') ||
    // "km 45" of a road, but "corrida 10 km 80" costs 80.
    (NUMBERED.has(before) && !/^\d/.test(wordAt(tokens, index - 2))) ||
    // "ipva 2026 1350"
    /^20[23]\d$/.test(norm)
  );
}

const MEASURE =
  /^(k?g|m[gl]|l|lt|litros?|km|c?m|mm|[qk]uilos?|gramas?|metros?|un|unidades?|duzias?|polegadas?|h|horas?|min|minutos?|[gtm]b|megas?|gigas?|pol|w|v)$/;
const NOT_PLURAL = wordSet(
  'gas onibus tenis lapis mes mais tres dois atras das dos nas nos pos reais contos pilas paus mangos centavos vezes parcelas juros',
);

function isMeasure(tokens: Token[], index: number) {
  return MEASURE.test(nextWord(tokens, index));
}

/** "30 ovos", "2 pizzas": a number followed by a plural counts things. */
function isQuantity(tokens: Token[], index: number) {
  const next = nextWord(tokens, index);
  return (
    isMeasure(tokens, index) ||
    (/^[a-z]{2,}s$/.test(next) && !NOT_PLURAL.has(next))
  );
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
  // "50 centavos"
  if (!decimals && isCentsWord(tokens, end)) {
    return { index, end: end + 1, cents: cents / 100, rank: 3 };
  }
  if (nextWord(tokens, end - 1) === 'mil') {
    cents *= 1000;
    end += 1;
    // "2 mil e 500"
    if (
      nextWord(tokens, end - 1) === 'e' &&
      /^\d{1,3}$/.test(nextWord(tokens, end)) &&
      !isCentsWord(tokens, end + 2)
    ) {
      cents += Number(wordAt(tokens, end + 1)) * 100;
      end += 2;
    }
  }
  let marked =
    match[1] != null ||
    (!dotted && match[4] != null) ||
    wordAt(tokens, index - 1) === 'r$' ||
    CURRENCY_WORDS.has(wordAt(tokens, end));
  if (CURRENCY_WORDS.has(wordAt(tokens, end))) end += 1;

  // "45 e 90", "45 reais e 5 centavos"
  let spoken = false;
  if (!decimals && nextWord(tokens, end - 1) === 'e') {
    const written = nextWord(tokens, end);
    const named = isCentsWord(tokens, end + 2);
    if (/^\d{2}$/.test(written) || (named && /^\d$/.test(written))) {
      cents += Number(written);
      end += named ? 3 : 2;
      spoken = true;
      marked ||= named;
    }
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
  const strong = precise || spoken || introduced;
  return { index, end, cents, rank: marked ? 3 : strong ? 2 : 1 };
}

function amountsIn(tokens: Token[]) {
  return [...tokens.keys()]
    .map((index) => amountAt(tokens, index))
    .filter((match) => match != null);
}

/** Whether the number says something else than how much it cost. */
function isOtherNumber(tokens: Token[], { index, rank }: AmountMatch) {
  if (rank > 1) return false;
  return isNumberInName(tokens, index) || isQuantity(tokens, index);
}

function pickAmount(tokens: Token[]): AmountMatch | null {
  const found = amountsIn(tokens);
  const best = Math.max(0, ...found.map(({ rank }) => rank));
  let candidates = found.filter(({ rank }) => rank === best);
  if (best !== 1) return candidates[0] ?? null;

  // "99 23" is a R$ 23 ride with 99, and "30 ovos 22" costs 22. When only
  // names or quantities are left, the largest wins.
  const money = candidates.filter((match) => !isOtherNumber(tokens, match));
  const named = candidates.filter(({ index }) => !isQuantity(tokens, index));
  candidates = money.length > 0 ? money : named.length > 0 ? named : candidates;
  return candidates.reduce((top, match) =>
    match.cents > top.cents ? match : top,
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
const FEE = /^(multa|juros|taxa|frete|entrega|gorjeta|troco)$/;

/** "45 90", "100 + 50", "mercado 200 150": which one was paid? */
function rivalOf(tokens: Token[], chosen: AmountMatch): string | null {
  const fee = tokens.some(({ norm, used }) => !used && FEE.test(norm));
  for (const other of amountsIn(tokens)) {
    if (other.index < chosen.end && other.end > chosen.index) continue;
    if (isOtherNumber(tokens, other)) continue;
    if (other.rank > 1 || fee) return ASK_ONE_AMOUNT;

    const [first, last] =
      other.index < chosen.index ? [other, chosen] : [chosen, other];
    // "1 pizza e 1 coca 60"
    if (other.cents > 100 && isLinked(tokens, first.end, last.index)) {
      return ASK_ONE_AMOUNT;
    }
    const lead = leadInStart(tokens, last.index, wordSet('r$'));
    const touching = first.end === lead;
    // "Xbox 360 500 reais", "Xbox 360 por 1200": it says which is the price.
    const led = leadInStart(tokens, last.index, AMOUNT_LEAD_INS);
    const priced = chosen.rank === 3 || (chosen.rank === 2 && led < lead);
    if (priced && other === first && first.end === led) continue;
    if (
      touching &&
      bareInteger(tokens, last) &&
      /^\d{1,2}$/.test(tokens[last.index]!.norm) &&
      !/[.,]/.test(tokens[first.index]!.norm)
    ) {
      return ASK_CENTS;
    }
    // "tênis 42 por 5"
    if (other === last && wordAt(tokens, other.index - 1) === 'por') {
      return ASK_ONE_AMOUNT;
    }
    // "mercado 45 farmácia 20" are two purchases; "tênis 42 Nike 300" is one.
    const close = other.cents >= 500 && chosen.cents < other.cents * 4;
    const later = other === last;
    if (!touching && close && (chosen.rank === 1 || later)) {
      if (chosen.rank < 3) return askWhich(chosen);
    }
    // Small numbers belong to the name ("iPhone 15"); 200 next to 150 do not.
    if (other.cents >= 5_000) {
      const [small, large] = [other.cents, chosen.cents].sort((a, b) => a - b);
      if (large! < small! * 10 || other.cents > chosen.cents) {
        return ASK_ONE_AMOUNT;
      }
    }
  }
  return null;
}

function askWhich({ cents }: AmountMatch) {
  return `Se ${plain(cents)} é o valor, escreva "R$ ${plain(cents)}"`;
}

/** "3 camisas de 50", "3 camisas 50 cada", "4,40 x 2": one or all of them? */
function eachOrAll(tokens: Token[], chosen: AmountMatch): string | null {
  const lead = leadInStart(tokens, chosen.index, wordSet('r$'));
  const saysOf = wordAt(tokens, lead - 1) === 'de';
  if (saysOf) {
    const counted = countOf(wordAt(tokens, lead - 3));
    const things = /^[a-z]{2,}s$/.test(wordAt(tokens, lead - 2));
    // "3x pizza de 40"
    if (/^\d{1,2}x$/.test(wordAt(tokens, lead - 3))) return ASK_TOTAL;
    if (counted != null && counted > 1 && things) return ASK_TOTAL;

    // "sofá 10 de 99,90": an "x" may be missing.
    const count = wordAt(tokens, lead - 2);
    if (/^\d{1,2}$/.test(count) && Number(count) > 1) {
      const named =
        isNumberInName(tokens, lead - 2) ||
        /^parcelas?$/.test(wordAt(tokens, lead - 3));
      if (!named) {
        return `Escreva "${count}x de ${plain(chosen.cents)}" ou tire o "de"`;
      }
    }
  }
  if (tokens.some(({ norm, used }) => !used && norm === 'cada')) {
    return ASK_TOTAL;
  }
  const times = wordAt(tokens, chosen.end) === 'x' ? chosen.end + 1 : -1;
  return /^\d+$/.test(wordAt(tokens, times)) ? ASK_TOTAL : null;
}

/** "200 com 20% de desconto", "200 metade no pix": the sum is still to do. */
function unfinishedMath(tokens: Token[]): string | null {
  const words = tokens.filter(({ used }) => !used).map(({ norm }) => norm);
  if (words.some((word) => /^metade$/.test(word))) {
    return 'Escreva quanto você pagou, sem "metade"';
  }
  const percent = words.findIndex((word) => /^\d+([.,]\d+)?%$/.test(word));
  if (percent < 0) return null;
  // "chocolate 70%" is a name.
  const changes =
    /^(com|mais|menos)$/.test(words[percent - 1] ?? '') ||
    words.some((word) =>
      /^(desconto|off|gorjeta|servico|juros|multa|taxa|acrescimo)$/.test(word),
    );
  return changes ? ASK_FINAL : null;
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
      return refuseAmount('Escreva o valor em números');
    }
    if (!unreadable) return refuseAmount('Falta o valor', true);
    unreadable.used = true;
    return /x/.test(unreadable.norm)
      ? refuseAmount(ASK_TOTAL)
      : refuseAmount('Não entendi o valor. Escreva como 45,90');
  }

  if (match.rank === 1 && isOtherNumber(tokens, match)) {
    const { norm } = tokens[match.index]!;
    if (isMeasure(tokens, match.index)) {
      return refuseAmount('Falta o valor', true);
    }
    if (isQuantity(tokens, match.index) || /^20\d{2}$/.test(norm)) {
      // "2 pizzas" is still being typed; "200 compras" may be the value.
      return match.cents <= 1200
        ? refuseAmount('Falta o valor', true)
        : refuseAmount(`Se ${norm} é o valor, escreva "R$ ${norm}"`);
    }
  }

  const issue =
    unfinishedMath(tokens) ??
    rivalOf(tokens, match) ??
    eachOrAll(tokens, match);
  let start = leadInStart(tokens, match.index, AMOUNT_LEAD_INS);
  // "no total de 50"
  if (/^(no|o)$/.test(wordAt(tokens, start - 1)) && start < match.index) {
    if (/^(total|valor)$/.test(wordAt(tokens, start))) start -= 1;
  }
  consume(tokens, start, match.end - start);
  return issue ? refuseAmount(issue) : checkAmount(match.cents);
}

// --------------------------------------------------------------- installments

const INSTALLMENT_LEAD_INS = wordSet(
  'em ate parcelado parcelada parcelados parceladas dividido dividida',
);
const INSTALLMENT_UNIT =
  /^(x|vezes|pagamentos|parcelas?|prestac(ao|oes)|mensalidades?|mensais)$/;
const CONNECTORS = wordSet(
  'de do da dos das no na nos nas em com pra para por',
);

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
  const leadStart = leadInStart(tokens, first, INSTALLMENT_LEAD_INS);
  // "carro 900 parcela 3/12", "academia 120 mensalidade": one of them.
  const single =
    /^(parcela|prestacao|mensalidade)$/.test(unit) &&
    count !== 1 &&
    wordAt(tokens, index + 2) !== 'de';
  const counted = glued != null || (INSTALLMENT_UNIT.test(unit) && !single);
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
  // "4,40 x 2" and "parcela 3 de 12"
  if (/^parcelas?$/.test(before)) return null;

  const spanned = /^(por|durante)$/.test(before);
  return {
    count,
    start: spanned ? first - 1 : leadStart,
    end: glued != null || bare ? index + 1 : index + 2,
    lead: spanned || leadStart < first ? before : '',
  };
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
    } else if (/^(iguais|fixas|mensais)$/.test(wordAt(tokens, end))) end += 1;
    else return end;
  }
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
};

/** "12x de 100", "12 parcelas de 99,90", "1200 em 12x", "300 em 3 vezes". */
export function readInstallments(
  tokens: Token[],
  { split, monthly, monthlyAt }: InstallmentOptions,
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
    const withInterest = tokens.slice(found.end).some(({ norm }, at, rest) => {
      return norm === 'com' && rest[at + 1]?.norm === 'juros';
    });
    const saysOf = wordAt(tokens, end) === 'de';
    const valueAt = saysOf ? end + 1 : end;
    const each =
      amountAt(tokens, valueAt) ??
      (wordAt(tokens, valueAt) === 'r$' ? amountAt(tokens, valueAt + 1) : null);
    const value =
      each && (saysOf || !isOtherNumber(tokens, each)) ? each : null;
    if (count < 1) return ask(askParts(12));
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
      end = skipExtras(tokens, value.end);
      const spaced = nextWord(tokens, index) === 'x';
      if (!saysOf && lead === '') {
        // "10x15 20", "100 x 12", "coca 2x 8,50"
        const small = count <= 4 && value.cents * count < 10_000;
        const measures = amountAt(tokens, end) != null;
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
    const perMonth =
      said ||
      (total != null && tokens[total.end - 1]!.at + 1 === monthlyAt) ||
      (monthly && /^(por|durante)$/.test(lead));
    const amounts = amountsIn(tokens).filter(
      (match) => !isOtherNumber(tokens, match),
    );

    const written = total?.cents ?? pickAmount(tokens)?.cents;

    if (lead === '' && !perMonth) {
      // "2x pizza 80" is a quantity.
      const next = wordAt(tokens, end);
      const things = /^[a-z]{2,}/.test(next) && !CONNECTORS.has(next);
      const isTimes =
        found.end === index + 1 || nextWord(tokens, index) === 'x';
      if (isTimes && things && index === 0 && count <= 6) continue;
      if (amounts.length > 0) return ask(askParts(count, written));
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
    consume(tokens, start, end - start);
    if (said) consume(tokens, start - 1);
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
    const size = ratio < 0.5 && adjacent.rank === 1 && adjacent.cents < 10_000;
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
  const rest = amountsIn(tokens).filter(
    (match) => !isOtherNumber(tokens, match),
  );
  const extra = rest.some(
    (match) =>
      match.rank > 1 ||
      (match.cents > value.cents &&
        (match.cents >= 10_000 || match.index > value.index)) ||
      tokens.some(({ norm, used }) => !used && FEE.test(norm)) ||
      // "12x de 100 mais frete 50"
      (match.index > value.index && isLinked(tokens, value.end, match.index)),
  );
  if (extra) return refuseParts(tokens, count, ASK_ONE_AMOUNT);
  return { count, each: checkAmount(value.cents), divide: false };
}

/** "12x de 100, primeira parcela em janeiro" says nothing more. */
function dropInstallmentWords(tokens: Token[]) {
  for (const index of tokens.keys()) {
    if (/^(sem|com) juros$/.test(phraseAt(tokens, index, 2))) {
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
  split: 'parcelei' | 'dividi' | null,
): ReadAmount {
  const read = totalOrEach(tokens, parts, split);
  // A lone "R$" is an amount still being typed, never part of the name.
  for (const token of tokens) if (token.norm === 'r$') token.used = true;
  return read;
}

function totalOrEach(
  tokens: Token[],
  parts: Installments | null,
  split: 'parcelei' | 'dividi' | null,
): ReadAmount {
  if (parts && parts.count !== 1) {
    // "entrada 200 + 10x de 100" are two expenses.
    const down = tokens.some(
      ({ norm, used }) => !used && /^(entrada|sinal)$/.test(norm),
    );
    const read = parts.each ?? readAmount(tokens);
    const repeated = tokens.some(
      ({ norm, used }) => !used && /^\d{1,3}x$/.test(norm),
    );
    dropInstallmentWords(tokens);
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
    ({ norm, used }) => !used && /^(parcelad|dividid|rachad)[oa]s?$/.test(norm),
  );
  if (split === 'parcelei' || divided?.norm.startsWith('parcelad')) {
    readAmount(tokens);
    if (divided) divided.used = true;
    return refuseAmount('Em quantas vezes? Escreva "12x de 100"');
  }
  if (split === 'dividi' || divided) {
    readAmount(tokens);
    return refuseAmount('Escreva "2x de 100" ou só a sua parte');
  }
  // "tv 1200 em 12" lacks the "x".
  for (const index of tokens.keys()) {
    const count = wordAt(tokens, index);
    if (!/^\d{1,2}$/.test(count) || isQuantity(tokens, index)) continue;
    if (wordAt(tokens, index - 1) !== 'em') continue;
    const total = amountEndingAt(tokens, index - 1);
    if (!total || Number(count) < 2) continue;
    consume(tokens, index - 1, 2);
    readAmount(tokens);
    return refuseAmount(askParts(Number(count), total.cents));
  }
  return readAmount(tokens);
}
