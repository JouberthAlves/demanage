import { useState } from 'react';
import { flushSync } from 'react-dom';
import { Search, X } from 'lucide-react';

import { formatLongMonth } from '@/components/calendar/format-day';
import {
  ListSearch,
  ListSelect,
} from '@/components/shared/schedule-form/list-parts';
import { Button } from '@/components/ui/button';
import { EXPENSE_CATEGORY_LABELS, MONTH_LABELS } from '@/data/labels';
import type { MonthKey } from '@/lib/dates';
import { ALL_MONTHS, type MonthFilter } from '@/lib/expense-month';
import { cn } from '@/lib/utils';
import type { CustomTag } from '@/types/finance';

type ExpenseFiltersBarProps = {
  month: MonthFilter;
  months: MonthKey[];
  currentMonth: MonthKey;
  onMonthChange: (value: MonthFilter) => void;
  search: string;
  onSearchChange: (value: string) => void;
  category: string;
  onCategoryChange: (value: string) => void;
  customTags: CustomTag[];
};

const CATEGORY_OPTIONS = Object.entries(EXPENSE_CATEGORY_LABELS).map(
  ([value, label]) => ({ value, label }),
);

/** Chip on phones, regular select from md up; white while it is filtering. */
const CHIP_ON =
  'max-md:bg-primary max-md:font-medium max-md:text-primary-foreground max-md:[&_svg]:text-primary-foreground';

/** Keeps the three chips readable side by side on the narrowest phones. */
const CHIP_NARROW = 'max-[359px]:px-2 max-[359px]:text-[13px]';

/** "Dezembro", or "Nov/2025" outside the current year. */
function monthText(month: MonthFilter, currentMonth: MonthKey) {
  if (month === ALL_MONTHS) return 'Todos';
  const [year, number] = month.split('-');
  const name = MONTH_LABELS[Number(number)] ?? month;
  return year === currentMonth.slice(0, 4)
    ? name
    : `${name.slice(0, 3)}/${year}`;
}

export function ExpenseFiltersBar({
  month,
  months,
  currentMonth,
  onMonthChange,
  search,
  onSearchChange,
  category,
  onCategoryChange,
  customTags,
}: ExpenseFiltersBarProps) {
  const [searchOpen, setSearchOpen] = useState(false);
  const showSearch = searchOpen || search !== '';

  const SearchIcon = showSearch ? X : Search;

  function toggleSearch() {
    if (showSearch) {
      setSearchOpen(false);
      if (search) onSearchChange('');
      return;
    }
    // Shown and focused inside the tap: iOS only opens the keyboard that way.
    flushSync(() => setSearchOpen(true));
    document.getElementById('expense-search')?.focus();
  }

  return (
    <div className='mb-4 flex flex-col gap-2 md:flex-row md:gap-3'>
      <div className='flex min-w-0 flex-wrap gap-1.5 min-[360px]:gap-2 md:flex-nowrap md:gap-3'>
        <ListSelect
          value={month}
          onChange={onMonthChange}
          label='Mês'
          text={monthText(month, currentMonth)}
          className={cn(
            'w-auto max-w-full md:w-40 lg:w-48',
            CHIP_NARROW,
            CHIP_ON,
          )}
          options={[
            { value: ALL_MONTHS, label: 'Todos os meses' },
            ...months.map((value) => ({
              value,
              label: formatLongMonth(value),
            })),
          ]}
        />
        <Button
          variant='secondary'
          className={cn('h-11 font-normal md:hidden', CHIP_NARROW)}
          aria-expanded={showSearch}
          aria-controls='expense-search'
          onClick={toggleSearch}
        >
          <SearchIcon aria-hidden className='max-[359px]:hidden' />
          {showSearch ? 'Fechar' : 'Buscar'}
        </Button>
        <ListSelect
          value={category}
          onChange={onCategoryChange}
          label='Filtrar por categoria'
          text={category === 'all' ? 'Categoria' : undefined}
          className={cn(
            'w-auto min-w-0 max-md:bg-secondary md:w-40 lg:w-48',
            CHIP_NARROW,
            category !== 'all' && CHIP_ON,
          )}
          options={[
            { value: 'all', label: 'Todas as categorias' },
            ...CATEGORY_OPTIONS,
            ...customTags.map((tag) => ({
              value: `tag:${tag.id}`,
              label: tag.name,
            })),
          ]}
        />
      </div>
      <ListSearch
        id='expense-search'
        value={search}
        onChange={(value) => {
          // Emptying a search that came in the address must not hide the box.
          setSearchOpen(true);
          onSearchChange(value);
        }}
        placeholder='Buscar despesas por nome...'
        className={cn(!showSearch && 'max-md:hidden')}
      />
    </div>
  );
}
