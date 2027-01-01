import {
  ListSearch,
  ListSelect,
} from '@/components/shared/schedule-form/list-parts';
import { INCOME_TYPE_LABELS } from '@/data/labels';
import type { CustomTag } from '@/types/finance';

type IncomeFiltersBarProps = {
  search: string;
  onSearchChange: (value: string) => void;
  type: string;
  onTypeChange: (value: string) => void;
  customTags: CustomTag[];
};

const TYPE_OPTIONS = Object.entries(INCOME_TYPE_LABELS).map(
  ([value, label]) => ({ value, label }),
);

export function IncomeFiltersBar({
  search,
  onSearchChange,
  type,
  onTypeChange,
  customTags,
}: IncomeFiltersBarProps) {
  return (
    <div className='mb-4 flex flex-col gap-3 sm:flex-row'>
      <ListSearch
        value={search}
        onChange={onSearchChange}
        placeholder='Buscar entradas por nome...'
      />
      <ListSelect
        value={type}
        onChange={onTypeChange}
        label='Filtrar por tipo'
        className='w-full sm:w-48'
        options={[
          { value: 'all', label: 'Todos' },
          ...TYPE_OPTIONS,
          ...customTags.map((tag) => ({
            value: `tag:${tag.id}`,
            label: tag.name,
          })),
        ]}
      />
    </div>
  );
}
