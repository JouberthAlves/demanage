import { useMemo } from 'react';

import { EXPENSE_CATEGORY_LABELS } from '@/data/labels';
import { useCardList } from '@/hooks/use-cards';
import { useCustomTags } from '@/hooks/use-custom-tags';
import { useExpenses } from '@/hooks/use-expenses';
import { useUrlFilters } from '@/hooks/use-url-filters';
import type { DayKey } from '@/lib/dates';
import {
  ALL_MONTHS,
  expenseCashInMonth,
  expenseMonthOptions,
  expenseMonthRows,
} from '@/lib/expense-month';
import { matchesListFilter, resolveFilterValue } from '@/lib/list-filter';
import { fromCents, toCents } from '@/lib/money';
import type { CustomTag, RecurringExpense } from '@/types/finance';

const NO_EXPENSES: RecurringExpense[] = [];
const NO_TAGS: CustomTag[] = [];
const FILTER_KEYS = ['mes', 'busca', 'categoria'] as const;

/** Expenses of the month, search and category kept in the address. */
export function useExpenseMonth(today: DayKey) {
  const query = useExpenses();
  const expenses = query.data ?? NO_EXPENSES;
  // An empty list means nothing before the first answer.
  const loaded = query.data !== undefined;
  const cards = useCardList();
  const tagsQuery = useCustomTags('expense');
  const customTags = tagsQuery.data ?? NO_TAGS;
  const [filters, setFilters] = useUrlFilters(FILTER_KEYS);
  const currentMonth = today.slice(0, 7);

  const months = useMemo(
    () => expenseMonthOptions(expenses, today),
    [expenses, today],
  );
  // The older months are only known after the expenses arrive.
  const plausibleMonth =
    /^\d{4}-(0[1-9]|1[0-2])$/.test(filters.mes) && filters.mes < currentMonth;
  const month = resolveFilterValue(
    filters.mes,
    [ALL_MONTHS, ...months],
    currentMonth,
    loaded || !plausibleMonth,
  );
  const category = resolveFilterValue(
    filters.categoria,
    [
      ...Object.keys(EXPENSE_CATEGORY_LABELS),
      ...customTags.map((tag) => `tag:${tag.id}`),
    ],
    'all',
    tagsQuery.isSuccess || !filters.categoria.startsWith('tag:'),
  );
  const search = filters.busca;
  const filtering = search.trim() !== '' || category !== 'all';

  const rows = useMemo(
    () => expenseMonthRows(expenses, month, today, cards),
    [expenses, month, today, cards],
  );
  const filtered = useMemo(
    () =>
      rows.filter(({ expense }) =>
        matchesListFilter(expense, expense.category, search, category),
      ),
    [rows, search, category],
  );
  const filteredTotal = useMemo(() => {
    if (!filtering || !loaded) return null;
    const cents = filtered.reduce(
      (sum, row) =>
        sum + toCents(expenseCashInMonth(row.expense, month, today, cards)),
      0,
    );
    return fromCents(cents);
  }, [filtering, loaded, filtered, month, today, cards]);

  return {
    loaded,
    isError: query.isError,
    isFetching: query.isFetching,
    refetch: query.refetch,
    hasExpenses: expenses.length > 0,
    cards,
    customTags,
    months,
    month,
    search,
    category,
    filtering,
    rows,
    filtered,
    /** null when no search or category is active. */
    filteredTotal,
    setMonth: (value: string) =>
      setFilters({ mes: value === currentMonth ? '' : value }),
    setSearch: (busca: string) => setFilters({ busca }),
    setCategory: (value: string) =>
      setFilters({ categoria: value === 'all' ? '' : value }),
    clearFilters: () => setFilters({ busca: '', categoria: '' }),
  };
}
