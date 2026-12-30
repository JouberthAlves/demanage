import { MONTH_LABELS } from '@/data/labels';
import {
  addDays,
  addMonths,
  currentMonthKey,
  type DayKey,
  daysInMonth,
  formatDayKey,
  formatMonthKey,
  parseDayKey,
  parseMonthKey,
  todayKey,
} from '@/lib/dates';
import {
  consume,
  countOf,
  leadInStart,
  matches,
  phraseAt,
  type Token,
  wordAt,
  wordSet,
} from '@/lib/quick-entry-tokens';
import { buildScheduleStartsAt } from '@/lib/schedule';
import type { ExpenseFrequency } from '@/types/finance';

const WEEKDAY =
  /^(domingo|segunda|terca|quarta|quinta|sexta|sabado)s?(-feiras?)?$/;
const WEEKDAY_NAMES = [
  'domingo',
  'segunda',
  'terca',
  'quarta',
  'quinta',
  'sexta',
  'sabado',
];

const FREQUENCY_PHRASES: Array<[string, ExpenseFrequency]> = [
  ['toda semana', 'semanal'],
  ['todas as semanas', 'semanal'],
  ['cada semana', 'semanal'],
  ['por semana', 'semanal'],
  ['semanal', 'semanal'],
  ['semanalmente', 'semanal'],
  ['todo mes', 'mensal'],
  ['todos os meses', 'mensal'],
  ['cada mes', 'mensal'],
  ['por mes', 'mensal'],
  ['ao mes', 'mensal'],
  ['mensal', 'mensal'],
  ['mensais', 'mensal'],
  ['mensalmente', 'mensal'],
];

const ASK_FREQUENCY = 'Só dá para repetir toda semana ou todo mês';

/** "todo ano", "a cada 15 dias", "quinzenal": the app cannot repeat these. */
const OTHER_FREQUENCIES = [
  /^tod[oa]s?( [oa]s)? (dias?|anos?|quinzenas?|horas?|\d+\S*)( dias?)?\b/,
  /^por (ano|dia|quinzena|hora)\b/,
  /^(quinzenal|quinzenalmente|diariamente|anualmente)\b/,
  /^cada \S+ (dias|semanas|meses|anos)\b/,
  /^de \S+ em \S+ (dias|semanas|meses|anos)\b/,
];

function readOtherFrequency(tokens: Token[]) {
  for (const index of tokens.keys()) {
    if (wordAt(tokens, index) === '') continue;
    const words = phraseAt(tokens, index, 5);
    const found = OTHER_FREQUENCIES.map((pattern) => pattern.exec(words)).find(
      (match) => match != null,
    );
    if (!found) continue;
    const start = leadInStart(tokens, index, wordSet('a de'));
    consume(tokens, start, index - start + found[0].split(' ').length);
    return true;
  }
  return false;
}

export type WrittenFrequency = {
  frequency: ExpenseFrequency;
  /** Position of "por mês" and the like, to tell "100 por mês em 12x". */
  at: number | null;
  issue: string | null;
};

