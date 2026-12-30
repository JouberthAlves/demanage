import { addMonths, type DayKey, todayKey } from '@/lib/dates';
import { readInstallments, readTotalOrEach } from '@/lib/quick-entry-amount';
import {
  ALREADY_STARTED,
  looseMonthAtEnd,
  readDate,
  readFrequency,
  resolveOneOffDate,
  resolveStart,
} from '@/lib/quick-entry-date';
import { readDirection } from '@/lib/quick-entry-kind';
import {
  consume,
  foldName,
  leadInStart,
  matches,
  phraseAt,
  type Token,
  tokenize,
  wordAt,
  wordSet,
} from '@/lib/quick-entry-tokens';
import { dayInMonth } from '@/lib/schedule';
import type {
  Card,
  ExpenseFrequency,
  Income,
  RecurringExpense,
} from '@/types/finance';

/**
 * Reads a sentence such as "mercado 45,90 ontem no nubank" into the fields of
 * an expense or income. Pure rules, no AI: each reader consumes the words it
 * understands and whatever is left over is the name.
 */

export const QUICK_ENTRY_MAX_LENGTH = 160;
const NAME_MAX_LENGTH = 100;

export type QuickEntryIssue = {
  field: 'kind' | 'amount' | 'name' | 'date' | 'frequency' | 'payment';
  /** Not written yet, as opposed to written and refused. */
  missing: boolean;
  message: string;
};

export type QuickEntry = {
  kind: 'expense' | 'income';
  name: string;
  amountCents: number | null;
  frequency: ExpenseFrequency;
  /** Day of a one-off, or first occurrence of a recurring item. */
  date: DayKey | null;
  /** Day of the month of a recurring item (31 stays 31 in short months). */
  dayOfMonth: number | null;
  /** "12x de 100": how many times `amountCents` is charged, once a month. */
  installments: number | null;
  /** Day of the last installment. */
  endsOn: DayKey | null;
  payment: 'card' | 'pix' | 'unspecified';
  card: Card | null;
  /** Category or income type as the forms store it: built-in or `tag:<id>`. */
  typeKey: string;
  /** Name of the custom tag behind `typeKey`, when there is one. */
  tagName: string | null;
  /** Something to check before saving; does not block it. */
  notice: string | null;
  issues: QuickEntryIssue[];
};

export type QuickEntryContext = {
  now: Date;
  cards: Card[];
  expenses: RecurringExpense[];
  incomes: Income[];
};

// ---------------------------------------------------------------- payment

const CARD_LEAD_INS = wordSet(
  'cartao credito debito no na pelo pela com via o a do da de',
);
const CARD_CUES = wordSet('cartao credito debito no na pelo pela com via');
/** Words in a card's name that nobody writes in the sentence. */
const CARD_FILLERS = wordSet('cartao banco credito de do da');
/**
 * Banks people call by one word of the card's name ("no nubank" for "Nubank
 * Ultravioleta"). Any other word could be a place: "no mercado" is not
 * "Mercado Pago".
 */
const BANK_WORDS = wordSet(
  'nubank inter itau bradesco santander c6 picpay neon xp btg sicoob sicredi banrisul digio',
);
/** Brands written like a bank when the card is not registered. */
const CARD_BRANDS = wordSet('visa mastercard elo amex hipercard');
const PIX_LEAD_INS = wordSet('no na via por pelo com em o de um');
/** "paguei o boleto 200" is what was paid, "no boleto" is how. */
const SLIP_LEAD_INS = wordSet('no via por pelo em com');
const DEBIT_LEAD_INS = wordSet('no na via por pelo com em o de cartao');

type CardMatch = {
  card: Card;
  start: number;
  end: number;
  /** Written as a payment ("no nubank"), not just mentioned ("nubank"). */
  cued: boolean;
  debit: boolean;
  length: number;
};

function cardWords(card: Card) {
  const words = foldName(card.name).split(' ');
  const distinctive = words.filter((word) => !CARD_FILLERS.has(word));
  return distinctive.length > 0 ? distinctive : words;
}

