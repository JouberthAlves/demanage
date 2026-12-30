import type { InstallmentProgress } from '@/lib/installments';
import { cn } from '@/lib/utils';

/** Above this the segments get too thin to count. */
const MAX_SEGMENTS = 24;

type InstallmentBarProps = {
  progress: Pick<InstallmentProgress, 'paid' | 'total'>;
  className?: string;
};

/** One block per installment: filled when paid, outlined when still ahead. */
export function InstallmentBar({ progress, className }: InstallmentBarProps) {
  const { paid, total } = progress;
  const label = `${paid} de ${total} parcelas pagas`;

  if (total > MAX_SEGMENTS) {
    return (
      <div
        role='img'
        aria-label={label}
        className={cn(
          'h-3 overflow-hidden rounded-sm border-2 border-white/25',
          className,
        )}
      >
        <div
          className='h-full bg-neon-amber'
          style={{ width: `${(paid / total) * 100}%` }}
        />
      </div>
    );
  }

  return (
    <div role='img' aria-label={label} className={cn('flex gap-1', className)}>
      {Array.from({ length: total }, (_, index) => (
        <span
          key={index}
          className={cn(
            'h-3 flex-1 rounded-sm',
            index < paid ? 'bg-neon-amber' : 'border-2 border-white/25',
          )}
        />
      ))}
    </div>
  );
}
