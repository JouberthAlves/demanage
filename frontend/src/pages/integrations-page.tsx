import { useCallback, useEffect, useState } from 'react';

import { PageHeader } from '@/components/layout/page-header';
import { ConfirmDeleteDialog } from '@/components/shared/confirm-delete-dialog';
import {
  ListError,
  ListNotice,
} from '@/components/shared/schedule-form/list-parts';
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

const SCOPE_VERBS = [
  ['finance:read', 'ver'],
  ['finance:write', 'mudar'],
] as const;

/** "Pode ver e mudar seus dados" */
function permissionText(scopes: string[]) {
  const verbs = SCOPE_VERBS.flatMap(([scope, verb]) =>
    scopes.includes(scope) ? verb : [],
  );
  return verbs.length > 0 ? `Pode ${verbs.join(' e ')} seus dados` : null;
}

export function IntegrationsPage() {
  // null until the first answer, so a failure never looks like an empty list.
  const [connections, setConnections] = useState<Connection[] | null>(null);
  const [revoking, setRevoking] = useState<Connection | null>(null);
  const [busy, setBusy] = useState(false);
  const [revokeFailed, setRevokeFailed] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get<{ connections: Connection[] }>('/oauth/connections');
      setConnections(data.connections);
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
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
        if (active) setLoadFailed(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  function retry() {
    setLoading(true);
    void load();
  }

  async function revoke() {
    if (!revoking || busy) return;
    const { clientId } = revoking;
    setBusy(true);
    setRevokeFailed(false);
    try {
      await api.post('/oauth/connections/revoke', { clientId });
      // Gone even if the refresh below fails.
      setConnections(
        (current) =>
          current?.filter((item) => item.clientId !== clientId) ?? null,
      );
      await load();
    } catch {
      setRevokeFailed(true);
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
      {revokeFailed ? (
        <p role='alert' className='text-sm text-destructive'>Não foi possível revogar o acesso. Tente novamente.</p>
      ) : null}
      {loadFailed && connections ? (
        <ListNotice
          message='Não foi possível atualizar. A lista pode estar desatualizada.'
          retrying={loading}
          onRetry={retry}
        />
      ) : null}
      {!connections ? (
        loadFailed ? (
          <ListError
            message='Não foi possível carregar suas integrações.'
            retrying={loading}
            onRetry={retry}
          />
        ) : <p role='status'>Carregando integrações…</p>
      ) : connections.length === 0 ? (
        <div className='rounded-xl border border-border p-6 text-sm text-muted-foreground'>Nenhum aplicativo conectado à sua conta.</div>
      ) : (
        <ul className='space-y-3'>
          {connections.map((connection) => (
            <li key={connection.clientId} className='flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border p-5'>
              <div className='min-w-0 space-y-1'>
                <h2 className='font-semibold [overflow-wrap:anywhere]'>{connection.clientName}</h2>
                <p className='text-xs text-muted-foreground'>{permissionText(connection.scopes)}</p>
                <p className='text-xs text-muted-foreground'>
                  {connection.status === 'token_issued'
                    ? 'Acesso liberado aqui no deManage'
                    : 'Você autorizou, mas o aplicativo ainda não terminou de conectar'}
                </p>
              </div>
              <Button
                variant='destructive'
                className='max-md:h-11'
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
