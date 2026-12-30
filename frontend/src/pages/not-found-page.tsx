import { Link } from 'react-router';

import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';

export function NotFoundPage() {
  return (
    <div>
      <title>Página não encontrada | deManage</title>
      <PageHeader
        title='Página não encontrada'
        description='O endereço pode ter mudado ou sido digitado errado.'
      />
      <Button asChild>
        <Link to='/'>Ir para o Dashboard</Link>
      </Button>
    </div>
  );
}
