import { NavLink } from 'react-router';

import { APP_NAV_ITEMS } from '@/components/layout/nav-items';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

import logo from '../../../public/favicon.svg';

export function AppSidebar() {
  return (
    <aside className='sticky top-0 hidden h-screen w-16 shrink-0 flex-col items-center border-r border-border bg-card/20 pb-5 md:flex'>
      <div className='flex w-full items-center justify-center'>
        <img src={logo} alt='logo' className='mt-4 size-10 w-full border-b' />
      </div>
      <nav className='flex flex-1 flex-col items-center gap-2'>
        {APP_NAV_ITEMS.map((item) => {
          const Icon = item.icon;

          return (
            <Tooltip key={item.to}>
              <TooltipTrigger asChild>
                <NavLink
                  to={item.to}
                  end={item.end}
                  // A string, not NavLink's function form: the tooltip's Slot
                  // joins classNames as text and would never call it.
                  className={cn(
                    'relative flex size-10 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-accent hover:text-foreground',
                    'aria-[current=page]:bg-accent aria-[current=page]:text-foreground aria-[current=page]:shadow-[0_0_0_1px_rgba(255,255,255,0.06)] [&.pending]:bg-accent [&.pending]:text-foreground',
                    'aria-[current=page]:before:absolute aria-[current=page]:before:left-0 aria-[current=page]:before:h-5 aria-[current=page]:before:w-0.5 aria-[current=page]:before:rounded-full aria-[current=page]:before:bg-neon-amber',
                  )}
                >
                  <Icon className='size-5' />
                  <span className='sr-only'>{item.label}</span>
                </NavLink>
              </TooltipTrigger>
              <TooltipContent side='right'>{item.label}</TooltipContent>
            </Tooltip>
          );
        })}
      </nav>
    </aside>
  );
}
