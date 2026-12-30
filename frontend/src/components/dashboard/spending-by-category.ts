import {
  EXPENSE_CATEGORY_COLORS,
  EXPENSE_CATEGORY_LABELS,
  expenseTypeLabel,
  TAG_COLOR_OPTIONS,
} from '@/data/labels';
import { currentMonthKey, type DayKey, dayKeyOf } from '@/lib/dates';
import { fromCents, toCents } from '@/lib/money';
import {
  assetCashContribution,
  financialExpenseThisMonth,
  piggyCashContribution,
} from '@/lib/monthly-history';
import type { PiggyCashMovement } from '@/lib/piggy-api';
import type { ExpenseCategory, RecurringExpense } from '@/types/finance';
import type { AssetTransaction } from '@/types/patrimony';

export type SpendingItem = { id: string; name: string; value: number };

export type SpendingCategory = {
  key: string;
  name: string;
  color: string;
  value: number;
  /** Biggest first. */
  items: SpendingItem[];
};

const ASSET_NAMES = { BTC: 'Bitcoin', USD: 'dólar' } as const;

function shortDay(value: string) {
  const day: DayKey | null = value.length === 10 ? value : dayKeyOf(value);
  return day ? day.slice(5).split('-').reverse().join('/') : '';
}

/**
 * The bar is tied to the list by color alone, so a color belongs to one
 * category: the biggest keeps it and the next one takes a free color.
 */
function separateColors(categories: SpendingCategory[]) {
  const used = new Set<string>();
  const taken = new Set(categories.map((item) => item.color.toUpperCase()));
  for (const category of categories) {
    if (used.has(category.color.toUpperCase())) {
      category.color =
        TAG_COLOR_OPTIONS.find((color) => !taken.has(color)) ?? category.color;
      taken.add(category.color);
    }
    used.add(category.color.toUpperCase());
  }
}

/**
 * What already left the balance this month, by category, biggest first. It
 * uses the same rules as "Saídas deste mês", so both totals always agree:
 * piggy bank deposits and currency purchases come from their own ledgers.
 */
export function spendingByCategory({
  expenses,
  piggyMovements,
  assetTransactions,
  now,
}: {
  expenses: RecurringExpense[];
  piggyMovements: PiggyCashMovement[];
  assetTransactions: AssetTransaction[];
  now: Date;
}): { categories: SpendingCategory[]; total: number } {
  const month = currentMonthKey(now);
  const groups = new Map<string, SpendingCategory>();
  let total = 0;

  function add(
    group: Pick<SpendingCategory, 'key' | 'name' | 'color'>,
    item: SpendingItem,
  ) {
    const cents = toCents(item.value);
    if (cents <= 0) return;
    const current = groups.get(group.key) ?? { ...group, value: 0, items: [] };
    current.value = fromCents(toCents(current.value) + cents);
    current.items.push(item);
    groups.set(group.key, current);
    total += cents;
  }

  function builtIn(category: ExpenseCategory) {
    return {
      key: category,
      name: EXPENSE_CATEGORY_LABELS[category],
      color: EXPENSE_CATEGORY_COLORS[category],
    };
  }

  for (const expense of expenses) {
    add(
      expense.customTag
        ? {
            key: `tag:${expense.customTag.id}`,
            name: expenseTypeLabel(expense),
            color: expense.customTag.color,
          }
        : builtIn(expense.category),
      {
        id: expense.id,
        name: expense.name,
        value: financialExpenseThisMonth([expense], now),
      },
    );
  }
  piggyMovements.forEach((movement, index) => {
    add(builtIn('cofrinho'), {
      id: `piggy:${index}`,
      name: `Depósito em ${shortDay(movement.date)}`,
      value: piggyCashContribution([movement], month, 'deposit', now),
    });
  });
  for (const transaction of assetTransactions) {
    add(builtIn('investimento'), {
      id: `asset:${transaction.id}`,
      name: `Compra de ${ASSET_NAMES[transaction.asset]} em ${shortDay(transaction.date)}`,
      value: assetCashContribution([transaction], month, 'BUY', now),
    });
  }

  const categories = [...groups.values()].sort((a, b) => b.value - a.value);
  for (const category of categories) {
    category.items.sort((a, b) => b.value - a.value);
  }
  separateColors(categories);
  return { categories, total: fromCents(total) };
}
