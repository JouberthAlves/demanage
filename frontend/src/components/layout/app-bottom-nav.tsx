import { NavLink } from 'react-router';
import { Plus } from 'lucide-react';

import { AppMoreSheet } from '@/components/layout/app-more-sheet';
import {
  type AppNavItem,
  BOTTOM_NAV_END,
  BOTTOM_NAV_START,
} from '@/components/layout/nav-items';

const SLOT =
  'flex size-full items-center justify-center text-[min(0.6875rem,15px)] text-muted-foreground transition-[transform,color] duration-150 outline-none select-none min-[360px]:text-[min(0.75rem,15px)] focus-visible:text-foreground focus-visible:underline focus-visible:underline-offset-4 active:scale-95 aria-[current]:font-medium aria-[current]:text-foreground [&.pending]:text-foreground motion-reduce:transition-none motion-reduce:active:scale-100';

function BottomNavLink({ to, label, end }: AppNavItem) {
  return (
    <li>
      <NavLink to={to} end={end} className={SLOT}>
        {label}
      </NavLink>
    </li>
  );
}

export function AppBottomNav({ onQuickEntry }: { onQuickEntry: () => void }) {
  return (
    <nav
      aria-label='Principal'
      className='fixed inset-x-0 bottom-0 z-40 bg-card md:hidden'
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <ul className='grid h-16 grid-cols-5'>
        {BOTTOM_NAV_START.map((item) => (
          <BottomNavLink key={item.to} {...item} />
        ))}
        <li className='flex items-center justify-center'>
          <button
            type='button'
            aria-label='Lançar despesa ou entrada'
            aria-haspopup='dialog'
            onClick={onQuickEntry}
            className='flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground transition-transform duration-150 outline-none focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card active:scale-90 motion-reduce:transition-none motion-reduce:active:scale-100'
          >
            <Plus aria-hidden className='size-6' />
          </button>
        </li>
        {BOTTOM_NAV_END.map((item) => (
          <BottomNavLink key={item.to} {...item} />
        ))}
        <li>
          <AppMoreSheet className={SLOT} />
        </li>
      </ul>
    </nav>
  );
}