export function readFrequency(tokens: Token[]): WrittenFrequency {
  for (const [phrase, frequency] of FREQUENCY_PHRASES) {
    const words = phrase.split(' ');
    // "50 cada mês que vem" is a date, not a repetition.
    const index = tokens.findIndex(
      (_, i) =>
        matches(tokens, i, words) &&
        !/^(que vem|passado\b)/.test(phraseAt(tokens, i + words.length, 2)),
    );
    if (index < 0) continue;
    const start = leadInStart(tokens, index, wordSet('de a'));
    consume(tokens, start, index - start + words.length);

    // "2x por semana" counts visits, not installments.
    const times = /^(\d{1,3})x$/.exec(wordAt(tokens, start - 1));
    const spoken =
      /^(x|vez|vezes)$/.test(wordAt(tokens, start - 1)) &&
      countOf(wordAt(tokens, start - 2));
    if (words[0] === 'por' && (times || spoken)) {
      const first = times ? start - 1 : start - 2;
      consume(tokens, first, start - first);
      const once = Number(times?.[1] ?? spoken) === 1;
      return { frequency, at: start, issue: once ? null : ASK_FREQUENCY };
    }
    return { frequency, at: start, issue: null };
  }

  // "todo dia 15" and "toda segunda": the day itself is read as a date.
  for (const [index, { norm }] of tokens.entries()) {
    if (!/^tod[oa]s?$/.test(norm)) continue;
    const day = /^[oa]s$/.test(wordAt(tokens, index + 1))
      ? index + 2
      : index + 1;
    const monthly =
      /^dia (\d{1,2}[oº°]?|primeiro)$/.test(phraseAt(tokens, day, 2)) ||
      // The day is asked afterwards: "todo quinto dia útil".
      /^\S+ dia util$/.test(phraseAt(tokens, day, 3)) ||
      /^(fim|final|comeco|inicio) d[eo] mes$/.test(phraseAt(tokens, day, 3));
    if (!monthly && !WEEKDAY.test(wordAt(tokens, day))) continue;
    consume(tokens, index, day - index);
    return {
      frequency: monthly ? 'mensal' : 'semanal',
      at: null,
      issue: null,
    };
  }
  return {
    frequency: 'unica',
    at: null,
    issue: readOtherFrequency(tokens) ? ASK_FREQUENCY : null,
  };
}

// ------------------------------------------------------------------- date

/** What the words around a date say about it. */
type Lead = {
  /** "que vem", "próximo": after today, even for what repeats. */
  next?: boolean;
  /** "vence", "para": after today when it happens once. */
  due?: boolean;
  /** "a partir de", "começando": something that repeats. */
  starting?: boolean;
  /** "desde": it already started. */
  since?: boolean;
  /** "até": the end, not the date. */
  until?: boolean;
};

export type WrittenDate = Lead &
  (
    | { type: 'day'; day: number; month?: number; year?: number }
    | { type: 'month'; month: number; year?: number }
    | { type: 'weekday'; weekday: number }
    | { type: 'relative'; days: number }
    | { type: 'unclear'; message: string }
  );

