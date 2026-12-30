import {
  addDays,
  addMonths,
  currentMonthKey,
  type DayKey,
  daysInMonth,
  formatDayKey,
  parseDayKey,
  parseMonthKey,
  todayKey,
} from '@/lib/dates';
import {
  consume,
  leadInStart,
  matches,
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
  ['por semana', 'semanal'],
  ['semanal', 'semanal'],
  ['semanalmente', 'semanal'],
  ['todo mes', 'mensal'],
  ['todos os meses', 'mensal'],
  ['por mes', 'mensal'],
  ['ao mes', 'mensal'],
  ['mensal', 'mensal'],
  ['mensalmente', 'mensal'],
];

export function readFrequency(tokens: Token[]): ExpenseFrequency {
  for (const [phrase, frequency] of FREQUENCY_PHRASES) {
    const words = phrase.split(' ');
    const index = tokens.findIndex((_, i) => matches(tokens, i, words));
    if (index < 0) continue;
    const start = leadInStart(tokens, index, wordSet('de'));
    consume(tokens, start, index - start + words.length);
    return frequency;
  }

  // "todo dia 15" and "toda segunda": the day itself is read as a date.
  for (const [index, { norm }] of tokens.entries()) {
    if (!/^tod[oa]s?$/.test(norm)) continue;
    const day = /^[oa]s$/.test(wordAt(tokens, index + 1))
      ? index + 2
      : index + 1;
    const monthly =
      wordAt(tokens, day) === 'dia' &&
      /^\d{1,2}$/.test(wordAt(tokens, day + 1));
    if (!monthly && !WEEKDAY.test(wordAt(tokens, day))) continue;
    consume(tokens, index, day - index);
    return monthly ? 'mensal' : 'semanal';
  }
  return 'unica';
}

// ------------------------------------------------------------------- date

export type WrittenDate =
  | { type: 'day'; day: number; month?: number; year?: number }
  | { type: 'weekday'; weekday: number }
  | { type: 'relative'; days: number };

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

const DATE_LEAD_INS = wordSet(
  'no na em de do da desde nesta neste ultima ultimo',
);
const RELATIVE_DAYS: Record<string, number> = {
  amanha: 1,
  hoje: 0,
  hj: 0,
  ontem: -1,
  anteontem: -2,
};
/** "segunda via", "quinta parcela", "Quinta da Boa Vista": not a weekday. */
const AFTER_ORDINAL = wordSet(
  'via parcela mao vez temporada etapa fase da do de',
);

function consumeDate(tokens: Token[], index: number, count: number) {
  const start = leadInStart(tokens, index, DATE_LEAD_INS);
  consume(tokens, start, index - start + count);
}

/** 7/12, 7/12/26, 7/12/2026, dia 7/12 */
function readSlashDate(tokens: Token[]): WrittenDate | null {
  for (const [index, token] of tokens.entries()) {
    const match = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?$/.exec(token.norm);
    if (token.used || !match) continue;
    // "parcela 3/12" counts installments.
    if (/^parcelas?$/.test(wordAt(tokens, index - 1))) continue;
    const hasDia = wordAt(tokens, index - 1) === 'dia';
    consumeDate(tokens, hasDia ? index - 1 : index, hasDia ? 2 : 1);
    const year = match[3];
    return {
      type: 'day',
      day: Number(match[1]),
      month: Number(match[2]),
      year: year ? Number(year.padStart(4, '20')) : undefined,
    };
  }
  return null;
}

/** dia 7, 7 de dezembro, dia 7 de dezembro de 2026 */
function readWordedDate(tokens: Token[]): WrittenDate | null {
  for (const [index, token] of tokens.entries()) {
    const day = Number(/^(\d{1,2})[º°]?$/.exec(token.norm)?.[1] ?? Number.NaN);
    if (token.used || Number.isNaN(day)) continue;
    const hasDia = wordAt(tokens, index - 1) === 'dia';
    const month =
      wordAt(tokens, index + 1) === 'de'
        ? monthNumber(wordAt(tokens, index + 2))
        : 0;
    if (!hasDia && !month) continue;

    let end = index + (month ? 3 : 1);
    let year: number | undefined;
    if (month) {
      const yearAt = wordAt(tokens, end) === 'de' ? end + 1 : end;
      if (/^20\d{2}$/.test(wordAt(tokens, yearAt)) && yearAt > end) {
        year = Number(wordAt(tokens, yearAt));
        end = yearAt + 1;
      }
    }
    const start = hasDia ? index - 1 : index;
    consumeDate(tokens, start, end - start);
    return { type: 'day', day, month: month || undefined, year };
  }
  return null;
}

