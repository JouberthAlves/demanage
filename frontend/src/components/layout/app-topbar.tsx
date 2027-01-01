import { Link, useNavigate } from 'react-router';
import { LogOut, Plug, Plus, UserRound } from 'lucide-react';
import { toast } from 'sonner';

import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useOpenUntilNavigation } from '@/hooks/use-open-until-navigation';
import { getApiErrorCode } from '@/lib/api-error';
import { getInitials } from '@/lib/format';
import { useAuthStore } from '@/stores/auth-store';

export function AppTopbar({ onQuickEntry }: { onQuickEntry: () => void }) {
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useOpenUntilNavigation();
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const displayName = user?.name || 'deManage';

  async function handleLogout() {
    try {
      await logout();
      toast.success('Sessão encerrada em todos os dispositivos');
      navigate('/login', { replace: true });
    } catch (error) {
      if (
        getApiErrorCode(error) === 'LOGOUT_REVOCATION_FAILED'
      ) {
        toast.error(
          'Você saiu deste navegador, mas não foi possível encerrar as outras sessões.',
        );
        navigate('/login', { replace: true });
        return;
      }

      toast.error('Você saiu deste navegador, mas a revogação no servidor não foi confirmada.');
      navigate('/login', { replace: true });
    }
  }

  return (
    <header className='flex h-14 shrink-0 justify-end border-b border-border bg-background/80 px-4 backdrop-blur sm:px-6 lg:px-8'>
      <div className='flex items-center gap-2'>
        {/* The phone has the "+" of the bottom bar instead. */}
        <Button
          variant='secondary'
          aria-haspopup='dialog'
          onClick={onQuickEntry}
          className='hidden duration-150 active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 md:inline-flex'
        >
          <Plus data-icon='inline-start' />
          Lançar
        </Button>
        <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
          <DropdownMenuTrigger asChild>
            <Button
              variant='ghost'
              className='gap-2 rounded-full border border-border bg-card/40 px-2 pr-3'
            >
              <span className='sr-only'>Conta de</span>
              <Avatar aria-hidden className='size-7'>
                <AvatarFallback className='bg-accent text-[11px] text-foreground'>
                  {getInitials(displayName)}
                </AvatarFallback>
              </Avatar>
              <span className='max-w-32 truncate text-sm max-sm:sr-only'>
                {displayName}
              </span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align='end' className='w-56'>
            <DropdownMenuLabel>
              <div className='flex flex-col gap-0.5'>
                <span className='truncate text-sm font-medium'>
                  {displayName}
                </span>
                {user?.email ? (
                  <span className='truncate text-xs text-muted-foreground'>
                    {user.email}
                  </span>
                ) : null}
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem asChild>
                <Link to='/perfil'>
                  <UserRound data-icon='inline-start' />
                  Perfil
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to='/integracoes'>
                  <Plug data-icon='inline-start' />
                  Integrações
                </Link>
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem onClick={() => void handleLogout()}>
                <LogOut data-icon='inline-start' />
                Sair
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