/** Full or shortened ("5 de nov"); the first three letters tell them apart. */
const MONTH_NAMES = [
  'janeiro',
  'fevereiro',
  'marco',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

function monthNumber(word: string) {
  return (
    MONTH_NAMES.findIndex(
      (name) => word === name || word === name.slice(0, 3),
    ) + 1
  );
}

const PLAIN_LEAD_INS = wordSet(
  'no na em de do da nesta neste nessa nesse desta deste dessa desse esta este essa esse ultima ultimo dia venceu vencia',
);
const NEXT_LEAD_INS = wordSet('proximo proxima');
const DUE_WORDS = wordSet('vence vencer vencendo vencimento');
const DUE_LEAD_INS = wordSet('para pra pro');
const START_LEAD_INS = wordSet(
  'comecando comeca comecar comecou iniciando inicia inicio',
);
const RELATIVE_DAYS = new Map([
  ['amanha', 1],
  ['hoje', 0],
  ['hj', 0],
  ['agora', 0],
  ['ontem', -1],
  ['anteontem', -2],
]);
/** "segunda via", "quinta parcela", "Quinta da Boa Vista": not a weekday. */
const AFTER_ORDINAL = wordSet('via parcela mao vez temporada etapa fase');

/** Words before a date, and what they add to it. */
function leadBefore(tokens: Token[], index: number): Lead & { start: number } {
  const lead: Lead & { start: number } = { start: index };
  for (;;) {
    const word = wordAt(tokens, lead.start - 1);
    if (word === 'partir' && wordAt(tokens, lead.start - 2) === 'a') {
      lead.starting = true;
      lead.start -= 2;
      continue;
    }
    if (NEXT_LEAD_INS.has(word)) lead.next = true;
    else if (DUE_WORDS.has(word) || DUE_LEAD_INS.has(word)) lead.due = true;
    else if (START_LEAD_INS.has(word)) lead.starting = true;
    else if (word === 'desde') lead.since = true;
    else if (word === 'ate') lead.until = true;
    else if (!PLAIN_LEAD_INS.has(word)) return lead;
    lead.start -= 1;
  }
}

/** Marks a date with the words around it as understood. */
function consumeDate(tokens: Token[], index: number, count: number): Lead {
  const { start, ...lead } = leadBefore(tokens, index);
  let end = index + count;
  if (matches(tokens, end, ['que', 'vem'])) {
    lead.next = true;
    end += 2;
  }
  consume(tokens, start, end - start);
  return lead;
}

function shiftMonth(today: DayKey, delta: number) {
  return parseMonthKey(addMonths(today.slice(0, 7), delta))!;
}

/** "mês que vem", "próximo mês", "mês passado", "este mês" as an offset. */
function monthOffsetAt(tokens: Token[], index: number) {
  const three = phraseAt(tokens, index, 3);
  if (three === 'mes que vem') return { delta: 1, count: 3 };
  const two = phraseAt(tokens, index, 2);
  if (two === 'proximo mes') return { delta: 1, count: 2 };
  if (/^mes (passado|anterior)$/.test(two)) return { delta: -1, count: 2 };
  if (two === 'mes retrasado') return { delta: -2, count: 2 };
  return null;
}

/** "de 2027", "2027", "do ano que vem" after a month. */
function yearAt(tokens: Token[], index: number, today: DayKey) {
  const at = /^d[eo]$/.test(wordAt(tokens, index)) ? index + 1 : index;
  if (/^20[23]\d$/.test(wordAt(tokens, at))) {
    return { year: Number(wordAt(tokens, at)), end: at + 1 };
  }
  const thisYear = Number(today.slice(0, 4));
  if (phraseAt(tokens, at, 3) === 'ano que vem') {
    return { year: thisYear + 1, end: at + 3 };
  }
  if (phraseAt(tokens, at, 2) === 'proximo ano') {
    return { year: thisYear + 1, end: at + 2 };
  }
  if (phraseAt(tokens, at, 2) === 'ano passado') {
    return { year: thisYear - 1, end: at + 2 };
  }
  return null;
}

/** 2026-12-07, in the same order as the others: day, month, year. */
function isoDate(word: string) {
  const match = /^(20\d{2})-(\d{2})-(\d{2})$/.exec(word);
  return match && [match[0], match[3], match[2], match[1]];
}

/** 7/12, 7/12/26, 7/12/2026, dia 7/12, 7/dez, 07-12, 7.12.2026 */
function readSlashDate(tokens: Token[]): WrittenDate | null {
  for (const [index, token] of tokens.entries()) {
    const match =
      /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?$/.exec(token.norm) ??
      /^(\d{1,2})\/([a-z]{3,9})(?:\/(\d{4}|\d{2}))?$/.exec(token.norm) ??
      /^(\d{2})-(\d{2})(?:-(\d{4}|\d{2}))?$/.exec(token.norm) ??
      /^(\d)-(0[1-9]|1[0-2])$/.exec(token.norm) ??
      isoDate(token.norm) ??
      /^(\d{1,2})[.-](\d{1,2})[.-](20\d{2})$/.exec(token.norm);
    if (token.used || !match) continue;
    // "brinquedo 10-12 anos"
    const next = wordAt(tokens, index + 1);
    if (token.norm.includes('-') && /^(anos|meses|pessoas)$/.test(next)) {
      continue;
    }
    // "parcela 3/12" counts installments.
    if (/^parcelas?$/.test(wordAt(tokens, index - 1))) continue;
    const month = /^\d/.test(match[2]!)
      ? Number(match[2])
      : monthNumber(match[2]!);
    if (!/^\d/.test(match[2]!) && !month) continue;
    if (/^[13]\/[24]$/.test(token.norm)) {
      // "1/2 kg de carne" is a half; "1/2 pizza" could be February 1st.
      if (/^(kg|g|quilos?|kilos?|litros?|l|duzia)$/.test(next)) continue;
      const alone = next === '' || /^(r\$)?\d/.test(next);
      if (!alone && wordAt(tokens, index - 1) !== 'dia') {
        consumeDate(tokens, index, 1);
        return {
          type: 'unclear',
          message: `Se for data, escreva 0${match[1]}/0${match[2]}`,
        };
      }
    }
    const year = match[3];
    return {
      ...consumeDate(tokens, index, 1),
      type: 'day',
      day: Number(match[1]),
      month,
      year: year ? Number(year.padStart(4, '20')) : undefined,
    };
  }
  return null;
}

/** dia 7, 7 de dezembro, dia 7 de dezembro de 2026, dia 7 do mês que vem */
function readWordedDate(tokens: Token[], today: DayKey): WrittenDate | null {
  for (const [index, token] of tokens.entries()) {
    const hasDia = wordAt(tokens, index - 1) === 'dia';
    const day =
      hasDia && token.norm === 'primeiro'
        ? 1
        : Number(/^(\d{1,2})[oº°]?$/.exec(token.norm)?.[1] ?? Number.NaN);
    if (hasDia && !token.used && /^[a-z]/.test(token.norm) && !day) {
      if (countOf(token.norm) == null) continue;
      const count = wordAt(tokens, index + 1) === 'e' ? 3 : 1;
      const lead = consumeDate(tokens, index, count);
      const message = 'Escreva o dia em números, como "dia 5"';
      return { ...lead, type: 'unclear', message };
    }
    if (token.used || Number.isNaN(day)) continue;
    const linked = /^d[eo]$/.test(wordAt(tokens, index + 1));
    // "10 do 12"
    const spoken = Number(
      wordAt(tokens, index + 1) === 'do' &&
        /^(0?[1-9]|1[0-2])$/.exec(wordAt(tokens, index + 2))?.[0],
    );
    if (spoken) {
      const lead = consumeDate(tokens, index, 3);
      return { ...lead, type: 'day', day, month: spoken };
    }
    const named = linked ? index + 2 : hasDia ? index + 1 : -1;

    const offset = hasDia && linked ? monthOffsetAt(tokens, index + 2) : null;
    if (offset) {
      const { year, month } = shiftMonth(today, offset.delta);
      const lead = consumeDate(tokens, index, 2 + offset.count);
      return { ...lead, type: 'day', day, month, year };
    }

    const month = named < 0 ? 0 : monthNumber(wordAt(tokens, named));
    if (!hasDia && (!month || day > 31)) continue;
    let end = month ? named + 1 : index + 1;
    const written = month ? yearAt(tokens, end, today) : null;
    if (written) end = written.end;
    // "dia 5 do mês"
    if (!month && phraseAt(tokens, end, 2) === 'do mes') end += 2;
    else if (wordAt(tokens, end) === 'passado') end += 1;
    return {
      ...consumeDate(tokens, index, end - index),
      type: 'day',
      day,
      month: month || undefined,
      year: written?.year,
    };
  }
  return null;
}

/**
 * "a partir de janeiro", "em janeiro", "mês que vem", "01/2027". A month on
 * its own stays in the name: "aluguel de janeiro".
 */
function readMonth(tokens: Token[], today: DayKey): WrittenDate | null {
  for (const [index, { norm, used }] of tokens.entries()) {
    if (used) continue;
    const offset = monthOffsetAt(tokens, index);
    if (offset) {
      const { year, month } = shiftMonth(today, offset.delta);
      const lead = consumeDate(tokens, index, offset.count);
      return { ...lead, type: 'month', month, year };
    }

    const digits = /^(0?[1-9]|1[0-2])\/(20\d{2})$/.exec(norm);
    if (digits) {
      const lead = consumeDate(tokens, index, 1);
      return {
        ...lead,
        type: 'month',
        month: Number(digits[1]),
        year: Number(digits[2]),
      };
    }

    const month = monthNumber(norm);
    if (!month) continue;
    // "a partir do mês de janeiro"
    const named = matches(tokens, index - 2, ['mes', 'de']) ? index - 2 : index;
    const { start, ...lead } = leadBefore(tokens, named);
    const written = yearAt(tokens, index + 1, today);
    const end = written?.end ?? index + 1;
    const marked = Object.keys(lead).length > 0;
    // "mar", "set" and "mai" are too short to trust after a loose "em".
    const loose =
      norm.length > 3 &&
      (/^(em|no)$/.test(wordAt(tokens, named - 1)) ||
        matches(tokens, end, ['que', 'vem']));
    if (!marked && !loose) continue;
    consume(tokens, named, index - named);
    consume(tokens, start, named - start);
    const after = consumeDate(tokens, index, end - index);
    return {
      ...lead,
      ...after,
      type: 'month',
      month,
      year: written?.year,
    };
  }
  return null;
}

/**
 * "tv 12x de 100 janeiro": the month left at the end may be the first one.
 * "parcela de janeiro" is a name.
 */
export function looseMonthAtEnd(tokens: Token[]) {
  const left = tokens.filter(({ used }) => !used);
  const last = left[left.length - 1];
  if (left.length < 2 || !last || last.norm.length < 4) return null;
  if (!monthNumber(last.norm) || wordAt(tokens, last.at - 1) === 'de') {
    return null;
  }
  return last.raw;
}

/** "à noite", "cedo" right after the day. */
function dayPartLength(tokens: Token[], index: number) {
  if (/^(cedo)$/.test(wordAt(tokens, index))) return 1;
  return /^(a|de|pela) (manha|tarde|noite)$/.test(phraseAt(tokens, index, 2))
    ? 2
    : 0;
}

function readWeekday(tokens: Token[]): WrittenDate | null {
  for (const [index, token] of tokens.entries()) {
    const match = WEEKDAY.exec(token.norm);
    if (token.used || !match) continue;
    let end = index + 1;
    if (/^feiras?$/.test(wordAt(tokens, end))) end += 1;
    const plain = !match[2] && end === index + 1;
    // "sexta da Ana" is a Friday, unlike a name: "Quinta da Boa Vista".
    const place =
      /^d[aeo]$/.test(wordAt(tokens, end)) &&
      wordAt(tokens, end + 1) !== 'semana' &&
      (index === 0 || /^\p{Lu}/u.test(token.raw));
    const ordinal = AFTER_ORDINAL.has(wordAt(tokens, end));
    if (plain && (place || ordinal)) continue;
    if (/^passad[oa]$/.test(wordAt(tokens, end))) end += 1;
    let next = false;
    if (/^proxim[oa]$/.test(wordAt(tokens, end))) {
      next = true;
      end += 1;
    }
    end += dayPartLength(tokens, end);
    const lead = consumeDate(tokens, index, end - index);
    return {
      ...lead,
      next: next || lead.next,
      type: 'weekday',
      weekday: WEEKDAY_NAMES.indexOf(match[1]!),
    };
  }
  return null;
}

function readRelativeDay(tokens: Token[]): WrittenDate | null {
  for (const [index, { norm, used }] of tokens.entries()) {
    if (used) continue;
    const found = relativeAt(tokens, index, norm);
    if (!found) continue;
    const { days, start } = found;
    const end = found.end + dayPartLength(tokens, found.end);
    return {
      ...consumeDate(tokens, start, end - start),
      type: 'relative',
      days,
    };
  }
  return null;
}

function relativeAt(tokens: Token[], index: number, norm: string) {
  const days = RELATIVE_DAYS.get(norm);
  if (days !== undefined) {
    const before = phraseAt(tokens, index - 2, 2);
    const apart = before === 'depois de' && days === 1;
    const further = before === 'antes de' && days === -1;
    return {
      days: apart ? 2 : further ? -2 : days,
      start: apart || further ? index - 2 : index,
      end: index + 1,
    };
  }

  // "há 3 dias", "3 dias atrás", "daqui a 10 dias"
  const count = countOf(norm);
  if (count == null || !/^dias?$/.test(wordAt(tokens, index + 1))) return null;
  const ago = /^(ha|faz)$/.test(wordAt(tokens, index - 1));
  const back = wordAt(tokens, index + 2) === 'atras';
  if (ago || back) {
    return {
      days: -count,
      start: ago ? index - 1 : index,
      end: index + (back ? 3 : 2),
    };
  }
  const here = wordAt(tokens, index - 1) === 'a' ? index - 2 : index - 1;
  if (wordAt(tokens, here) !== 'daqui') return null;
  return { days: count, start: here, end: index + 2 };
}

/** "semana passada", "fim do mês", "quinto dia útil": no day to save. */
const VAGUE_DATES: Array<[RegExp, number]> = [
  [/^\S+ (dias uteis|dia util)/, 3],
  [/^(dias uteis|dia util)/, 2],
  [/^(semana|ano) (passad[oa]|retrasad[oa]|anterior)/, 2],
  [/^(semana|ano) que vem/, 3],
  [/^(ultim[oa]|proxim[oa]) (semana|mes|ano)/, 2],
  [/^(fim|final|comeco|inicio|meio|meados) d[eoa] (semana|mes)/, 3],
  [/^(ha|faz) \S+ (semanas?|mes|meses|anos?)/, 3],
  [/^\S+ (semanas?|mes|meses|anos?) atras/, 3],
  [/^(domingo|segunda|terca|quarta|quinta|sexta|sabado) retrasad[oa]/, 2],
];

function readVagueDate(tokens: Token[], today: DayKey): WrittenDate | null {
  for (const index of tokens.keys()) {
    if (wordAt(tokens, index) === '') continue;
    const words = phraseAt(tokens, index, 3);
    const vague = VAGUE_DATES.find(([pattern]) => pattern.test(words));
    if (!vague) continue;
    const lead = consumeDate(tokens, index, vague[1]);
    const ahead = lead.next || /que vem|proxim/.test(words);
    const [, month, day] = addDays(today, ahead ? 7 : -7).split('-');
    return {
      ...lead,
      type: 'unclear',
      message: `Escreva o dia, como ${day}/${month}`,
    };
  }
  return null;
}

/** "às 18h", "12:30" */
function dropClock(tokens: Token[]) {
  for (const index of tokens.keys()) {
    const written = /^\d{1,2}(:\d{2}|h(\d{2})?)$/.exec(wordAt(tokens, index));
    if (!written) continue;
    const at = /^(a|as)$/.test(wordAt(tokens, index - 1));
    // "estacionamento 2h" is how long it took.
    if (at || !/h$/.test(written[0])) {
      consume(tokens, at ? index - 1 : index, at ? 2 : 1);
    }
  }
}

function joinLeads(dates: WrittenDate[]): Lead {
  return {
    next: dates.some(({ next }) => next),
    due: dates.some(({ due }) => due),
    starting: dates.some(({ starting }) => starting),
    since: dates.some(({ since }) => since),
    until: dates.some(({ until }) => until),
  };
}

/** The most precise date written; the vaguer ones only leave the name. */
export function readDate(tokens: Token[], today: DayKey): WrittenDate | null {
  const slash = readSlashDate(tokens);
  const worded = readWordedDate(tokens, today);
  const vague = readVagueDate(tokens, today);
  const month = readMonth(tokens, today);
  const weekday = readWeekday(tokens);
  const relative = readRelativeDay(tokens);
  const again = [readSlashDate, readWordedDate, readWeekday, readRelativeDay]
    .map((read) => read(tokens, today))
    .filter((date) => date != null);
  const found = [
    ...[slash, worded, vague, month, weekday, relative].filter(
      (date) => date != null,
    ),
    ...again,
  ];
  dropClock(tokens);

  // "boleto 200 dia 20, vencimento": wherever it was written.
  let due = false;
  for (const token of tokens) {
    if (token.used || !DUE_WORDS.has(token.norm)) continue;
    token.used = true;
    due = true;
  }
  if (found.length === 0) return null;
  const lead = joinLeads(found);
  lead.due ||= due;

  if (lead.until) {
    return {
      ...lead,
      type: 'unclear',
      message: 'Escreva "12x", ou ajuste o fim no formulário',
    };
  }
  if (again.length > 0) {
    return { ...lead, type: 'unclear', message: 'Escreva uma data só' };
  }
  const day = slash ?? worded;
  if (day?.type === 'day' && day.month == null && month?.type === 'month') {
    // "dia 10 a partir de janeiro"
    return { ...month, ...lead, type: 'day', day: day.day };
  }
  // "sexta da semana passada" can be two Fridays: the vague part wins.
  return { ...(day ?? relative ?? vague ?? month ?? weekday)!, ...lead };
}

function weekdayOf(day: DayKey) {
  return new Date(`${day}T00:00:00Z`).getUTCDay();
}

/** The date when the calendar has it (31/02 does not exist). */
function existingDay(year: number, month: number, day: number): DayKey | null {
  const key = formatDayKey({ year, month, day });
  return parseDayKey(key) ? key : null;
}

const NO_SUCH_DAY = 'Essa data não existe';
const ASK_REPEAT = 'Se repete, escreva "todo mês"';

/** The last and the next "10/11", whichever the person meant. */
function askYear(day: number, month: number, today: DayKey) {
  const [dd, mm] = [day, month].map((part) => String(part).padStart(2, '0'));
  const thisYear = Number(today.slice(0, 4));
  const next = `${mm}-${dd}` < today.slice(5) ? thisYear + 1 : thisYear;
  return `Qual ano? Escreva ${dd}/${mm}/${next - 1} ou ${dd}/${mm}/${next}`;
}

export type ResolvedDate = {
  date: DayKey | null;
  issue: string | null;
  /** Said in the result when the month had to be assumed. */
  notice: string | null;
};

function resolved(date: DayKey | null, notice: string | null = null) {
  return { date, issue: date ? null : NO_SUCH_DAY, notice };
}

function refused(issue: string): ResolvedDate {
  return { date: null, issue, notice: null };
}

/** Days after which "dia 10/11" is as likely to be the one that passed. */
const NEAR_DAYS = 184;

/** The next day that fits, for what is still to happen. */
function resolveAhead(
  { day, month }: { day: number; month?: number },
  today: DayKey,
): ResolvedDate {
  const thisYear = Number(today.slice(0, 4));
  if (month != null) {
    const date =
      [thisYear, thisYear + 1]
        .map((candidate) => existingDay(candidate, month, day))
        .find((key) => key != null && key >= today) ?? null;
    return date && date > addDays(today, NEAR_DAYS)
      ? refused(askYear(day, month, today))
      : resolved(date);
  }
  for (let forward = 0; forward <= 2; forward += 1) {
    const target = shiftMonth(today, forward);
    const key = existingDay(target.year, target.month, day);
    if (key && key >= today) return resolved(key);
  }
  return resolved(null);
}

/**
 * One-offs already happened, so a date without a year is the latest one,
 * unless the sentence speaks of the future.
 */
export function resolveOneOffDate(
  written: WrittenDate | null,
  today: DayKey,
  verbAhead: boolean,
): ResolvedDate {
  if (!written) return resolved(today);
  if (written.type === 'unclear') return refused(written.message);
  if (written.starting || written.since) return refused(ASK_REPEAT);
  if (written.type === 'relative') {
    return resolved(addDays(today, written.days));
  }
  if (written.type === 'month') {
    const month = String(written.month).padStart(2, '0');
    return refused(`Escreva o dia, como 10/${month}`);
  }

  const ahead = verbAhead || written.next || written.due;
  if (written.type === 'weekday') {
    const back = (weekdayOf(today) - written.weekday + 7) % 7;
    return resolved(addDays(today, ahead ? 7 - back : -(back || 7)));
  }

  const { day, month, year } = written;
  if (month != null && year != null) {
    return resolved(existingDay(year, month, day));
  }
  if (ahead) return resolveAhead({ day, month }, today);
  if (month != null) {
    const thisYear = Number(today.slice(0, 4));
    const date =
      [thisYear, thisYear - 1]
        .map((candidate) => existingDay(candidate, month, day))
        .find((key) => key != null && key <= today) ?? null;
    // "15/12" on the 14th: nobody notes down what happened a year ago.
    return date && date < addDays(today, -NEAR_DAYS)
      ? refused(askYear(day, month, today))
      : resolved(date);
  }
  // At most two months in a row lack a day (31, or 30 around February).
  for (let back = 0; back <= 2; back += 1) {
    const target = shiftMonth(today, -back);
    const key = existingDay(target.year, target.month, day);
    if (!key || key > today) continue;
    if (back > 1) {
      // "dia 31" on 14/12 skips November: nobody means October without saying.
      return refused(
        `Qual mês? Escreva a data inteira, como ${key.slice(8)}/${key.slice(5, 7)}`,
      );
    }
    const name = MONTH_LABELS[target.month]?.toLowerCase();
    return resolved(
      key,
      back > 0
        ? `Ficou em ${name}. Se for outro mês, escreva a data inteira.`
        : null,
    );
  }
  return resolved(null);
}

type Start =
  | { dayOfMonth: number; startsAt: DayKey; issue: null }
  | { dayOfMonth: null; startsAt: null; issue: string };

const TOO_FAR = 'Não dá para começar nessa data';
export const ALREADY_STARTED = 'Não dá para começar em mês passado';

/** First occurrence, with the same rule as the day / month of the full form. */
export function resolveStart(
  written: WrittenDate | null,
  frequency: ExpenseFrequency,
  now: Date,
  upcoming: boolean,
): Start {
  const today = todayKey(now);
  const current = currentMonthKey(now);
  const { year, month: currentMonth } = parseMonthKey(current)!;
  const refuse = (issue: string): Start => ({
    dayOfMonth: null,
    startsAt: null,
    issue,
  });
  const startAt = (day: number, month: number): Start => ({
    dayOfMonth: day,
    startsAt: buildScheduleStartsAt(day, month, { now }),
    issue: null,
  });

  if (written?.type === 'unclear') return refuse(written.message);
  if (written?.type === 'day' || written?.type === 'month') {
    const { month } = written;
    const day = written.type === 'day' ? written.day : Number(today.slice(8));
    if (day < 1 || day > 31) return refuse(NO_SUCH_DAY);
    if (month == null) {
      // Weekly items keep the weekday of this date, so it has to be real.
      if (frequency === 'semanal' && day > daysInMonth(year, currentMonth)) {
        return refuse(NO_SUCH_DAY);
      }
      const passed = day < Number(today.slice(8));
      return passed && (upcoming || written.next)
        ? startAt(day, (currentMonth % 12) + 1)
        : startAt(day, currentMonth);
    }
    if (month < 1 || month > 12) return refuse(NO_SUCH_DAY);

    if (written.year != null) {
      const target = formatMonthKey(written.year, month);
      if (target < current) return refuse(ALREADY_STARTED);
    } else {
      const away = (month - currentMonth + 12) % 12;
      if (written.since && away > 0) return refuse(ALREADY_STARTED);
      // "10/11" in December is last month, never eleven months from now.
      const thisYear = month >= currentMonth;
      const clear = thisYear ? away <= 6 || written.starting : away <= 3;
      if (!clear) return refuse(askYear(day, month, today));
    }
    const start = startAt(day, month);
    const saved = start.startsAt!;
    if (written.type === 'day' && Number(saved.slice(8)) !== day) {
      return refuse(NO_SUCH_DAY);
    }
    return written.year != null && Number(saved.slice(0, 4)) !== written.year
      ? refuse(TOO_FAR)
      : start;
  }

  let first = today;
  if (written?.type === 'weekday') {
    const wait = (written.weekday - weekdayOf(today) + 7) % 7;
    first = addDays(today, wait || (written.next ? 7 : 0));
  } else if (written) {
    first = addDays(today, written.days);
  }
  // "ontem" on the 1st: repeat from this month on, never from last month.
  if (first.slice(0, 7) < today.slice(0, 7)) {
    if (frequency === 'mensal') {
      return startAt(Number(first.slice(8)), currentMonth);
    }
    first = addDays(first, 7);
  }
  return startAt(Number(first.slice(8)), Number(first.slice(5, 7)));
}