function readWeekday(tokens: Token[]): WrittenDate | null {
  for (const [index, token] of tokens.entries()) {
    const match = WEEKDAY.exec(token.norm);
    if (token.used || !match) continue;
    let end = index + 1;
    if (/^feiras?$/.test(wordAt(tokens, end))) end += 1;
    const plain = !match[2] && end === index + 1;
    if (plain && AFTER_ORDINAL.has(wordAt(tokens, end))) continue;
    if (/^passad[oa]$/.test(wordAt(tokens, end))) end += 1;
    consumeDate(tokens, index, end - index);
    return { type: 'weekday', weekday: WEEKDAY_NAMES.indexOf(match[1]!) };
  }
  return null;
}

function readRelativeDay(tokens: Token[]): WrittenDate | null {
  for (const [index, token] of tokens.entries()) {
    const days = RELATIVE_DAYS[token.norm];
    if (token.used || days === undefined) continue;
    consumeDate(tokens, index, 1);
    return { type: 'relative', days };
  }
  return null;
}

/** The most precise date written; the vaguer ones only leave the name. */
export function readDate(tokens: Token[]): WrittenDate | null {
  const found = [
    readSlashDate(tokens),
    readWordedDate(tokens),
    readWeekday(tokens),
    readRelativeDay(tokens),
  ];
  return found.find((date) => date != null) ?? null;
}

function weekdayOf(day: DayKey) {
  return new Date(`${day}T00:00:00Z`).getUTCDay();
}

/** The date when the calendar has it (31/02 does not exist). */
function existingDay(year: number, month: number, day: number): DayKey | null {
  const key = formatDayKey({ year, month, day });
  return parseDayKey(key) ? key : null;
}

/** One-offs already happened: a date without a year is the latest one. */
export function resolveOneOffDate(
  written: WrittenDate | null,
  today: DayKey,
): DayKey | null {
  if (!written) return today;
  if (written.type === 'relative') return addDays(today, written.days);
  if (written.type === 'weekday') {
    const back = (weekdayOf(today) - written.weekday + 7) % 7 || 7;
    return addDays(today, -back);
  }

  const { day, month, year } = written;
  if (month != null) {
    if (year != null) return existingDay(year, month, day);
    const thisYear = Number(today.slice(0, 4));
    return (
      [thisYear, thisYear - 1]
        .map((candidate) => existingDay(candidate, month, day))
        .find((key) => key != null && key <= today) ?? null
    );
  }
  // At most two months in a row lack a day (31, or 30 around February).
  for (let back = 0; back <= 2; back += 1) {
    const monthKey = parseMonthKey(addMonths(today.slice(0, 7), -back))!;
    const key = existingDay(monthKey.year, monthKey.month, day);
    if (key && key <= today) return key;
  }
  return null;
}

type Start = { dayOfMonth: number; startsAt: DayKey };

/** First occurrence, with the same rule as the day / month of the full form. */
export function resolveStart(
  written: WrittenDate | null,
  frequency: ExpenseFrequency,
  now: Date,
): Start | null {
  const today = todayKey(now);
  const { year, month: currentMonth } = parseMonthKey(currentMonthKey(now))!;
  const startAt = (day: number, month: number): Start => ({
    dayOfMonth: day,
    startsAt: buildScheduleStartsAt(day, month, { now }),
  });

  if (written?.type === 'day') {
    const { day, month } = written;
    if (day < 1 || day > 31) return null;
    if (month == null) {
      // Weekly items keep the weekday of this date, so it has to be real.
      if (frequency === 'semanal' && day > daysInMonth(year, currentMonth)) {
        return null;
      }
      return startAt(day, currentMonth);
    }
    if (month < 1 || month > 12) return null;
    const start = startAt(day, month);
    const asWritten =
      Number(start.startsAt.slice(8)) === day &&
      (written.year == null ||
        Number(start.startsAt.slice(0, 4)) === written.year);
    return asWritten ? start : null;
  }

  let first = today;
  if (written?.type === 'weekday') {
    first = addDays(today, (written.weekday - weekdayOf(today) + 7) % 7);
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
