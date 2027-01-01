import { CreditCard, Wallet } from 'lucide-react';

import { formatCurrency } from '@/lib/format';
import type { AuthUser } from '@/types/auth';

type ProfileSummaryProps = {
  user: AuthUser | null;
  /** null while the cards have not arrived. */
  cardCount: number | null;
  totalLimit: number;
  totalCommitted: number;
};

export function ProfileSummary({
  user,
  cardCount,
  totalLimit,
  totalCommitted,
}: ProfileSummaryProps) {
  return (
    <section className='relative overflow-hidden rounded-2xl border border-border bg-card/40'>
      <div className='pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,rgba(255,184,0,0.12),transparent_45%),radial-gradient(ellipse_at_bottom_right,rgba(52,211,153,0.1),transparent_40%)]' />
      <div className='relative grid grid-cols-1 gap-5 p-4 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] sm:items-end sm:gap-6 sm:p-6'>
        <div className='min-w-0 space-y-2 [overflow-wrap:anywhere]'>
          <p className='text-sm text-muted-foreground'>Bem-vindo de volta</p>
          <h2 className='text-2xl font-semibold tracking-tight sm:text-3xl'>
            {user?.name || 'Usuário'}
          </h2>
          <p className='max-w-md text-sm text-pretty text-muted-foreground'>
            {user?.notes?.trim()
              ? user.notes
              : 'Configure salário e cartões para acompanhar o mês com mais clareza.'}
          </p>
        </div>

        <div className='grid min-w-0 gap-3 [overflow-wrap:anywhere] lg:grid-cols-2'>
          <div className='rounded-xl border border-border bg-black/25 p-4'>
            <div className='flex items-center gap-2 text-muted-foreground'>
              <Wallet className='size-4 text-neon-green' />
              <span className='text-xs'>Salário mensal</span>
            </div>
            <p className='mt-2 text-xl font-semibold tracking-tight text-neon-green'>
              {formatCurrency(user?.salary ?? 0)}
            </p>
          </div>
          <div className='rounded-xl border border-border bg-black/25 p-4'>
            <div className='flex items-center gap-2 text-muted-foreground'>
              <CreditCard className='size-4 text-neon-amber' />
              <span className='text-xs'>Limite dos cartões</span>
            </div>
            <p className='mt-2 text-xl font-semibold tracking-tight text-neon-amber'>
              {totalLimit > 0 ? formatCurrency(totalLimit) : '—'}
            </p>
            {cardCount === null ? null : (
              <p className='mt-1 text-xs text-muted-foreground'>
                {cardCount} {cardCount === 1 ? 'cartão' : 'cartões'}
                {totalLimit > 0
                  ? ` · ${formatCurrency(totalCommitted)} em uso`
                  : ''}
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