function cardMatchAt(
  tokens: Token[],
  card: Card,
  index: number,
  words: string[],
): CardMatch | null {
  if (!matches(tokens, index, words)) return null;
  const start = leadInStart(tokens, index, CARD_LEAD_INS);
  const leadIn = tokens.slice(start, index).map(({ norm }) => norm);
  const cued = leadIn.some((word) => CARD_CUES.has(word));
  // "jogo do Inter" talks about something else.
  if (!cued && (leadIn.length > 0 || !/[a-z]/.test(words.join('')))) {
    return null;
  }
  // "fatura nubank" is the bill, not a purchase on it; "presente pro Inter"
  // and "Inter x Grêmio" are no payment either.
  const about = /^(fatura|boleto|pro|pra|para|ao|contra)$/;
  if (!cued && about.test(wordAt(tokens, start - 1))) return null;
  if (!cued && isMatch(tokens, start, index + words.length)) return null;
  // "nubank débito", "nubank no crédito"
  let end = index + words.length;
  const mode = wordAt(tokens, end) === 'no' ? end + 1 : end;
  const written = wordAt(tokens, mode);
  if (written === 'debito' || written === 'credito') end = mode + 1;
  return {
    card,
    start,
    end,
    cued,
    debit: leadIn.includes('debito') || written === 'debito',
    length: words.length,
  };
}

/** "Inter x Grêmio", but not "em 3 x nubank". */
function isMatch(tokens: Token[], start: number, end: number) {
  return (
    (wordAt(tokens, end) === 'x' && /^[a-z]/.test(wordAt(tokens, end + 1))) ||
    (wordAt(tokens, start - 1) === 'x' &&
      /^[a-z]/.test(wordAt(tokens, start - 2)))
  );
}

function findCard(tokens: Token[], cards: Card[]): CardMatch | null {
  const found: CardMatch[] = [];
  for (const card of cards) {
    const words = cardWords(card);
    for (const index of tokens.keys()) {
      const match = cardMatchAt(tokens, card, index, words);
      if (match) found.push(match);
    }
  }
  if (found.length > 0) {
    return found.sort(
      (a, b) =>
        Number(b.cued) - Number(a.cued) ||
        b.length - a.length ||
        Number(a.card.expired ?? false) - Number(b.card.expired ?? false) ||
        b.start - a.start,
    )[0]!;
  }

  // Part of the name, when only one card fits.
  for (const [index, { norm }] of tokens.entries()) {
    const saidCard = /^(cartao|credito)$/.test(
      wordAt(tokens, leadInStart(tokens, index, wordSet('do da de')) - 1),
    );
    if (!saidCard && !BANK_WORDS.has(norm)) continue;
    const fitting = cards.filter((card) => cardWords(card).includes(norm));
    const [card] = fitting;
    if (!card || fitting.length > 1) continue;
    const match = cardMatchAt(tokens, card, index, [norm]);
    if (match?.cued) return match;
  }
  return null;
}

/** "mercado 50 débito", "mercado crédito 50": a payment without "no". */
function standsAlone(tokens: Token[], index: number) {
  const next = wordAt(tokens, index + 1);
  const before = tokens
    .slice(0, index)
    .filter(({ norm, used }) => !used && !/^(r\$)?[\d.,]+$/.test(norm));
  const thing = before[before.length - 1]?.norm ?? '';
  return (
    (next === '' || /^(r\$|[\d.,]*\d)/.test(next)) &&
    thing !== '' &&
    !/^(o|a|d[eoa]s?|fatura|boleto|conta|anuidade|vale|limite|parcela|presente)$/.test(
      thing,
    )
  );
}

function isBank(word: string) {
  return BANK_WORDS.has(word) || CARD_BRANDS.has(word);
}

/** "pix", "no débito", "em dinheiro": anything that is not a credit card. */
function readCashPayment(tokens: Token[]): 'pix' | 'unspecified' | null {
  for (const [index, { norm, used }] of tokens.entries()) {
    const inFull = phraseAt(tokens, index, 2) === 'a vista';
    if (inFull) {
      // Says there are no installments; the way it was paid may follow.
      consume(tokens, index, 2);
      continue;
    }
    if (
      used ||
      !/^(pix|debito|dinheiro|especie|boleto|transferencia|ted)$/.test(norm)
    ) {
      continue;
    }
    const start = leadInStart(
      tokens,
      index,
      norm === 'debito'
        ? DEBIT_LEAD_INS
        : /^(pix|dinheiro|especie)$/.test(norm)
          ? PIX_LEAD_INS
          : SLIP_LEAD_INS,
    );
    const alone =
      /^(debito|dinheiro)$/.test(norm) && standsAlone(tokens, index);
    if (norm !== 'pix' && start === index && !alone) continue;
    // "no débito do Itaú"
    const bank = leadInEnd(tokens, index + 1);
    const end = isBank(wordAt(tokens, bank)) ? bank + 1 : index + 1;
    consume(tokens, start, end - start);
    return norm === 'pix' ? 'pix' : 'unspecified';
  }
  return null;
}

