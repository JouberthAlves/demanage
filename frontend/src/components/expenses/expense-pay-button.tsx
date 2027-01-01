import type { ExpenseMonthRow } from '@/lib/expense-month';
import { payLabel } from '@/lib/expense-pay-state';

/** Short pay button of a phone line: looks small, but takes a 44 px touch. */
export function ExpensePayButton({
  row,
  now,
  pending,
  onPay,
}: {
  row: ExpenseMonthRow;
  now: Date;
  pending: boolean;
  onPay: () => void;
}) {
  if (!row.payable) return null;
  const label = payLabel(row.expense, now);
  return (
    <button
      type='button'
      aria-label={`${label}: ${row.expense.name}`}
      disabled={pending}
      className='group/pay relative z-10 flex h-11 min-w-11 shrink-0 items-center justify-center outline-none disabled:opacity-50'
      onClick={onPay}
    >
      <span className='rounded-lg bg-secondary px-2.5 py-1.5 text-[13px] font-medium transition-[background-color,transform] duration-100 group-focus-visible/pay:ring-2 group-focus-visible/pay:ring-foreground/60 group-active/pay:scale-95 group-active/pay:bg-foreground/20 motion-reduce:transition-none'>
        {label}
      </span>
    </button>
  );
}
