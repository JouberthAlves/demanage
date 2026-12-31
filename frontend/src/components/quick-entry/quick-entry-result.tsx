import type { QuickEntry } from '@/lib/quick-entry';
import { cn } from '@/lib/utils';

import {
  kindIssueOf,
  quickEntryAmount,
  type QuickEntryRow,
  quickEntryRows,
} from './quick-entry-labels';

/** Keeps R$ 9.999.999.999,99 on one line down to 320px. */
function amountSize(amount: string) {
  if (amount.length > 18) return 'text-xl min-[390px]:text-2xl sm:text-[32px]';
  if (amount.length > 14) return 'text-2xl sm:text-[32px]';
  return 'text-[32px]';
}

function ResultRow({ row, index }: { row: QuickEntryRow; index: number }) {
  return (
    <div
      className='flex animate-in justify-between gap-3 border-t border-border py-2.5 duration-200 fill-mode-both fade-in-0 slide-in-from-bottom-1.5 motion-reduce:animate-none'
      style={{ animationDelay: `${index * 50}ms` }}
    >
      <dt className='shrink-0 text-muted-foreground'>{row.label}</dt>
      <dd className='min-w-0 text-right break-words'>
        {row.value}
        {row.issue ? (
          <span className='block text-rose-400'>{row.issue.message}</span>
        ) : null}
      </dd>
    </div>
  );
}

/** What was understood from the sentence, updated while the user types. */
export function QuickEntryResult({
  entry,
  now,
}: {
  entry: QuickEntry;
  now: Date;
}) {
  const amount = quickEntryAmount(entry);
  const kindIssue = kindIssueOf(entry);
  const amountIssue = entry.issues.find(({ field }) => field === 'amount');

  return (
    <div className='min-w-0'>
      {amount ? (
        <p
          className={cn(
            'leading-tight font-semibold tracking-tight tabular-nums transition-colors duration-150 motion-reduce:transition-none',
            amountSize(amount),
            !kindIssue &&
              (entry.kind === 'income' ? 'text-neon-green' : 'text-neon-amber'),
          )}
        >
          {amount}
        </p>
      ) : (
        <p
          className={cn(
            'text-2xl leading-tight font-semibold tracking-tight',
            amountIssue?.missing ? 'text-muted-foreground' : 'text-rose-400',
          )}
        >
          {/* "R$" and its number stay on the same line. */}
          {amountIssue?.message.replace(/R\$ /g, 'R$\u00a0')}
        </p>
      )}
      <p
        className={cn(
          'mt-1 text-[17px] font-medium [overflow-wrap:anywhere]',
          !entry.name && 'text-muted-foreground',
        )}
      >
        {entry.name || 'Falta o nome'}
      </p>
      {kindIssue ? (
        <p className='mt-1 text-sm text-rose-400'>{kindIssue.message}</p>
      ) : null}
      {entry.notice ? (
        <p className='mt-1 text-sm text-muted-foreground'>{entry.notice}</p>
      ) : null}
      <dl className='mt-3'>
        {quickEntryRows(entry, now).map((row, index) => (
          <ResultRow key={row.label} row={row} index={index} />
        ))}
      </dl>
    </div>
  );
}