/** Past "do", "da" or "no", when there is one. */
function leadInEnd(tokens: Token[], index: number) {
  return /^(d[oae]|n[oa])$/.test(wordAt(tokens, index)) ? index + 1 : index;
}

/**
 * "no cartão" / "no crédito" without saying which one, or saying one that is
 * not registered ("no Itaú", "no cartão da minha mãe").
 */
function readUnnamedCard(tokens: Token[]): 'any' | 'unknown' | null {
  for (const [index, { norm, used }] of tokens.entries()) {
    if (used || (norm !== 'cartao' && norm !== 'credito')) continue;
    const start = leadInStart(tokens, index, wordSet('no na pelo com o'));
    const cued = tokens
      .slice(start, index)
      .some((token) => /^(no|na|pelo|com)$/.test(token.norm));
    if (!cued && !standsAlone(tokens, index)) continue;
    let end = index + 1;
    if (matches(tokens, end, ['de', 'credito'])) end += 2;
    // "no cartão de ônibus" is what was bought, not how it was paid.
    else if (
      wordAt(tokens, end) === 'de' &&
      !/^(r\$|\d)/.test(wordAt(tokens, end + 1))
    ) {
      continue;
    }
    const owner = leadInEnd(tokens, end);
    const named = wordAt(tokens, owner);
    const unknown =
      isBank(named) ||
      (owner > end && /^[a-z]/.test(named) && wordAt(tokens, end) !== 'de');
    if (unknown) {
      end = owner + 1;
      if (/^(minha|meu)$/.test(named)) end += 1;
    }
    consume(tokens, start, end - start);
    return unknown ? 'unknown' : 'any';
  }

  for (const index of tokens.keys()) {
    if (!isBank(wordAt(tokens, index))) continue;
    const start = leadInStart(tokens, index, wordSet('no na pelo com'));
    if (start === index) continue;
    consume(tokens, start, index - start + 1);
    return 'unknown';
  }
  return null;
}

// ------------------------------------------------------------------- name

const LEADING_CONNECTORS = wordSet(
  'de do da dos das no na nos nas em com pra para pro por pelo pela o a os as um uma e',
);
/** Not "pro": it ends names such as "iPhone 15 Pro". */
const TRAILING_CONNECTORS = wordSet(
  'de do da dos das no na nos nas em com pra para por pelo pela e',
);

function readName(tokens: Token[]) {
  const words = tokens
    .map((token, index) => ({ ...token, index }))
    .filter((token) => !token.used);
  // Connectors left hanging by a consumed word ("recebi do freela"), unless
  // written as part of the name ("O Boticário", "recebi da Ana").
  const hanging = (
    word: (typeof words)[number] | undefined,
    connectors: Set<string>,
  ) => word != null && connectors.has(word.norm) && word.raw === word.norm;

  while (words[0]?.index !== 0 && hanging(words[0], LEADING_CONNECTORS)) {
    words.shift();
  }
  while (
    words[words.length - 1]?.index !== tokens.length - 1 &&
    hanging(words[words.length - 1], TRAILING_CONNECTORS)
  ) {
    words.pop();
  }

  const name = words
    .map(({ raw }) => raw)
    .join(' ')
    .replace(/^[\s,;:-]+|[\s,;:-]+$/g, '');
  return (name.charAt(0).toLocaleUpperCase('pt-BR') + name.slice(1))
    .slice(0, NAME_MAX_LENGTH)
    .trim();
}

// --------------------------------------------------------------- category

type Named = {
  name: string;
  createdAt?: string;
  customTagId?: string;
  customTag?: { name: string };
};

