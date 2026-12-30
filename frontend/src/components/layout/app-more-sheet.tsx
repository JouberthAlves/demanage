import { useState } from 'react';
import { NavLink, useLocation } from 'react-router';
import { XIcon } from 'lucide-react';

import { MORE_NAV_ITEMS } from '@/components/layout/nav-items';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { cn } from '@/lib/utils';

/** "Mais" of the phone bar: every page that does not fit in it. */
export function AppMoreSheet({ className }: { className: string }) {
  const { key, pathname } = useLocation();
  // Bound to one history entry, so any navigation closes it, "back" included.
  const [openAt, setOpenAt] = useState<string | null>(null);
  const inside = MORE_NAV_ITEMS.some(
    ({ to }) => pathname === to || pathname.startsWith(`${to}/`),
  );

  return (
    <Sheet
      open={openAt === key}
      onOpenChange={(open) => setOpenAt(open ? key : null)}
    >
      <SheetTrigger
        aria-current={inside ? 'true' : undefined}
        className={className}
      >
        Mais
      </SheetTrigger>
      <SheetContent
        side='bottom'
        showCloseButton={false}
        className='max-h-[85dvh] overflow-y-auto rounded-t-2xl data-[side=bottom]:border-t-0 motion-reduce:animate-none'
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 0.75rem)' }}
      >
        <div className='flex items-center justify-between pt-2 pr-2 pl-5'>
          <SheetTitle>Mais</SheetTitle>
          <SheetClose asChild>
            <Button variant='ghost' className='size-11 text-muted-foreground'>
              <XIcon />
              <span className='sr-only'>Fechar</span>
            </Button>
          </SheetClose>
        </div>
        <SheetDescription className='sr-only'>
          Outras páginas do app
        </SheetDescription>
        <nav aria-label='Mais páginas' className='px-2'>
          <ul>
            {MORE_NAV_ITEMS.map(({ to, label, icon: Icon }) => (
              <li key={to}>
                <NavLink
                  to={to}
                  onClick={() => setOpenAt(null)}
                  className={cn(
                    'flex min-h-12 items-center gap-3 rounded-lg px-3 text-base text-muted-foreground outline-none',
                    'transition-[transform,background-color,color] duration-150 hover:bg-secondary focus-visible:ring-3 focus-visible:ring-ring active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100',
                    'aria-[current=page]:bg-secondary aria-[current=page]:font-medium aria-[current=page]:text-foreground',
                  )}
                >
                  <Icon aria-hidden className='size-5' />
                  {label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </SheetContent>
    </Sheet>
  );
}
