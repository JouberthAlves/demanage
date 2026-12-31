import { addMonths, type DayKey, todayKey } from '@/lib/dates';
import {
  ASK_LEFT,
  expandThousands,
  readInstallments,
  readTotalOrEach,
} from '@/lib/quick-entry-amount';
import {
  ALREADY_STARTED,
  looseMonthAtEnd,
  monthNumber,
  NOT_IN_FUTURE,
  readDate,
  readFrequency,
  resolveOneOffDate,
  resolveStart,
} from '@/lib/quick-entry-date';
import { readDirection } from '@/lib/quick-entry-kind';
import { isTypo } from '@/lib/quick-entry-spelling';
import {
  consume,
  foldName,
  isBank,
  isDateWord,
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
  'cartao credito debito banco no na pelo pela com via o a do da de',
);
const CARD_CUES = wordSet('cartao credito debito no na pelo pela com via');
/** Words in a card's name that nobody writes in the sentence. */
const CARD_FILLERS = wordSet('cartao banco credito de do da');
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
  // "fatura nubank" is the bill, not a purchase on it; "presente pro Inter",
  // and "hotel em Porto Seguro" and "Inter x Grêmio" are no payment either.
  const about = /^(fatura|boleto|pro|pra|para|ao|contra|em)$/;
  if (!cued && about.test(wordAt(tokens, start - 1))) return null;
  if (!cued && isMatch(tokens, start, index + words.length)) return null;
  // "camisa Inter de Milão", but not "tv 10x nubank de 150"
  if (
    !cued &&
    wordAt(tokens, index + words.length) === 'de' &&
    /^[a-z]/.test(wordAt(tokens, index + words.length + 1))
  ) {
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

  // Part of the name, when only one card fits: "no c6", "mercado 80 c6".
  for (const [index, { norm }] of tokens.entries()) {
    const saidCard = /^(cartao|credito)$/.test(
      wordAt(tokens, leadInStart(tokens, index, wordSet('do da de')) - 1),
    );
    if (!saidCard && !isBank(norm)) continue;
    const fitting = cards.filter((card) => cardWords(card).includes(norm));
    const [card] = fitting;
    if (!card || fitting.length > 1) continue;
    const match = cardMatchAt(tokens, card, index, [norm]);
    if (match?.cued || (match && isBank(norm))) return match;
  }
  return null;
}

/** "mercado 50 cartão", "água 78 boleto", "tv 100 em 3x ontem cartão" */
function isAfterValue(tokens: Token[], index: number) {
  let at = index - 1;
  while (tokens[at]?.used) at -= 1;
  return /^(r\$)?[\d.,]*\dx?$|^(reais|mil|centavos|x|vez|vezes|parcelas?|prestac(ao|oes)|juros)$/.test(
    wordAt(tokens, at),
  );
}

