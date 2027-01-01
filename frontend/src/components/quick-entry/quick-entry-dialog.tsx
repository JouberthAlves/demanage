import { useEffect, useId, useRef, useState } from 'react';
import { XIcon } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { todayKey } from '@/lib/dates';
import { QUICK_ENTRY_MAX_LENGTH } from '@/lib/quick-entry';
import { cn } from '@/lib/utils';

import { QuickEntryExamples } from './quick-entry-examples';
import { quickEntrySummary } from './quick-entry-labels';
import { QuickEntryResult } from './quick-entry-result';
import { type QuickEntryDraft, useQuickEntry } from './use-quick-entry';

type QuickEntryDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  text: string;
  onTextChange: (text: string) => void;
  /** Continue in the full form, with everything already understood. */
  onAdjust: (draft: QuickEntryDraft) => void;
  /** Reports the button that had the focus when the dialog opened. */
  onOpened: (opener: Element | null) => void;
  onCloseAutoFocus: (event: Event) => void;
};

/** Reads the result out once the user pauses, not on every key. */
function ResultAnnouncer({ message }: { message: string }) {
  const [announced, setAnnounced] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setAnnounced(message), 700);
    return () => window.clearTimeout(timer);
  }, [message]);
  return (
    <p aria-live='polite' className='sr-only'>
      {announced}
    </p>
  );
}

const PRESS =
  'transition-[transform,background-color,opacity] duration-150 active:not-aria-[haspopup]:translate-y-0 active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100';

export function QuickEntryDialog({
  open,
  onOpenChange,
  text,
  onTextChange,
  onAdjust,
  onOpened,
  onCloseAutoFocus,
}: QuickEntryDialogProps) {
  const q = useQuickEntry({ open, text, onTextChange });
  const inputRef = useRef<HTMLInputElement>(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const inputId = useId();
  const problemId = useId();

  const { entry, draft } = q;
  const problem = q.saveError ?? q.formProblem;
  const noun = entry?.kind === 'income' ? 'entrada' : 'despesa';
  const waitsForMoney =
    entry?.kind === 'income' &&
    entry.frequency === 'unica' &&
    entry.date != null &&
    entry.date > todayKey(q.now);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next || !q.saving) onOpenChange(next);
      }}
    >
      {/* Anchored to the top: the field stays put while the result grows and
          the phone keyboard never covers it. */}
      <DialogContent
        showCloseButton={false}
        onOpenAutoFocus={(event) => {
          onOpened(document.activeElement);
          // The close button comes first in the DOM.
          event.preventDefault();
          inputRef.current?.focus();
        }}
        onCloseAutoFocus={onCloseAutoFocus}
        onInteractOutside={(event) => {
          const target = event.detail.originalEvent.target;
          if (
            target instanceof Element &&
            target.closest('[data-sonner-toaster]')
          ) {
            event.preventDefault();
          }
        }}
        className='top-4 max-h-[calc(100dvh-2rem)] translate-y-0 gap-4 overflow-x-hidden overflow-y-auto rounded-xl bg-background p-4 sm:top-[12dvh] sm:max-h-[84dvh] sm:max-w-md sm:p-5'
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void q.save().then((saved) => {
              if (saved) inputRef.current?.focus();
              // An expired session took the whole app, and the text, away.
              else if (!mountedRef.current) {
                toast.error(
                  'Sua sessão expirou. Entre de novo e repita o lançamento.',
                );
              }
              // Closed by the back button while saving: say it outside too.
              else if (!inputRef.current) {
                toast.error(
                  'Não foi possível salvar. Seu texto continua em Lançar.',
                );
              }
            });
          }}
          className='flex min-w-0 flex-col gap-4'
        >
          <div className='flex flex-col gap-2'>
            <div className='-mt-2 -mr-2 flex items-center justify-between'>
              <DialogTitle asChild>
                <label
                  htmlFor={inputId}
                  className='text-sm font-normal text-muted-foreground'
                >
                  O que aconteceu?
                </label>
              </DialogTitle>
              <DialogClose asChild>
                <Button
                  type='button'
                  variant='ghost'
                  className='size-11 text-muted-foreground'
                  disabled={q.saving}
                >
                  <XIcon />
                  <span className='sr-only'>Fechar</span>
                </Button>
              </DialogClose>
            </div>
            <Input
              ref={inputRef}
              id={inputId}
              value={text}
              onChange={(event) => q.changeText(event.target.value)}
              readOnly={q.saving}
              maxLength={QUICK_ENTRY_MAX_LENGTH}
              placeholder='mercado 45,90 ontem'
              autoComplete='off'
              enterKeyHint='done'
              aria-invalid={problem != null}
              aria-describedby={problem ? problemId : undefined}
              className='h-13 rounded-xl bg-secondary px-3.5 text-[17px] md:text-[17px]'
            />
          </div>

          <DialogDescription className={cn(entry && 'sr-only')}>
            Escreva o que foi, quanto e quando. O que faltar você completa
            depois.
          </DialogDescription>

          {entry && draft ? (
            <div className='flex min-w-0 flex-col gap-3 rounded-xl bg-card p-4'>
              <QuickEntryResult entry={entry} now={q.now} />

              {waitsForMoney ? (
                <p className='text-muted-foreground'>
                  Só conta no saldo depois que você confirmar em Entradas.
                </p>
              ) : null}
              {q.cardsFailed ? (
                <p className='text-rose-400'>
                  Seus cartões não carregaram. Confira como pagou antes de
                  salvar.
                </p>
              ) : null}
              {problem ? (
                <p
                  id={problemId}
                  role='alert'
                  className='break-words text-rose-400'
                >
                  {problem}
                </p>
              ) : null}

              <div className='-mb-2 flex flex-col gap-1'>
                <Button
                  type='submit'
                  disabled={!q.canSave}
                  className={cn('h-12 w-full font-semibold', PRESS)}
                >
                  {q.saving ? <Spinner data-icon='inline-start' /> : null}
                  {q.loadingCards
                    ? 'Carregando seus cartões'
                    : `Salvar ${noun}`}
                </Button>
                <Button
                  type='button'
                  variant='ghost'
                  disabled={q.saving}
                  onClick={() => onAdjust(draft)}
                  className={cn('h-11 w-full text-muted-foreground', PRESS)}
                >
                  Ajustar no formulário
                </Button>
              </div>
            </div>
          ) : (
            <QuickEntryExamples
              cards={q.cards}
              now={q.now}
              onPick={(example) => {
                q.changeText(example);
                inputRef.current?.focus();
              }}
            />
          )}
        </form>

        <ResultAnnouncer
          message={entry ? quickEntrySummary(entry, q.now) : q.savedMessage}
        />
      </DialogContent>
    </Dialog>
  );
}
