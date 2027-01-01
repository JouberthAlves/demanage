import { useEffect } from 'react';
import { useLocation, useNavigate, useRouteError } from 'react-router';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';

function reload() {
  // Offline, a reload trades this screen for the browser's own error page.
  if (navigator.onLine) window.location.reload();
  else toast.error('Você está sem internet. Tente de novo quando ela voltar.');
}

function useLoggedRouteError() {
  const error = useRouteError();
  useEffect(() => {
    console.error(error);
  }, [error]);
}

/**
 * Last resort for a crash while rendering or for a page file that no longer
 * exists after a deploy. Both links do a full load on purpose: the running app
 * is in an unknown state.
 */
export function AppErrorPage() {
  useLoggedRouteError();

  return (
    <main
      role='alert'
      className='flex min-h-screen flex-col items-center justify-center gap-4 bg-background px-6 text-center text-foreground'
    >
      <title>Algo deu errado | deManage</title>
      <h1 className='text-2xl font-semibold tracking-tight'>
        Esta tela não abriu
      </h1>
      <p className='max-w-md text-sm text-muted-foreground'>
        Seus dados continuam salvos. Recarregue a página; se acontecer de novo,
        volte para o Dashboard.
      </p>
      <div className='flex flex-wrap justify-center gap-2'>
        <Button onClick={reload}>Recarregar</Button>
        <Button variant='outline' asChild>
          <a href='/'>Ir para o Dashboard</a>
        </Button>
      </div>
    </main>
  );
}

/** One page failed: the menu stays, so the rest of the app still works. */
export function PageErrorPanel() {
  useLoggedRouteError();
  const navigate = useNavigate();
  const location = useLocation();

  return (
    <div
      role='alert'
      className='flex min-h-[60dvh] flex-col items-center justify-center gap-4 text-center'
    >
      <title>Algo deu errado | deManage</title>
      <h1 className='text-2xl font-semibold tracking-tight'>
        Esta tela não abriu
      </h1>
      <p className='max-w-md text-sm text-muted-foreground'>
        Seus dados continuam salvos. Confira sua conexão e tente de novo. Se não
        resolver, recarregue a página.
      </p>
      <div className='flex flex-wrap justify-center gap-2'>
        {/* The same address again makes the router fetch the file again. */}
        <Button
          onClick={() =>
            void navigate(location, { replace: true, state: location.state })
          }
        >
          Tentar de novo
        </Button>
        <Button variant='outline' onClick={reload}>
          Recarregar a página
        </Button>
      </div>
    </div>
  );
}
