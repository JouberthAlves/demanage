import { EXPENSE_CATEGORY_LABELS, INCOME_TYPE_LABELS } from '@/data/labels';
import { type DayKey, localDateFromDayKey, todayKey } from '@/lib/dates';
import { formatCurrency } from '@/lib/format';
import { fromCents } from '@/lib/money';
import type { QuickEntry, QuickEntryIssue } from '@/lib/quick-entry';
import type { ExpenseCategory, IncomeType } from '@/types/finance';

/** "terça-feira, 29 de dezembro", with the year only when it is another one. */
function formatWhen(day: DayKey, now: Date) {
  const date = localDateFromDayKey(day);
  if (!date) return day;
  const sameYear = day.slice(0, 4) === todayKey(now).slice(0, 4);
  return date.toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: sameYear ? undefined : 'numeric',
  });
}

function formatFrequency({ frequency, dayOfMonth }: QuickEntry) {
  if (frequency === 'unica') return 'Uma vez';
  if (frequency === 'semanal') return 'Toda semana';
  return dayOfMonth ? `Todo mês, dia ${dayOfMonth}` : 'Todo mês';
}

function formatPayment({ card, payment }: QuickEntry) {
  if (card) {
    return /^cart[aã]o\b/i.test(card.name) ? card.name : `Cartão ${card.name}`;
  }
  if (payment === 'card') return 'Cartão';
  return payment === 'pix' ? 'PIX' : 'PIX ou débito';
}

function formatType({ kind, tagName, typeKey }: QuickEntry) {
  if (typeKey.startsWith('tag:')) return tagName ?? 'Personalizado';
  return kind === 'income'
    ? INCOME_TYPE_LABELS[typeKey as IncomeType]
    : EXPENSE_CATEGORY_LABELS[typeKey as ExpenseCategory];
}

export type QuickEntryRow = {
  label: string;
  value: string | null;
  issue?: QuickEntryIssue;
};

/** Everything the result shows below the amount and the name. */
export function quickEntryRows(entry: QuickEntry, now: Date): QuickEntryRow[] {
  const issueOf = (field: QuickEntryIssue['field']) =>
    entry.issues.find((issue) => issue.field === field);
  const rows: QuickEntryRow[] = [
    {
      label: 'Quando',
      value: entry.date ? formatWhen(entry.date, now) : null,
      issue: issueOf('date'),
    },
    { label: 'Repete', value: formatFrequency(entry) },
  ];
  if (entry.kind === 'income') {
    return [...rows, { label: 'Tipo', value: formatType(entry) }];
  }
  return [
    ...rows,
    {
      label: 'Pagou com',
      value: formatPayment(entry),
      issue: issueOf('payment'),
    },
    { label: 'Categoria', value: formatType(entry) },
  ];
}

export function quickEntryAmount({ amountCents, kind }: QuickEntry) {
  if (amountCents == null) return null;
  const sign = kind === 'income' ? '+' : '−';
  return `${sign} ${formatCurrency(fromCents(amountCents))}`;
}

/** The whole result as one sentence, for screen readers. */
export function quickEntrySummary(entry: QuickEntry, now: Date) {
  const kind = entry.kind === 'income' ? 'Entrada' : 'Despesa';
  const amount =
    entry.amountCents == null
      ? null
      : formatCurrency(fromCents(entry.amountCents));
  const rows = quickEntryRows(entry, now)
    .filter(({ value }) => value != null)
    .map(({ label, value }) => `${label}: ${value}`);
  const issues = entry.issues.map(({ message }) => message);
  return [kind, amount, entry.name, ...rows, ...issues]
    .filter(Boolean)
    .join('. ');
}
