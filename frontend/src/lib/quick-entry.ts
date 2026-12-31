import { addMonths, type DayKey, todayKey } from '@/lib/dates';
import {
  ASK_LEFT,
  expandThousands,
  readInstallments,
  readTotalOrEach,
} from '@/lib/quick-entry-amount';
import {
  ALREADY_STARTED,
  monthNumber,
  NOT_IN_FUTURE,
  readDate,
  readFrequency,
  resolveOneOffDate,
  resolveStart,
} from '@/lib/quick-entry-date';
import { readDoubts } from '@/lib/quick-entry-doubts';
import { readDirection, SPENT } from '@/lib/quick-entry-kind';
import { isTypo } from '@/lib/quick-entry-spelling';
import {
  consume,
  dropPhrases,
  foldName,
  isBank,
  leadInStart,
  matches,
  phrase,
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
type CardMatch = {
  card: Card;
  start: number;
  end: number;
  /** Written as a payment ("no nubank"), not just mentioned ("nubank"). */
  cued: boolean;
  debit: boolean;
  credit: boolean;
  length: number;
};

function cardWords(card: Card) {
  const words = foldName(card.name).split(' ');
  const distinctive = words.filter((word) => !CARD_FILLERS.has(word));
  return distinctive.length > 0 ? distinctive : words;
}

/** Every way to write each card, whole names first. */
function cardNames(cards: Card[]) {
  const whole = cards.map((card) => ({
    card,
    words: cardWords(card),
    /** One word of it, enough for a bank or after "cartão": "no c6". */
    part: false,
  }));
  const parts = whole.flatMap(({ card, words }) =>
    words
      .filter(
        (word) =>
          whole.filter((other) => other.words.includes(word)).length === 1,
      )
      .map((word) => ({ card, words: [word], part: words.length > 1 })),
  );
  // "mercadopago"
  const glued = whole.map((it) => ({ ...it, words: [it.words.join('')] }));
  return [...whole, ...glued, ...parts.filter(({ part }) => part)];
}

function cardMatchAt(
  tokens: Token[],
  { card, words, part }: ReturnType<typeof cardNames>[number],
  index: number,
): CardMatch | null {
  if (!matches(tokens, index, words)) return null;
  const start = leadInStart(tokens, index, CARD_LEAD_INS);
  const leadIn = tokens.slice(start, index).map(({ norm }) => norm);
  const end = index + words.length;
  const after = phraseAt(tokens, end, 2);
  const before = wordAt(tokens, start - 1);
  const saidCard = leadIn.some((word) => /^(cartao|credito)$/.test(word));
  if (part && !saidCard && !isBank(words[0]!)) return null;
  const cued = leadIn.some((word) => CARD_CUES.has(word));
  // "mercado 89 banco do brasil", "mercado 60 banco inter"
  const bank = leadIn[0] === 'banco' && isAfterValue(tokens, start);
  // "jogo do Inter" talks about something else, as do "fatura nubank", "hotel
  // em Porto Seguro", "Inter x Grêmio" and "camisa Inter de Milão".
  const about =
    (leadIn.length > 0 && !bank) ||
    !/[a-z]/.test(words.join('')) ||
    /^(fatura|boleto|conta|pro|pra|para|ao|contra|em)$/.test(before) ||
    /^(x|de) [a-z]/.test(after) ||
    (before === 'x' && /^[a-z]/.test(wordAt(tokens, start - 2)));
  if (!cued && about) return null;
  // "nubank débito", "nubank no crédito"
  const mode = /^(?:no )?(debito|credito)(?= |$)/.exec(after);
  const said = [...leadIn, mode?.[1]];
  return {
    card,
    start,
    end: end + (mode?.[0].split(' ').length ?? 0),
    cued,
    debit: said.includes('debito'),
    credit: said.includes('credito'),
    length: part ? 0 : words.length,
  };
}

/** Written between what was bought and the value, by a name with two uses. */
function isPartOfThing(tokens: Token[], { start, end }: CardMatch) {
  const name = tokens[end - 1]!.norm;
  const valued = tokens.slice(end).some(({ norm }) => /^(r\$|\d)/.test(norm));
  return (
    (name === 'inter' || !isBank(name)) &&
    /^[a-z]/.test(wordAt(tokens, start - 1)) &&
    !isAfterValue(tokens, start) &&
    valued
  );
}

function findCard(tokens: Token[], cards: Card[]): CardMatch | null {
  const found = cardNames(cards).flatMap((name) =>
    [...tokens.keys()].flatMap((at) => cardMatchAt(tokens, name, at) ?? []),
  );
  const [best] = found.sort(
    (a, b) =>
      Number(b.length > 0) - Number(a.length > 0) ||
      Number(b.cued) - Number(a.cued) ||
      b.length - a.length ||
      Number(a.card.expired ?? false) - Number(b.card.expired ?? false) ||
      b.start - a.start,
  );
  return best ?? null;
}

/** "mercado 50 cartão", "água 78 boleto", "tv 100 em 3x ontem cartão" */
function isAfterValue(tokens: Token[], index: number) {
  return /^(r\$)?[\d.,]*\dx?$|^(reais|mil|centavos|x|vez|vezes|parcelas?|prestac(ao|oes)|juros)$/.test(
    wordAt(tokens, index - 1),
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

const CASH = phrase(
  '(?<lead>((no|na|via|por|pelo|com|em|o|de|um|cartao) )*)(?<way>pix|debito|dinheiro|especie|boleto|transferencia|ted)( (d[oae] |n[oa] )?(?<bank>\\S+))?',
);

/** "pix", "no débito", "em dinheiro": anything that is not a credit card. */
function readCashPayment(tokens: Token[]): 'pix' | 'unspecified' | null {
  // Says there are no installments; the way it was paid may follow.
  dropPhrases(tokens, phrase('a vista'));
  for (const start of tokens.keys()) {
    const found = CASH.exec(phraseAt(tokens, start, 7));
    if (!found || wordAt(tokens, start) === '') continue;
    const { lead = '', way = '', bank = '' } = found.groups!;
    const led = lead.split(' ').length - 1;
    const at = start + led;
    // "paguei o boleto 200" is what was paid, "no boleto" is how.
    const slip = /^(boleto|transferencia|ted)$/.test(way);
    const cued = slip ? /(no|via|por|pelo|em|com) $/.test(lead) : led > 0;
    const alone = slip
      ? isAfterValue(tokens, at) && !/^d/.test(wordAt(tokens, at + 1))
      : standsAlone(tokens, at);
    if (way !== 'pix' && !cued && !alone) continue;
    // "no débito do Itaú", "débito automático"
    const more = isBank(bank) || bank === 'automatico';
    const words = more ? found[0].split(' ').length : led + 1;
    consume(tokens, start, words);
    return way === 'pix' ? 'pix' : 'unspecified';
  }
  return null;
}

/** "no cartão", "no crédito", without saying which one. */
function readUnnamedCard(tokens: Token[]) {
  for (const [index, { norm, used }] of tokens.entries()) {
    if (used || (norm !== 'cartao' && norm !== 'credito')) continue;
    const start = leadInStart(tokens, index, wordSet('no na pelo com o'));
    const cued = tokens
      .slice(start, index)
      .some((token) => /^(no|na|pelo|com)$/.test(token.norm));
    if (!cued && !standsAlone(tokens, index)) continue;
    const credit = matches(tokens, index + 1, ['de', 'credito']);
    const end = index + (credit ? 3 : 1);
    // "no cartão de ônibus" is what was bought, "no cartão da minha mãe" is
    // asked at the end.
    const next = wordAt(tokens, end);
    const named =
      /^d[aeo]$/.test(next) && /^[a-z]/.test(wordAt(tokens, end + 1));
    if (named || isBank(next)) continue;
    consume(tokens, start, end - start);
    return true;
  }
  return false;
}

/** "no nubak", "cartão nubanck": a registered card with one letter wrong. */
function respellCards(tokens: Token[], cards: Card[]) {
  const names = cards.flatMap(cardWords).filter((word) => word.length > 4);
  const banks = cards.flatMap(cardWords).filter(isBank);
  for (const [index, token] of tokens.entries()) {
    // "c6bank", "itaucard"
    const bank = token.norm.replace(/(bank|card)$/, '');
    if (banks.includes(bank)) token.norm = bank;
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
const BILL = '(faturas?|boletos?|pagamentos?)';
const PAID = /\b(paguei|pagamos|pago|pagar|quitei)\b/;
/** Charged like any purchase: "anuidade do cartão nubank". */
const CARD_FEE = /\b(juros|multa|anuidade|taxa|iof|encargos|seguro)\b/;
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
  const words = tokens.map((_, index) => wordAt(tokens, index)).filter(Boolean);
  const said = words.join(' ');
  if (CARD_FEE.test(said)) return null;
  const isBill = new RegExp(`\\b${BILL}\\b`).test(said);
  const written = tokens.map(({ norm }) => norm).join(' ');
  const isPaid = (name = '') =>
    PAID.test(written.replace(name, '')) || /^conta\b/.test(said);
  /** Nothing else is named: only the bill, its month and its value. */
  const isAlone = (rest: string) =>
    rest
      .split(' ')
      .every(
        (word) =>
          !/^[a-z]/.test(word) ||
          PAID.test(word) ||
          BILL_FILLERS.has(word) ||
          monthNumber(word) > 0 ||
          new RegExp(`^${BILL}$`).test(word),
      );

  let found = false;
  for (const card of cards) {
    const full = cardWords(card);
    const names = [full.join(' '), full.join(''), ...full.filter(isBank)]
      .map((name) => name.replace(/[^\w ]/g, '\\$&'))
      .join('|');
    const at = new RegExp(`(^| )(${names})(?= |$)`).exec(said);
    if (!at) continue;
    found = true;
    // "fatura nubank da minha mãe", but not "boleto da escola no nubank"
    const near = new RegExp(
      `\\b${BILL}( ([\\d.,]+|r\\$|reais|d[aeo]|o|banco|cartao|credito))* (${names})( |$)`,
    );
    const cued = /\b(no|na|pelo|com|via)( \S+)?$/.test(said.slice(0, at.index));
    const ofCard = new RegExp(`\\b${BILL} (d[oe] )?cartao\\b`);
    if (near.test(said) || (!cued && ofCard.test(said))) return 'known';
    const settled = isBill || (!cued && isPaid(at[2]));
    if (settled && isAlone(said.replace(at[0], ''))) return 'known';
  }
  const unnamed = !found && words.includes('cartao') && cards.length > 0;
  return unnamed && (isBill || isPaid()) && isAlone(said) ? 'unnamed' : null;
}

// ------------------------------------------------------------------- name

const LEADING_CONNECTORS = wordSet(
  'de do da dos das no na nos nas em com pra para pro pros por pelo pela o a os as ao aos um uma e',
);
/** Not "pro": it ends names such as "iPhone 15 Pro". */
const TRAILING_CONNECTORS = wordSet(
  'de do da dos das no na nos nas em com pra para por pelo pela e que',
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
  if (words.length > 1 && SPENT.has(words[0]!.norm)) {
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
      usable.length === 0
        ? 'Você ainda não tem cartão no Perfil'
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
function thisMonthIn(text: string) {
  const [, before = '', found] =
    /(\S*)\s((?:n[oa]|n?es[st][ea]) (?:m[eê]s|semana))(?=\s|$)(?! (?:que|passad|anterior|seguinte|d[eo]))/iu.exec(
      text,
    ) ?? [];
  const starts = /^(come[cç]|inici|primeir|parcela|1[aª])/i.test(before);
  return found && !starts ? found : null;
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
  // "camisa inter 199,90" may be the team, "seguro porto seguro 250" the brand.
  const thing =
    cardMatch &&
    !cardMatch.cued &&
    kind === 'expense' &&
    isPartOfThing(tokens, cardMatch);
  const cash = readCashPayment(tokens);
  if (thing && !cash) {
    refuse('payment', `Se foi no cartão, escreva "no ${cardMatch!.card.name}"`);
  }
  if (cash === 'pix' && cardMatch?.credit) {
    refuse('payment', 'Escreva só "no pix" ou só o cartão');
  }
  const unnamedCard =
    !cash && !bill && !saved && readUnnamedCard(tokens) && !cardMatch;

  expandThousands(tokens);
  // Last, over what is left: "12x no nubank de 100" is "12x de 100".
  // The "+" stays: "100 + 50" are two amounts.
  const unread = () => tokens.filter(({ used, raw }) => !used || raw === '+');
  const parts = readInstallments(unread(), {
    split: direction.split === 'parcel',
    monthly: repeat.frequency === 'mensal',
    monthlyAt: repeat.at,
    settled: tokens.some(({ norm }) => SETTLED.test(norm)),
    thisMonth: thisMonthIn(text),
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
      refuse('date', `${NOT_IN_FUTURE}. Se repete, escreva "todo mês"`);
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
    const start = resolveStart(written, frequency, now, {
      upcoming: Boolean(upcoming),
      bought: installments != null && kind === 'expense',
    });
    date = start.startsAt;
    dayOfMonth = start.dayOfMonth;
    if (start.issue === ALREADY_STARTED && installments) {
      refuse('date', `${start.issue}. Lance só as parcelas que faltam`);
    } else if (start.issue) refuse('date', start.issue);
    else if (kind === 'income' && direction.ahead && !written) {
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
  if (bill === 'unnamed') refuse('payment', 'Escreva o nome do cartão');
  if (issues.length === 0 && !bill && date) {
    issues.push(
      ...readDoubts({
        tokens,
        cents: amount.cents!,
        installments,
        repeats: frequency !== 'unica',
        income: kind === 'income',
        saved,
        told: direction.told,
        when: written,
        past: date < today,
        skipped: dateNotice != null,
        cardWords: cards
          .map(cardWords)
          .flatMap((words) =>
            words.length === 1 ? words : words.filter(isBank),
          ),
      }),
    );
  }
  // The full form opens blank where there is a doubt, and asks which card.
  const asked = new Set(issues.map(({ field }) => field));
  if (asked.has('payment')) payment.payment = 'card';
  const notices = [salaryNotice(kind, name, context.incomes), dateNotice];

  return {
    kind,
    name,
    amountCents: asked.has('amount') ? null : amount.cents,
    frequency,
    date: asked.has('date') ? null : date,
    dayOfMonth: asked.has('date') ? null : dayOfMonth,
    installments,
    endsOn: asked.has('date') ? null : endsOn,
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
