import { useEffect } from 'react';
import { useRouteError } from 'react-router';

import { Button } from '@/components/ui/button';

/**
 * Last resort for a crash while rendering or for a page file that no longer
 * exists after a deploy. Both links do a full load on purpose: the running app
 * is in an unknown state.
 */
export function AppErrorPage() {
  const error = useRouteError();

  useEffect(() => {
    console.error(error);
  }, [error]);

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
        <Button onClick={() => window.location.reload()}>Recarregar</Button>
        <Button variant='outline' asChild>
          <a href='/'>Ir para o Dashboard</a>
        </Button>
      </div>
    </main>
  );
}
