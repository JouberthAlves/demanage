import type { ReactNode, Ref } from 'react';

import { cn } from '@/lib/utils';

type DashboardPanelProps = {
  title: string;
  /** Makes the title able to receive the focus from code. */
  titleRef?: Ref<HTMLHeadingElement>;
  children: ReactNode;
  className?: string;
};

/** A block one step lighter than the page: no border, no glow. */
export function DashboardPanel({
  title,
  titleRef,
  children,
  className,
}: DashboardPanelProps) {
  return (
    <section
      className={cn('min-w-0 rounded-2xl bg-card p-4 sm:p-5', className)}
    >
      <h2
        ref={titleRef}
        tabIndex={titleRef ? -1 : undefined}
        className='text-sm font-medium text-muted-foreground outline-none'
      >
        {title}
      </h2>
      {children}
    </section>
  );
}
