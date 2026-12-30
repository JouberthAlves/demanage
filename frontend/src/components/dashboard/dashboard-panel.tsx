import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

type DashboardPanelProps = {
  title: string;
  children: ReactNode;
  className?: string;
};

/** A block one step lighter than the page: no border, no glow. */
export function DashboardPanel({
  title,
  children,
  className,
}: DashboardPanelProps) {
  return (
    <section
      className={cn('min-w-0 rounded-2xl bg-card p-4 sm:p-5', className)}
    >
      <h2 className='text-sm font-medium text-muted-foreground'>{title}</h2>
      {children}
    </section>
  );
}
