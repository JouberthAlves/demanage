import { useCallback, useEffect, useState } from 'react';

import { PageHeader } from '@/components/layout/page-header';
import { ConfirmDeleteDialog } from '@/components/shared/confirm-delete-dialog';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';

type Connection = {
  clientId: string;
  clientName: string;
  scopes: string[];
  createdAt: string;
  connectedAt: string | null;
  status: 'authorization_pending' | 'token_issued';
};

export function IntegrationsPage() {
  const [connections, setConnections] = useState<Connection[]>([]);
  const [revoking, setRevoking] = useState<Connection | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get<{ connections: Connection[] }>('/oauth/connections');
      setConnections(data.connections);
      setError(null);
    } catch {
      setError('Não foi possível carregar suas integrações.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void api.get<{ connections: Connection[] }>('/oauth/connections')
      .then(({ data }) => {
        if (active) setConnections(data.connections);
      })
      .catch(() => {
        if (active) setError('Não foi possível carregar suas integrações.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  async function revoke() {
    if (!revoking || busy) return;
    setBusy(true);
    try {
      await api.post('/oauth/connections/revoke', {
        clientId: revoking.clientId,
      });
      await load();
    } catch {
      setError('Não foi possível revogar o acesso. Tente novamente.');
    } finally {
      setBusy(false);
      setRevoking(null);
    }
  }

  return (
    <div className='space-y-7'>
      <title>Integrações | deManage</title>
      <PageHeader title='Integrações' description='Aplicativos que você autorizou a ver ou mudar seus dados financeiros.' />
      <p className='text-sm text-muted-foreground'>Esta lista mostra o acesso liberado aqui. Ela não confirma a instalação do outro lado, no aplicativo.</p>
      {error && <p role='alert' className='text-sm text-destructive'>{error}</p>}
      {loading ? <p>Carregando integrações…</p> : connections.length === 0 ? (
        <div className='rounded-xl border border-border p-6 text-sm text-muted-foreground'>Nenhum aplicativo conectado à sua conta.</div>
      ) : (
        <ul className='space-y-3'>
          {connections.map((connection) => (
            <li key={connection.clientId} className='flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border p-5'>
              <div className='min-w-0 space-y-1'>
                <h2 className='font-semibold'>{connection.clientName}</h2>
                <p className='break-all text-xs text-muted-foreground'>{connection.clientId}</p>
                <p className='text-xs text-muted-foreground'>Permissões: {connection.scopes.join(', ')}</p>
                <p className='text-xs text-muted-foreground'>
                  {connection.status === 'token_issued'
                    ? 'Acesso liberado aqui no deManage'
                    : 'Você autorizou, mas o aplicativo ainda não terminou de conectar'}
                </p>
              </div>
              <Button
                variant='destructive'
                disabled={busy}
                onClick={() => setRevoking(connection)}
              >
                Revogar acesso
              </Button>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDeleteDialog
        open={revoking !== null}
        onOpenChange={(open) => {
          if (!open) setRevoking(null);
        }}
        title='Revogar acesso?'
        description={`${revoking?.clientName ?? 'O aplicativo'} deixa de ver e mudar seus dados. Para usar de novo, será preciso autorizar outra vez.`}
        confirmLabel='Revogar'
        pending={busy}
        onConfirm={revoke}
      />
    </div>
  );
}
