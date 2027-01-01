import { readQuickEntry } from '@/lib/quick-entry';
import type { Card } from '@/types/finance';

/** "uber 18 no Nubank" with a card of the user, when one reads back well. */
function cardExample(cards: Card[], now: Date) {
  for (const card of cards) {
    if (card.expired || card.name.length > 20) continue;
    const text = `uber 18 no ${card.name}`;
    const read = readQuickEntry(text, {
      now,
      cards,
      expenses: [],
      incomes: [],
    });
    if (read.name === 'Uber' && read.card?.id === card.id) return text;
  }
  return 'uber 18 no pix';
}

export function QuickEntryExamples({
  cards,
  now,
  onPick,
}: {
  cards: Card[];
  now: Date;
  onPick: (text: string) => void;
}) {
  const examples = [
    'mercado 45,90 ontem',
    cardExample(cards, now),
    'netflix 44,90 todo mês dia 15',
    'recebi 850 do freela',
    'faxina 120 toda semana no pix',
  ];

  return (
    <ul aria-label='Exemplos para tocar' className='flex flex-wrap gap-2'>
      {examples.map((example) => (
        <li key={example}>
          <button
            type='button'
            onClick={() => onPick(example)}
            className='min-h-11 rounded-lg bg-secondary px-3 py-2 text-left text-sm transition-[transform,background-color] duration-150 outline-none hover:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_8%)] focus-visible:ring-3 focus-visible:ring-ring active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100'
          >
            {example}
          </button>
        </li>
      ))}
    </ul>
  );
}