/** Latest item registered with this name, ignoring accents and case. */
function latestNamed<T extends Named>(items: T[], name: string): T | null {
  const wanted = foldName(name);
  let latest: T | null = null;
  for (const item of items) {
    if (foldName(item.name) !== wanted) continue;
    if (!latest || (item.createdAt ?? '') > (latest.createdAt ?? '')) {
      latest = item;
    }
  }
  return latest;
}

function readType(
  kind: QuickEntry['kind'],
  name: string,
  { expenses, incomes }: QuickEntryContext,
): Pick<QuickEntry, 'typeKey' | 'tagName'> {
  const tagOf = (item: Named) => ({
    typeKey: `tag:${item.customTagId}`,
    tagName: item.customTag?.name ?? null,
  });
  if (kind === 'income') {
    // The API refuses new "salario" entries: that one lives in the profile.
    const known = latestNamed(
      incomes.filter((income) => income.type !== 'salario'),
      name,
    );
    if (known?.customTagId) return tagOf(known);
    const freelance = /\bfreela(s|nce|nces)?\b/.test(foldName(name));
    return {
      typeKey: known?.type ?? (freelance ? 'freelance' : 'outro'),
      tagName: null,
    };
  }
  // The API refuses these two here: they come from Cofrinho and Moedas.
  const known = latestNamed(
    expenses.filter(
      ({ category, isInvoice }) =>
        !isInvoice && category !== 'cofrinho' && category !== 'investimento',
    ),
    name,
  );
  if (known?.customTagId) return tagOf(known);
  return { typeKey: known?.category ?? 'outro', tagName: null };
}

// ----------------------------------------------------------------- reader

/** Payment of an expense, once its words were consumed. */
function resolvePayment(
  match: CardMatch | null,
  cash: 'pix' | 'unspecified' | null,
  unnamedCard: 'any' | 'unknown' | null,
  cards: Card[],
): Pick<QuickEntry, 'payment' | 'card'> & { issue: QuickEntryIssue | null } {
  const issue = (message: string): QuickEntryIssue => ({
    field: 'payment',
    missing: false,
    message,
  });
  if (cash === 'pix') return { payment: 'pix', card: null, issue: null };
  if (cash || match?.debit) {
    return { payment: 'unspecified', card: null, issue: null };
  }

  const usable = cards.filter((card) => !card.expired);
  const onlyCard = usable.length === 1 ? usable[0]! : null;
  const card = match?.card ?? (unnamedCard === 'any' ? onlyCard : null);
  if (card?.expired) {
    return {
      payment: 'card',
      card: null,
      issue: issue(`O cartão ${card.name} está vencido`),
    };
  }
  if (card) return { payment: 'card', card, issue: null };
  if (!unnamedCard) return { payment: 'unspecified', card: null, issue: null };
  return {
    payment: 'card',
    card: null,
    issue: issue(
      usable.length === 0
        ? 'Você ainda não tem cartão no Perfil'
        : unnamedCard === 'unknown'
          ? 'Escreva o nome do cartão como está no Perfil'
          : 'Escreva o nome do cartão',
    ),
  };
}

/** The salary of the profile already enters by itself every month. */
function salaryNotice(
  kind: QuickEntry['kind'],
  name: string,
  incomes: Income[],
) {
  const repeated =
    kind === 'income' &&
    /\bsalario\b/.test(foldName(name)) &&
    incomes.some((income) => income.type === 'salario');
  return repeated
    ? 'O salário do seu Perfil já entra sozinho todo mês. Salve só se este for outro.'
    : null;
}

