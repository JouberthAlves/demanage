import { addMonths, type DayKey, todayKey } from '@/lib/dates';
import {
  readDate,
  readFrequency,
  resolveOneOffDate,
  resolveStart,
} from '@/lib/quick-entry-date';
import {
  consume,
  foldName,
  leadInStart,
  matches,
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
/** Decimal(12,2), the largest amount the API stores. */
const MAX_CENTS = 999_999_999_999;

export type QuickEntryIssue = {
  field: 'amount' | 'name' | 'date' | 'payment';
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

// ------------------------------------------------------------------- kind

const INCOME_VERBS = wordSet('recebi recebo ganhei entrou caiu');
const EXPENSE_VERBS = wordSet('gastei paguei comprei parcelei dividi');

function readKind(tokens: Token[]): QuickEntry['kind'] {
  const verb = tokens.find(
    ({ norm }) => INCOME_VERBS.has(norm) || EXPENSE_VERBS.has(norm),
  );
  if (!verb) return 'expense';
  verb.used = true;
  return INCOME_VERBS.has(verb.norm) ? 'income' : 'expense';
}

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
const PIX_LEAD_INS = wordSet('no na via por pelo com em o de');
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

/** "pix", "no débito", "em dinheiro": anything that is not a credit card. */
function readCashPayment(tokens: Token[]): 'pix' | 'unspecified' | null {
  for (const [index, { norm, used }] of tokens.entries()) {
    if (used || !/^(pix|debito|dinheiro)$/.test(norm)) continue;
    const start = leadInStart(
      tokens,
      index,
      norm === 'debito' ? DEBIT_LEAD_INS : PIX_LEAD_INS,
    );
    if (norm !== 'pix' && start === index) continue;
    consume(tokens, start, index - start + 1);
    return norm === 'pix' ? 'pix' : 'unspecified';
  }
  return null;
}

/** "no cartão" / "no crédito" without saying which one. */
function readUnnamedCard(tokens: Token[]) {
  for (const [index, { norm, used }] of tokens.entries()) {
    if (used || (norm !== 'cartao' && norm !== 'credito')) continue;
    const start = leadInStart(tokens, index, wordSet('no pelo com o'));
    if (start === index) continue;
    let end = index + 1;
    if (matches(tokens, end, ['de', 'credito'])) end += 2;
    // "no cartão de ônibus" is what was bought, not how it was paid.
    else if (wordAt(tokens, end) === 'de') continue;
    consume(tokens, start, end - start);
    return true;
  }
  return false;
}

// ----------------------------------------------------------------- amount

const AMOUNT =
  /^[+-]?(r\$)?(\d+|[1-9]\d{0,2}(?:\.\d{3})+)(?:,(\d{1,2}))?(reais|real)?$/;
const DOT_AMOUNT = /^[+-]?(r\$)?(\d+)()\.(\d{1,2})$/;
const CURRENCY_WORDS = wordSet('reais real conto contos');
const AMOUNT_LEAD_INS = wordSet('de por deu custou foi r$');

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

/** A name that happens to be a number: the 99 ride, the 7 Belo candy. */
function isNumberInName(tokens: Token[], index: number) {
  const { norm } = tokens[index]!;
  return (
    (index === 0 && norm === '99') ||
    (norm === '7' && wordAt(tokens, index + 1) === 'belo')
  );
}

/** "30 ovos", "2 pizzas": a number followed by a plural counts things. */
function isQuantity(tokens: Token[], index: number) {
  return /^[a-z]{2,}s$/.test(wordAt(tokens, index + 1));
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
  if (wordAt(tokens, end) === 'mil') {
    cents *= 1000;
    end += 1;
    // "2 mil e 500"
    if (
      wordAt(tokens, end) === 'e' &&
      /^\d{1,3}$/.test(wordAt(tokens, end + 1)) &&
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
  if (!decimals && wordAt(tokens, end) === 'e') {
    const written = wordAt(tokens, end + 1);
    const named = isCentsWord(tokens, end + 2);
    if (/^\d{2}$/.test(written) || (named && /^\d$/.test(written))) {
      cents += Number(written);
      end += named ? 3 : 2;
      spoken = true;
      marked ||= named;
    }
  }
  return { index, end, cents, rank: marked ? 3 : decimals || spoken ? 2 : 1 };
}

function pickAmount(tokens: Token[]): AmountMatch | null {
  const found = [...tokens.keys()]
    .map((index) => amountAt(tokens, index))
    .filter((match) => match != null);
  const best = Math.max(0, ...found.map(({ rank }) => rank));
  let candidates = found.filter(({ rank }) => rank === best);
  if (best !== 1) return candidates[0] ?? null;

  // "99 23" is a R$ 23 ride with 99, and "30 ovos 22" costs 22. When only
  // names or quantities are left ("2 pizzas 80 reais" aside), the largest wins.
  for (const isOther of [isNumberInName, isQuantity]) {
    const money = candidates.filter(({ index }) => !isOther(tokens, index));
    if (money.length > 0) candidates = money;
  }
  return candidates.reduce((top, match) =>
    match.cents > top.cents ? match : top,
  );
}

type ReadAmount = { cents: number | null; issue: QuickEntryIssue | null };

function refuseAmount(message: string, missing = false): ReadAmount {
  return { cents: null, issue: { field: 'amount', missing, message } };
}

function checkAmount(cents: number): ReadAmount {
  if (cents <= 0) return refuseAmount('O valor precisa ser maior que zero');
  if (cents > MAX_CENTS) {
    return refuseAmount('O valor vai até R$ 9.999.999.999,99');
  }
  return { cents, issue: null };
}

function readAmount(tokens: Token[]): ReadAmount {
  const match = pickAmount(tokens);
  if (!match) {
    const unreadable = tokens.find(
      ({ used, norm }) => !used && /^[+-]?(r\$)?\d[\d.,]*[.,]\d+$/.test(norm),
    );
    // A lone "R$" is an amount still being typed, never part of the name.
    for (const token of tokens) if (token.norm === 'r$') token.used = true;
    if (!unreadable) return refuseAmount('Falta o valor', true);
    unreadable.used = true;
    return refuseAmount('Não entendi o valor. Escreva como 45,90');
  }

  const start = leadInStart(tokens, match.index, AMOUNT_LEAD_INS);
  consume(tokens, start, match.end - start);
  return checkAmount(match.cents);
}

// ----------------------------------------------------------- installments

const INSTALLMENT_LEAD_INS = wordSet(
  'em parcelado parcelada dividido dividida',
);

type Installments = {
  count: number;
  /** Value of each one; null when the sentence has the total instead. */
  each: ReadAmount | null;
};

/** "12x de 100", "12x 99,90", "1200 em 12x", "300 em 3 vezes". */
function readInstallments(tokens: Token[]): Installments | null {
  for (const [index, { norm, used }] of tokens.entries()) {
    const glued = /^(\d{1,3})x$/.exec(norm);
    const spaced =
      /^\d{1,3}$/.test(norm) && /^(x|vezes)$/.test(wordAt(tokens, index + 1));
    const count = Number(glued?.[1] ?? (spaced ? norm : 0));
    if (used || count < 1) continue;

    const start = leadInStart(tokens, index, INSTALLMENT_LEAD_INS);
    let end = index + (glued ? 1 : 2);
    let valueAt = wordAt(tokens, end) === 'de' ? end + 1 : end;
    if (wordAt(tokens, valueAt) === 'r$') valueAt += 1;
    const each = amountAt(tokens, valueAt);
    const total = each ? null : amountAt(tokens, start - 1);
    // "2x pizza 80" is a quantity.
    if (!each && !total && start === index) continue;

    if (each) end = each.end;
    if (/^(sem|com)$/.test(wordAt(tokens, end))) {
      if (wordAt(tokens, end + 1) === 'juros') end += 2;
    }
    consume(tokens, start, end - start);
    if (!each && start === index) {
      // "tv 100 12x": nobody can tell if 100 is the total or each one.
      return {
        count,
        each: refuseAmount(`Escreva "${count}x de 100" ou "1200 em ${count}x"`),
      };
    }
    if (each) {
      // "1200 em 12x de 100": the total repeats what is already known.
      for (const position of tokens.keys()) {
        const other = amountAt(tokens, position);
        if (other && Math.abs(other.cents - each.cents * count) <= count) {
          consume(tokens, position, other.end - position);
        }
      }
    }
    return { count, each: each ? checkAmount(each.cents) : null };
  }
  return null;
}

/** Value of one installment out of whatever the sentence has. */
function readInstallmentAmount(
  tokens: Token[],
  { count, each }: Installments,
): ReadAmount {
  if (each) return each;
  const total = readAmount(tokens);
  if (total.cents == null) return total;
  return checkAmount(Math.round(total.cents / count));
}

// ------------------------------------------------------------------- name

const LEADING_CONNECTORS = wordSet(
  'de do da dos das no na nos nas em com pra para pro por pelo pela o a os as um uma e',
);
const TRAILING_CONNECTORS = wordSet(
  'de do da dos das no na nos nas em com pra para pro por pelo pela',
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

function dateIssue(message: string): QuickEntryIssue {
  return { field: 'date', missing: false, message };
}

/** Payment of an expense, once its words were consumed. */
function resolvePayment(
  match: CardMatch | null,
  cash: 'pix' | 'unspecified' | null,
  unnamedCard: boolean,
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
  const card = match?.card ?? (unnamedCard ? onlyCard : null);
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
      usable.length > 0
        ? 'Escreva o nome do cartão'
        : 'Você ainda não tem cartão no Perfil',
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

  const kind = readKind(tokens);
  const writtenFrequency = readFrequency(tokens);
  const parts = readInstallments(tokens);
  const installments = parts && parts.count > 1 ? parts.count : null;
  const frequency = installments ? 'mensal' : writtenFrequency;
  const written = readDate(tokens);
  let cardMatch = findCard(tokens, cards);
  if (cardMatch)
    consume(tokens, cardMatch.start, cardMatch.end - cardMatch.start);
  const cash = readCashPayment(tokens);
  const unnamedCard =
    kind === 'expense' && !cardMatch && !cash && readUnnamedCard(tokens);

  const amount = parts
    ? readInstallmentAmount(tokens, parts)
    : readAmount(tokens);
  if (amount.issue) issues.push(amount.issue);

  let name = readName(tokens);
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

  let date: DayKey | null;
  let dayOfMonth: number | null = null;
  if (frequency === 'unica') {
    date = resolveOneOffDate(written, today);
    if (!date) issues.push(dateIssue('Essa data não existe'));
    else if (kind === 'expense' && date > today) {
      issues.push(dateIssue('Uma despesa única não pode ser no futuro'));
      date = null;
    }
  } else {
    const start = resolveStart(written, frequency, now);
    date = start?.startsAt ?? null;
    dayOfMonth = start?.dayOfMonth ?? null;
    if (!start) {
      issues.push(dateIssue('Não dá para começar nessa data'));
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
    notice: salaryNotice(kind, name, context.incomes),
    issues,
  };
}
