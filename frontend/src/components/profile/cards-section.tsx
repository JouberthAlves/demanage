import { useRef, useState } from 'react';
import { CreditCard, Plus } from 'lucide-react';
import { toast } from 'sonner';

import { CardFormDialog } from '@/components/profile/card-form-dialog';
import { CreditCardTile } from '@/components/profile/credit-card-tile';
import {
  ListError,
  ListNotice,
} from '@/components/shared/schedule-form/list-parts';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useDeleteCard } from '@/hooks/use-cards';
import { getApiErrorMessage } from '@/lib/api-error';
import type { Card } from '@/types/finance';

type CardsSectionProps = {
  cards: Card[];
  loaded: boolean;
  isError: boolean;
  retrying: boolean;
  onRetry: () => void;
};

export function CardsSection({
  cards,
  loaded,
  isError,
  retrying,
  onRetry,
}: CardsSectionProps) {
  const removeCard = useDeleteCard();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<Card | null>(null);
  const [deletingIds, setDeletingIds] = useState<Set<string>>(() => new Set());
  const deletingIdsRef = useRef(new Set<string>());

  function openCreateCard() {
    setEditingCard(null);
    setDialogOpen(true);
  }

  function openEditCard(card: Card) {
    setEditingCard(card);
    setDialogOpen(true);
  }

  async function handleDeleteCard(id: string, cardName: string) {
    if (deletingIdsRef.current.has(id)) return;
    deletingIdsRef.current.add(id);
    setDeletingIds(new Set(deletingIdsRef.current));
    try {
      await removeCard.mutateAsync(id);
      toast.success(`Cartão "${cardName}" removido`);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Não foi possível remover o cartão'));
    } finally {
      deletingIdsRef.current.delete(id);
      setDeletingIds(new Set(deletingIdsRef.current));
    }
  }

  return (
    <section className='space-y-4 rounded-2xl border border-border bg-card/20 p-6'>
      <div className='flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between'>
        <div>
          <h2 className='text-lg font-medium'>Cartões</h2>
          <p className='text-sm text-pretty text-muted-foreground'>
            Vincule despesas recorrentes e acompanhe o limite.
          </p>
        </div>
        <Button onClick={openCreateCard} className='rounded-lg'>
          <Plus className='size-4' />
          Adicionar
        </Button>
      </div>

      {isError && loaded ? (
        <ListNotice
          message='Não foi possível atualizar. Os cartões podem estar desatualizados.'
          retrying={retrying}
          onRetry={onRetry}
        />
      ) : null}

      {isError && !loaded ? (
        <ListError
          message='Não foi possível carregar os cartões.'
          retrying={retrying}
          onRetry={onRetry}
        />
      ) : !loaded ? (
        <div className='flex h-40 items-center justify-center'>
          <Spinner className='size-5' />
        </div>
      ) : cards.length === 0 ? (
        <div className='flex min-h-48 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-black/20 px-6 py-6 text-center'>
          <div className='flex size-12 items-center justify-center rounded-2xl bg-neon-amber/10'>
            <CreditCard className='size-6 text-neon-amber' />
          </div>
          <div className='space-y-1'>
            <p className='font-medium'>Nenhum cartão ainda</p>
            <p className='text-sm text-muted-foreground'>
              Cadastre o primeiro para organizar parcelas e assinaturas.
            </p>
          </div>
          <Button
            variant='secondary'
            onClick={openCreateCard}
            className='rounded-lg'
          >
            <Plus className='size-4' />
            Adicionar cartão
          </Button>
        </div>
      ) : (
        <div className='grid gap-4'>
          {cards.map((card) => (
            <CreditCardTile
              key={card.id}
              card={card}
              committed={card.committed}
              deleting={deletingIds.has(card.id)}
              onEdit={() => openEditCard(card)}
              onDelete={() => void handleDeleteCard(card.id, card.name)}
            />
          ))}
        </div>
      )}

      <CardFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        card={editingCard}
      />
    </section>
  );
}