/** "mercado 50 débito", "mercado crédito 50": a payment without "no". */
function standsAlone(tokens: Token[], index: number) {
  if (isAfterValue(tokens, index)) return true;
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
    const alone = /^(debito|dinheiro)$/.test(norm)
      ? standsAlone(tokens, index)
      : isAfterValue(tokens, index) && !/^d/.test(wordAt(tokens, index + 1));
    if (norm !== 'pix' && start === index && !alone) continue;
    // "no débito do Itaú", "débito automático"
    const bank = leadInEnd(tokens, index + 1);
    const more = wordAt(tokens, bank);
    const end = isBank(more) || more === 'automatico' ? bank + 1 : index + 1;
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
    const bank = wordAt(tokens, leadInEnd(tokens, index + 1));
    const about = /^(fatura|boleto|anuidade|taxa|juros)$/.test(
      wordAt(tokens, leadInStart(tokens, index, wordSet('do da de')) - 1),
    );
    if (!cued && !standsAlone(tokens, index) && (about || !isBank(bank))) {
      continue;
    }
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
    // "cartão nu", but not "cartão ontem" nor "cartão em 3x"
    const nickname =
      norm === 'cartao' &&
      isAfterValue(tokens, index) &&
      !/^(em|no|na|e|a|o|x|com|por|pra|para|pix|sem|todo|toda)$/.test(named) &&
      !isDateWord(named);
    const unknown =
      isBank(named) ||
      ((owner > end || nickname) &&
        /^[a-z]/.test(named) &&
        wordAt(tokens, end) !== 'de');
    if (unknown) {
      end = owner + 1;
      // "da minha mãe", "final 1234"
      if (/^(minha|meu|final)$/.test(named)) end += 1;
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

/** "no nubak", "cartão nubanck": a registered card with one letter wrong. */
function respellCards(tokens: Token[], cards: Card[]) {
  const names = cards.flatMap(cardWords).filter((word) => word.length > 4);
  for (const [index, token] of tokens.entries()) {
    const lead = wordAt(tokens, index - 1);
    if (!/^(no|do|com|pelo|cartao|credito|banco|fatura)$/.test(lead)) continue;
    // What people call it.
    if (/^(nu|roxinho)$/.test(token.norm) && names.includes('nubank')) {
      token.norm = 'nubank';
    }
    const right = names.find((name) => isTypo(token.norm, name));
    if (right && isBank(right)) token.norm = right;
  }
}

/** Kept or moved with the account, never charged to a card. */
const SAVED =
  /^(guardei|guardar|investi|investir|depositei|depositar|apliquei|aplicar|poupei|transferi|cdb|lci|lca|poupanca|cofrinho|caixinha|aporte)$/;

const ALREADY_BILLED =
  'Essa fatura já está no app. Toque em "Já paguei" em Despesas ou no Calendário.';

/** The bill of a card, not something bought with it. */
const BILL = /^(faturas?|boletos?|pagamentos?)$/;
const PAID = /^(paguei|pagamos|pago|pagar|quitei)$/;
/** Charged like any purchase: "anuidade do cartão nubank". */
const CARD_FEE = /^(juros|multa|anuidade|taxa|iof|encargos|seguro)$/;
/** Words that do not say what else was bought. */
const BILL_FILLERS = wordSet(
  'cartao credito debito pix conta dinheiro de do da no na pelo pela com em via o a meu minha mes atual total parcial parte metade resto valor minimo atrasada atrasado vencida vencido fechada aberta anterior passada vence que reais real mil r$',
);

/**
 * "fatura nubank 800", "paguei o cartão nubank": already in the app, so neither
 * a purchase on that card nor one more expense. `unnamed` is "fatura do
 * cartão", without saying which one.
 */
function readCardBill(tokens: Token[], cards: Card[]) {
  const words = tokens.map((_, index) => wordAt(tokens, index));
  if (words.some((word) => CARD_FEE.test(word))) return null;
  const bill = words.findIndex((word) => BILL.test(word));
  const saysCard = words.includes('cartao');
  /** Whether anything else is named between two positions. */
  const names = (from: number, to: number, start = 0, end = 0) =>
    words.slice(from, to).some((word, offset) => {
      const inCard = from + offset >= start && from + offset < end;
      const filler =
        BILL.test(word) ||
        BILL_FILLERS.has(word) ||
        !/^[a-z]/.test(word) ||
        monthNumber(word) > 0;
      return !inCard && !filler;
    });
  const isPaid = (start = 0, end = 0) =>
    tokens.some(
      ({ norm }, index) => PAID.test(norm) && (index < start || index >= end),
    ) || words.find((word) => word && !/^[ao]$/.test(word)) === 'conta';

  let found = false;
  for (const card of cards) {
    const full = cardWords(card);
    const spellings = [full, ...full.filter(isBank).map((word) => [word])];
    for (const start of tokens.keys()) {
      const spelled = spellings.find((name) => matches(tokens, start, name));
      if (!spelled) continue;
      found = true;
      const end = start + spelled.length;
      const lead = leadInStart(tokens, start, CARD_LEAD_INS);
      const cued = words
        .slice(lead, start)
        .some((word) => /^(no|na|pelo|com|via)$/.test(word));
      // "fatura nubank da minha mãe", but not "boleto da escola no nubank".
      const ofCard = /^cartao$/.test(words[leadInEnd(tokens, bill + 1)] ?? '');
      const near = bill >= 0 && bill < start && !names(bill, start);
      if (!cued && bill >= 0 && (near || ofCard)) return 'known';
      if (names(0, words.length, start, end)) continue;
      if (bill >= 0 || (!cued && isPaid(start, end))) return 'known';
    }
  }
  const unnamed =
    !found && saysCard && cards.length > 0 && (bill >= 0 || isPaid());
  return unnamed && !names(0, words.length) ? 'unnamed' : null;
}

// ------------------------------------------------------------------- name

const LEADING_CONNECTORS = wordSet(
  'de do da dos das no na nos nas em com pra para pro pros por pelo pela o a os as ao aos um uma e',
);
/** Not "pro": it ends names such as "iPhone 15 Pro". */
const TRAILING_CONNECTORS = wordSet(
  'de do da dos das no na nos nas em com pra para por pelo pela e que',
);

/** Verbs that tell the story of an expense. */
const TOLD = wordSet(
  'fui comi bebi abasteci guardei depositei investi apliquei perdi descontaram cobraram peguei coloquei botei contratei comecei assinei',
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
  // "fui no cinema", "aluguel pago": how it was paid is not the name.
  if (words.length > 1 && TOLD.has(words[0]!.norm)) {
    words.shift();
    while (hanging(words[0], LEADING_CONNECTORS)) words.shift();
  }
  const paid = /^(pag|comprad)[oa]s?$/.test(
    words[words.length - 1]?.norm ?? '',
  );
  if (paid && words.length > 1 && words[words.length - 2]!.norm !== 'mercado') {
    words.pop();
    const already = /^(ja|ta|esta|foi)$/;
    while (words.length > 1 && already.test(words[words.length - 1]!.norm)) {
      words.pop();
    }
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

const SETTLED = /^(paguei|pagamos|quitei|recebi|recebemos|pagou|pagaram)$/;

/** "no mês", "essa semana", unlike "no mês que vem" and "começa esse mês". */
function readThisMonth(tokens: Token[]) {
  const at = tokens.findIndex(
    ({ norm }, index) =>
      /^(n[oa]|n?es[st][ea])$/.test(norm) &&
      /^(mes|semana)$/.test(tokens[index + 1]?.norm ?? '') &&
      !/^(que|passad[oa]|anterior|seguinte|d[eo])$/.test(
        tokens[index + 2]?.norm ?? '',
      ) &&
      !/^(comec|inici|primeir|parcela|1[aª])/.test(
        tokens[index - 1]?.norm ?? '',
      ),
  );
  return at < 0 ? null : `${tokens[at]!.raw} ${tokens[at + 1]!.raw}`;
}

export function readQuickEntry(
  text: string,
  context: QuickEntryContext,
): QuickEntry {
  const { now, cards } = context;
  const today = todayKey(now);
  const tokens = tokenize(text);
  respellCards(tokens, cards);
  const issues: QuickEntryIssue[] = [];
  const refuse = (field: QuickEntryIssue['field'], message: string) =>
    issues.push({ field, missing: false, message });

  const direction = readDirection(tokens);
  const { kind } = direction;
  if (direction.issue) refuse('kind', direction.issue);
  const repeat = readFrequency(tokens);
  if (repeat.issue) refuse('frequency', repeat.issue);
  const written = readDate(tokens, today);
  const bill = kind === 'expense' ? readCardBill(tokens, cards) : null;
  const saved =
    kind === 'expense' &&
    tokens.some(({ norm }) => SAVED.test(norm)) &&
    !tokens.some(({ norm }) => /^(cartao|credito)$/.test(norm));
  let cardMatch = bill || saved ? null : findCard(tokens, cards);
  if (cardMatch)
    consume(tokens, cardMatch.start, cardMatch.end - cardMatch.start);
  // "no nubank e no inter", "no inter ou nubank"
  const otherCard = kind === 'expense' && cardMatch && findCard(tokens, cards);
  // "passagem porto seguro 900 nubank": one may be the city, but which?
  if (
    otherCard &&
    (otherCard.cued ||
      !cardMatch!.cued ||
      /^(e|ou)$/.test(tokens[otherCard.start - 1]?.norm ?? ''))
  ) {
    consume(tokens, otherCard.start, otherCard.end - otherCard.start);
    refuse('payment', 'Escreva um cartão só');
  }
  const cash = readCashPayment(tokens);
  const beforeCard = tokens.filter(({ used }) => !used);
  const otherWords = cash || bill || saved ? null : readUnnamedCard(tokens);
  if (cardMatch && otherWords === 'unknown') {
    refuse('payment', 'Escreva um cartão só');
  }
  const unnamedCard = cardMatch ? null : otherWords;
  const cardWordsUsed = beforeCard.filter(({ used }) => used);

  expandThousands(tokens);
  // Last, over what is left: "12x no nubank de 100" is "12x de 100".
  // The "+" stays: "100 + 50" are two amounts.
  const unread = () => tokens.filter(({ used, raw }) => !used || raw === '+');
  const parts = readInstallments(unread(), {
    split: direction.split === 'parcelei',
    monthly: repeat.frequency === 'mensal',
    monthlyAt: repeat.at,
    settled: tokens.some(({ norm }) => SETTLED.test(norm)),
    thisMonth: readThisMonth(tokens),
  });
  const installments = parts && parts.count > 1 ? parts.count : null;
  const frequency = installments ? 'mensal' : repeat.frequency;
  if (installments && repeat.frequency === 'semanal') {
    refuse('frequency', 'Parcelas são sempre uma por mês');
  }
  const amount = readTotalOrEach(unread(), parts, direction.split);
  // "10x de 150, já paguei a primeira"
  const said = tokens.map(({ norm }) => norm).join(' ');
  if (
    installments &&
    !amount.issue &&
    /\bja (pag|foi|foram)|\bpaguei as? (primeira|1a|\d+|duas|tres)\b/.test(said)
  ) {
    refuse('amount', ASK_LEFT);
  }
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
  // "10x de 100 em 30 dias": until the first one or between them?
  const looseDays =
    installments &&
    !written &&
    tokens.some((_, index) =>
      /^(em|com) \d+ dias$/.test(phraseAt(tokens, index, 3)),
    );

  // "todo dia 5 a partir de 2027": a date that no reader understood.
  const unreadDate = tokens.some(
    (_, index) =>
      /^(partir|daqui|retrasad[oa])$/.test(wordAt(tokens, index)) ||
      (/^(antes|depois) de$/.test(phraseAt(tokens, index, 2)) &&
        monthNumber(wordAt(tokens, index + 2)) > 0),
  );
  let date: DayKey | null;
  let dayOfMonth: number | null = null;
  let dateNotice: string | null = null;
  if (frequency === 'unica') {
    const future =
      kind === 'expense' &&
      (written ? written.type === 'month' && written.next : direction.ahead);
    const when = resolveOneOffDate(written, today, {
      ahead: direction.ahead,
      past: kind === 'expense',
    });
    date = when.date;
    dateNotice = when.notice;
    if (future || (kind === 'expense' && date && date > today)) {
      refuse('date', NOT_IN_FUTURE);
      date = null;
    } else if (when.issue) refuse('date', when.issue);
    else if (direction.ahead && !written) {
      // Not received yet: today would put it in the balance right away.
      refuse('date', 'Escreva quando, como "dia 20" ou "todo mês"');
      date = null;
    }
  } else {
    // "5x de 300 vencimento dia 10": the first one is still to come.
    const upcoming = direction.upcoming || (installments && written?.due);
    const start = resolveStart(written, frequency, now, Boolean(upcoming));
    date = start.startsAt;
    dayOfMonth = start.dayOfMonth;
    if (start.issue === ALREADY_STARTED && installments) {
      refuse('date', `${start.issue}. Lance só as parcelas que faltam`);
    } else if (start.issue) refuse('date', start.issue);
    else if (looseMonth) {
      refuse('date', `Escreva "a partir de ${looseMonth}"`);
      date = null;
    } else if (looseDays) {
      refuse('date', 'Escreva o dia da primeira parcela, como "dia 5"');
      date = null;
    } else if (kind === 'income' && direction.ahead && !written) {
      refuse('date', 'Escreva o dia, como "dia 5"');
      date = null;
    }
  }

  if (unreadDate && date) {
    refuse('date', 'Escreva o dia, como 10/01');
    date = null;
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
  if (bill === 'unnamed') refuse('payment', 'Escreva o nome do cartão');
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
    issues:
      bill === 'known'
        ? [{ field: 'kind', missing: false, message: ALREADY_BILLED }]
        : issues,
  };
}
