import { lazy, Suspense, useState } from 'react';
import { Link } from 'react-router';

import { Button } from '@/components/ui/button';

// The form is heavy and only a new account opens it from here.
const ExpenseFormDialog = lazy(async () => ({
  default: (await import('@/components/expenses/expense-form-dialog'))
    .ExpenseFormDialog,
}));

/** First visit: nothing to add up yet, so say what to fill in first. */
export function DashboardStart() {
  // null until the first click, so nothing is downloaded before it.
  const [formOpen, setFormOpen] = useState<boolean | null>(null);
  return (
    <section className='rounded-2xl bg-card p-5 sm:p-6'>
      <h2 className='text-lg font-semibold text-balance'>
        Comece pelo salário e pela primeira despesa
      </h2>
      <p className='mt-1 max-w-[60ch] text-sm text-pretty text-muted-foreground'>
        Com os dois, esta tela mostra quanto sobra até o próximo salário e em
        que dia o dinheiro fica mais curto.
      </p>
      <div className='mt-4 flex flex-wrap gap-2'>
        <Button asChild className='max-md:h-11'>
          <Link to='/perfil'>Informar salário</Link>
        </Button>
        <Button
          variant='secondary'
          className='bg-white/10 hover:bg-white/15 max-md:h-11'
          onClick={() => setFormOpen(true)}
        >
          Adicionar despesa
        </Button>
      </div>
      {formOpen === null ? null : (
        <Suspense>
          <ExpenseFormDialog
            open={formOpen}
            onOpenChange={setFormOpen}
            expense={null}
          />
        </Suspense>
      )}
    </section>
  );
}
