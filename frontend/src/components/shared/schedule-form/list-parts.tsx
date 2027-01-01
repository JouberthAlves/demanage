import type { ComponentType, ReactNode } from 'react';
import { Search } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { formatCurrency } from '@/lib/format';
import { cn } from '@/lib/utils';

import type { SelectOption } from './custom-tag-select';

type ListSearchProps = {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  className?: string;
};

/** Search box of the list pages. Names go up to 100 characters. */
export function ListSearch({
  id,
  value,
  onChange,
  placeholder,
  className,
}: ListSearchProps) {
  return (
    <div className={cn('relative flex-1', className)}>
      <Search className='pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground' />
      <Input
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        maxLength={100}
        className='rounded-lg pl-9 max-md:h-11'
      />
    </div>
  );
}

type ListSelectProps = {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  /** Accessible name of the select, whose text only shows the choice. */
  label: string;
  /** Text of the closed select, when it is shorter than the option. */
  text?: string;
  className?: string;
};

export function ListSelect({
  value,
  onChange,
  options,
  label,
  text,
  className,
}: ListSelectProps) {
  const chosen = options.find((option) => option.value === value)?.label;
  return (
    <Select
      value={value}
      onValueChange={(next) => {
        if (next) onChange(next);
      }}
    >
      <SelectTrigger
        aria-label={label}
        className={cn('rounded-lg max-md:data-[size=default]:h-11', className)}
      >
        <SelectValue>
          <span className='truncate'>{text ?? chosen}</span>
        </SelectValue>
      </SelectTrigger>
      <SelectContent className='max-w-[calc(100vw-2rem)]'>
        {options.map((option) => (
          <SelectItem
            key={option.value}
            value={option.value}
            className='[overflow-wrap:anywhere] max-md:min-h-11'
          >
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export type SummaryFigure = {
  label: string;
  /** null while the value is loading. */
  value: number | null;
  /** Small text that says what the number counts. */
  hint?: string;
  desktopOnly?: boolean;
  className?: string;
};

/** Totals above a list: one line each on phones, side by side on desktop. */
export function SummaryFigures({ figures }: { figures: SummaryFigure[] }) {
  return (
    <dl className='mb-4 flex flex-col gap-1.5 md:mb-5 md:flex-row md:flex-wrap md:gap-x-12 md:gap-y-4'>
      {figures.map((figure) => (
        <div
          key={figure.label}
          className={cn(
            'flex min-w-0 items-baseline justify-between gap-3 md:block',
            figure.desktopOnly && 'max-md:hidden',
          )}
        >
          <dt className='text-sm text-muted-foreground md:text-xs'>
            {figure.label}
            {figure.hint ? (
              <span className='text-xs'> ({figure.hint})</span>
            ) : null}
          </dt>
          <dd
            className={cn(
              'text-[15px] font-semibold tabular-nums md:mt-1 md:text-2xl',
              figure.className,
            )}
          >
            {figure.value === null ? '—' : formatCurrency(figure.value)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const STATE_BOX =
  'flex items-center justify-center rounded-xl border border-border bg-black/15';

export function ListLoading() {
  return (
    <div className={cn(STATE_BOX, 'h-28')}>
      <Spinner className='size-5' />
    </div>
  );
}

type RetryProps = {
  message: string;
  retrying: boolean;
  onRetry: () => void;
};

function RetryButton({ retrying, onRetry }: Omit<RetryProps, 'message'>) {
  return (
    <Button
      variant='outline'
      size='sm'
      className='max-lg:h-11'
      disabled={retrying}
      onClick={onRetry}
    >
      Tentar novamente
    </Button>
  );
}

/** Takes the place of a list that never arrived. */
export function ListError({ message, ...retry }: RetryProps) {
  return (
    <div
      role='alert'
      className={cn(
        STATE_BOX,
        'min-h-28 flex-col gap-3 p-4 text-center text-sm',
      )}
    >
      <p>{message}</p>
      <RetryButton {...retry} />
    </div>
  );
}

/** Line above what is still on screen when a part of it could not load. */
export function ListNotice({ message, ...retry }: RetryProps) {
  return (
    <div
      role='alert'
      className='mb-4 flex flex-wrap items-center gap-3 text-sm'
    >
      <p>{message}</p>
      <RetryButton {...retry} />
    </div>
  );
}

export function ListEmpty({
  icon: Icon,
  iconClassName,
  iconBoxClassName,
  title,
  description,
  action,
}: {
  icon: ComponentType<{ className?: string }>;
  iconClassName: string;
  iconBoxClassName: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className={cn(STATE_BOX, 'min-h-40 flex-col gap-2 p-4 text-center')}>
      <div
        className={cn(
          'flex size-12 items-center justify-center rounded-2xl',
          iconBoxClassName,
        )}
      >
        <Icon className={cn('size-6', iconClassName)} />
      </div>
      <p className='font-medium'>{title}</p>
      <p className='text-sm text-muted-foreground'>{description}</p>
      {action}
    </div>
  );
}

/** "9 despesas" */
export function ListFooter({ count, noun }: { count: number; noun: string }) {
  return (
    <p className='mt-3 text-sm text-muted-foreground'>
      {count} {noun}
      {count === 1 ? '' : 's'}
    </p>
  );
}
