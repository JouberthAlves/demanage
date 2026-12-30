import { MONTH_LABELS } from '@/data/labels';
import {
  addDays,
  clampedDayKey,
  currentMonthKey,
  type DayKey,
  dayKeyOf,
  daysInMonth,
  type MonthKey,
  parseDayKey,
  parseMonthKey,
  todayKey,
} from '@/lib/dates';

/**
 * Shared rules for recurring items (expenses debited / incomes received on a
 * fixed day of the month, bounded by optional startsAt / endsAt dates).
 */
export type ScheduleWindow = {
  startsAt?: string | null;
  endsAt?: string | null;
};

/** Day this month on which an item scheduled for `dayOfMonth` falls. */
export function scheduledDayThisMonth(
  dayOfMonth: number,
  now: Date = new Date(),
): DayKey {
  const today = parseDayKey(todayKey(now));
  if (!today) return todayKey(now);
  return clampedDayKey(today.year, today.month, dayOfMonth);
}

/** Whether `day` falls inside the item's [startsAt, endsAt] window. */
export function isWithinSchedule(day: DayKey, window: ScheduleWindow) {
  const startsAt = window.startsAt?.slice(0, 10);
  const endsAt = window.endsAt?.slice(0, 10);
  if (startsAt && day < startsAt) return false;
  if (endsAt && day > endsAt) return false;
  return true;
}

const DAY_MS = 86_400_000;

/** Whole days from one calendar day to another (negative when `to` is earlier). */
export function daysBetween(from: DayKey, to: DayKey) {
  return Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS,
  );
}

/** `dayOfMonth` inside `month`, clamped (31 -> 28/29/30). */
export function dayInMonth(month: MonthKey, dayOfMonth: number): DayKey {
  const { year, month: monthNumber } = parseMonthKey(month)!;
  return clampedDayKey(year, monthNumber, dayOfMonth);
}

export function lastDayOfMonth(month: MonthKey): DayKey {
  const { year, month: monthNumber } = parseMonthKey(month)!;
  return `${month}-${daysInMonth(year, monthNumber)}`;
}

export type RecurringSchedule = ScheduleWindow & {
  frequency: 'mensal' | 'semanal' | 'unica';
  dayOfMonth: number | undefined;
  createdAt?: string | null;
};

/**
 * Real calendar days of a recurring item inside `month`. Weekly items repeat
 * on the weekday of their first occurrence (4 or 5 times a month), the same
 * rule card billing and the MCP overview use.
 */
export function occurrencesInMonth(
  schedule: RecurringSchedule,
  month: MonthKey,
): DayKey[] {
  const start =
    schedule.startsAt?.slice(0, 10) ??
    (schedule.createdAt ? dayKeyOf(schedule.createdAt) : null);
  const window = { startsAt: start, endsAt: schedule.endsAt };

  if (schedule.frequency === 'mensal') {
    const day = dayInMonth(month, schedule.dayOfMonth ?? 1);
    return isWithinSchedule(day, window) ? [day] : [];
  }
  if (schedule.frequency !== 'semanal') return [];

  const first = `${month}-01`;
  const last = lastDayOfMonth(month);
  const anchor = start ?? dayInMonth(month, schedule.dayOfMonth ?? 1);
  const offset = ((-daysBetween(anchor, first) % 7) + 7) % 7;
  const days: DayKey[] = [];
  for (let day = addDays(first, offset); day <= last; day = addDays(day, 7)) {
    if (isWithinSchedule(day, window)) days.push(day);
  }
  return days;
}

/** How many occurrences this month has, and how many already arrived. */
export function occurrenceProgress(
  schedule: RecurringSchedule,
  now: Date = new Date(),
) {
  const days = occurrencesInMonth(schedule, currentMonthKey(now));
  const today = todayKey(now);
  return {
    reached: days.filter((day) => day <= today).length,
    total: days.length,
    next: days.find((day) => day > today) ?? null,
  };
}

export function isSameMonth(day: DayKey, now: Date = new Date()) {
  return day.slice(0, 7) === todayKey(now).slice(0, 7);
}

/**
 * First occurrence (YYYY-MM-DD) for a schedule picked as day + month (1-12).
 *
 * New schedules start at the next occurrence of that month. When editing,
 * pass `previousStartsAt`: an unchanged day/month keeps the stored date, and
 * a changed one keeps its year, so saving an old schedule never moves it into
 * the future.
 */
export function buildScheduleStartsAt(
  day: number,
  month: number,
  options: { now?: Date; previousStartsAt?: string | null } = {},
) {
  const previous = parseDayKey(options.previousStartsAt);
  if (previous) {
    if (previous.month === month && previous.day === day) {
      return options.previousStartsAt!.slice(0, 10);
    }
    return clampedDayKey(previous.year, month, day);
  }

  const today = parseDayKey(todayKey(options.now));
  const currentYear = today?.year ?? new Date().getFullYear();
  const currentMonth = today?.month ?? 1;
  const year = month < currentMonth ? currentYear + 1 : currentYear;
  return clampedDayKey(year, month, day);
}

export function formatStartsAtPreview(startsAt: string) {
  const parsed = parseDayKey(startsAt);
  if (!parsed) return '';
  const day = String(parsed.day).padStart(2, '0');
  const month = MONTH_LABELS[parsed.month] ?? '';
  return `${day} de ${month} de ${parsed.year}`;
}
