import { type DayKey, localDateFromDayKey, type MonthKey } from '@/lib/dates';

const longDay = new Intl.DateTimeFormat('pt-BR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

const longMonth = new Intl.DateTimeFormat('pt-BR', {
  month: 'long',
  year: 'numeric',
});

function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "Domingo, 20 de dezembro" */
export function formatLongDay(day: DayKey) {
  const date = localDateFromDayKey(day);
  return date ? capitalize(longDay.format(date)) : day;
}

/** "Dezembro de 2026" */
export function formatLongMonth(month: MonthKey) {
  const date = localDateFromDayKey(`${month}-01`);
  return date ? capitalize(longMonth.format(date)) : month;
}