export function readQuickEntry(
  text: string,
  context: QuickEntryContext,
): QuickEntry {
  const { now, cards } = context;
  const today = todayKey(now);
  const tokens = tokenize(text);
  const issues: QuickEntryIssue[] = [];
  const refuse = (field: QuickEntryIssue['field'], message: string) =>
    issues.push({ field, missing: false, message });

  const direction = readDirection(tokens);
  const { kind } = direction;
  if (direction.issue) refuse('kind', direction.issue);
  const repeat = readFrequency(tokens);
  if (repeat.issue) refuse('frequency', repeat.issue);
  const written = readDate(tokens, today);
  let cardMatch = findCard(tokens, cards);
  if (cardMatch)
    consume(tokens, cardMatch.start, cardMatch.end - cardMatch.start);
  // "no nubank e no inter"
  const otherCard = kind === 'expense' && cardMatch && findCard(tokens, cards);
  if (otherCard && otherCard.cued) {
    consume(tokens, otherCard.start, otherCard.end - otherCard.start);
    refuse('payment', 'Escreva um cartão só');
  }
  const cash = readCashPayment(tokens);
  const beforeCard = tokens.filter(({ used }) => !used);
  const unnamedCard = cardMatch || cash ? null : readUnnamedCard(tokens);
  const cardWordsUsed = beforeCard.filter(({ used }) => used);

  // Last, over what is left: "12x no nubank de 100" is "12x de 100".
  // The "+" stays: "100 + 50" are two amounts.
  const unread = () => tokens.filter(({ used, raw }) => !used || raw === '+');
  const parts = readInstallments(unread(), {
    split: direction.split != null,
    monthly: repeat.frequency === 'mensal',
    monthlyAt: repeat.at,
  });
  const installments = parts && parts.count > 1 ? parts.count : null;
  const frequency = installments ? 'mensal' : repeat.frequency;
  if (installments && repeat.frequency === 'semanal') {
    refuse('frequency', 'Parcelas são sempre uma por mês');
  }
  const amount = readTotalOrEach(unread(), parts, direction.split);
  if (amount.issue) issues.push({ field: 'amount', ...amount.issue });

  let name = readName(tokens);
  if (!name && kind === 'income' && unnamedCard) {
    // "recebi 50 no Itaú", a bank without a card here.
    for (const token of cardWordsUsed) token.used = false;
    name = readName(tokens);
  }
  if (!name && cardMatch && (kind === 'income' || !cardMatch.cued)) {
    // "nubank 50" and "recebi 50 no nubank": the bank is the name.
    for (const token of tokens.slice(cardMatch.start, cardMatch.end)) {
      token.used = false;
    }
    cardMatch = null;
    name = readName(tokens);
  }
  if (!name) {
    issues.push({ field: 'name', missing: true, message: 'Falta o nome' });
  }

  const looseMonth = installments && !written && looseMonthAtEnd(tokens);

  let date: DayKey | null;
  let dayOfMonth: number | null = null;
  let dateNotice: string | null = null;
  if (frequency === 'unica') {
    const future =
      kind === 'expense' &&
      (written ? written.type === 'month' && written.next : direction.ahead);
    const when = resolveOneOffDate(written, today, direction.ahead);
    date = when.date;
    dateNotice = when.notice;
    if (future || (kind === 'expense' && date && date > today)) {
      refuse('date', 'Uma despesa única não pode ser no futuro');
      date = null;
    } else if (when.issue) refuse('date', when.issue);
    else if (direction.ahead && !written) {
      // Not received yet: today would put it in the balance right away.
      refuse('date', 'Escreva quando, como "dia 20" ou "todo mês"');
      date = null;
    }
  } else {
    const start = resolveStart(written, frequency, now, direction.upcoming);
    date = start.startsAt;
    dayOfMonth = start.dayOfMonth;
    if (start.issue === ALREADY_STARTED && installments) {
      refuse('date', `${start.issue}. Lance só as parcelas que faltam`);
    } else if (start.issue) refuse('date', start.issue);
    else if (looseMonth) {
      refuse('date', `Escreva "a partir de ${looseMonth}"`);
      date = null;
    } else if (kind === 'income' && direction.ahead && !written) {
      refuse('date', 'Escreva o dia, como "dia 5"');
      date = null;
    }
  }

  const endsOn =
    installments && date && dayOfMonth
      ? dayInMonth(addMonths(date.slice(0, 7), installments - 1), dayOfMonth)
      : null;

  const payment =
    kind === 'expense'
      ? resolvePayment(cardMatch, cash, unnamedCard, cards)
      : { payment: 'unspecified' as const, card: null, issue: null };
  if (payment.issue) issues.push(payment.issue);
  const notices = [salaryNotice(kind, name, context.incomes), dateNotice];

  return {
    kind,
    name,
    amountCents: amount.cents,
    frequency,
    date,
    dayOfMonth,
    installments,
    endsOn,
    payment: payment.payment,
    card: payment.card,
    ...(installments && kind === 'expense'
      ? { typeKey: 'parcela', tagName: null }
      : readType(kind, name, context)),
    notice: notices.filter(Boolean).join(' ') || null,
    issues,
  };
}
