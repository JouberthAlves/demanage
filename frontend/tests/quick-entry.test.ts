import assert from 'node:assert/strict';
import test from 'node:test';

import {
  quickEntryAmount,
  quickEntryRows,
} from '@/components/quick-entry/quick-entry-labels';
import {
  applyExpenseChanges,
  buildExpensePayload,
  type ExpenseFormState,
  validateExpenseForm,
} from '@/lib/expense-form';
import {
  applyIncomeChanges,
  buildIncomePayload,
  type IncomeFormState,
  validateIncomeForm,
} from '@/lib/income-form';
import { installmentProgress } from '@/lib/installments';
import { type QuickEntryContext, readQuickEntry } from '@/lib/quick-entry';
import {
  expenseFormFromQuickEntry,
  incomeFormFromQuickEntry,
} from '@/lib/quick-entry-form';
import type { Card, Income, RecurringExpense } from '@/types/finance';

// Monday, 14 December 2026, noon in São Paulo.
const now = new Date('2026-12-14T15:00:00.000Z');

function card(id: string, name: string, extra: Partial<Card> = {}): Card {
  return { id, name, committed: 0, available: null, ...extra };
}
const nubank = card('c1', 'Nubank');
const inter = card('c2', 'Inter');

function expense(extra: Partial<RecurringExpense>): RecurringExpense {
  return {
    id: 'e',
    name: 'Netflix',
    amount: 10,
    category: 'assinatura',
    frequency: 'mensal',
    ...extra,
  };
}

function read(text: string, extra: Partial<QuickEntryContext> = {}) {
  return readQuickEntry(text, {
    now,
    cards: [nubank, inter],
    expenses: [],
    incomes: [],
    ...extra,
  });
}

/** Compact result: name | reais | date, for the tables below. */
function brief(text: string, extra: Partial<QuickEntryContext> = {}) {
  const entry = read(text, extra);
  assert.deepEqual(entry.issues, [], text);
  return [entry.name, entry.amountCents! / 100, entry.date];
}

function issues(text: string, extra: Partial<QuickEntryContext> = {}) {
  return read(text, extra).issues.map(({ field, missing }) =>
    missing ? `${field}?` : field,
  );
}

const TODAY = '2026-12-14';

test('the examples shown in the dialog are read whole', () => {
  assert.deepEqual(brief('mercado 45,90 ontem'), [
    'Mercado',
    45.9,
    '2026-12-13',
  ]);

  const uber = read('uber 18 no nubank');
  assert.deepEqual(
    [uber.name, uber.amountCents, uber.payment, uber.card?.id],
    ['Uber', 1800, 'card', 'c1'],
  );

  const netflix = read('netflix 44,90 todo mês dia 15');
  assert.deepEqual(
    [netflix.name, netflix.frequency, netflix.date, netflix.dayOfMonth],
    ['Netflix', 'mensal', '2026-12-15', 15],
  );

  const freela = read('recebi 850 do freela');
  assert.deepEqual(
    [freela.kind, freela.name, freela.amountCents, freela.typeKey],
    ['income', 'Freela', 85_000, 'freelance'],
  );

  const faxina = read('faxina 120 toda semana no pix');
  assert.deepEqual(
    [faxina.name, faxina.frequency, faxina.date, faxina.payment],
    ['Faxina', 'semanal', TODAY, 'pix'],
  );
});

test('amounts in every usual spelling', () => {
  const amounts: Array<[string, number]> = [
    ['pão 45,90', 45.9],
    ['pão 45.9', 45.9],
    ['pão 45,9', 45.9],
    ['pão 1.250,00', 1250],
    ['pão 1.250', 1250],
    ['pão 1250,5', 1250.5],
    ['pão R$ 18', 18],
    ['pão R$18,00', 18],
    ['pão r$ 18', 18],
    ['pão 18 reais', 18],
    ['pão 18reais', 18],
    ['pão 0,01', 0.01],
    ['18 pão', 18],
    ['pão 45,90, hoje', 45.9],
    ['pão 2 mil', 2000],
    ['pão 1,5 mil reais', 1500],
    ['pão 9.999.999.999,99', 9_999_999_999.99],
  ];
  for (const [text, value] of amounts) {
    assert.deepEqual(brief(text), ['Pão', value, TODAY], text);
  }
});

test('with two numbers, the one that looks like money wins', () => {
  assert.deepEqual(brief('99 23,50'), ['99', 23.5, TODAY]);
  assert.deepEqual(brief('99 23'), ['99', 23, TODAY]);
  assert.deepEqual(brief('99 pop 23'), ['99 pop', 23, TODAY]);
  assert.deepEqual(brief('posto 7 R$ 200'), ['Posto 7', 200, TODAY]);
  assert.deepEqual(brief('2 pizzas 80'), ['2 pizzas', 80, TODAY]);
  assert.deepEqual(brief('30 ovos 22'), ['30 ovos', 22, TODAY]);
  assert.deepEqual(brief('gasolina 100 20 litros'), [
    'Gasolina 20 litros',
    100,
    TODAY,
  ]);
  assert.deepEqual(brief('100 mercado 2 sacolas'), [
    'Mercado 2 sacolas',
    100,
    TODAY,
  ]);
  assert.deepEqual(brief('aluguel 1100 apto 12'), [
    'Aluguel apto 12',
    1100,
    TODAY,
  ]);
});

test('missing and refused amounts are told apart', () => {
  assert.deepEqual(issues('mercado'), ['amount?']);
  assert.deepEqual(issues('mercado r$'), ['amount?']);
  // Quantities are not the price.
  assert.deepEqual(issues('gasolina 20 litros'), ['amount?']);
  assert.deepEqual(issues('2 pizzas'), ['amount?']);
  assert.equal(read('mercado r$').name, 'Mercado');
  assert.deepEqual(issues('mercado 0'), ['amount']);
  assert.deepEqual(issues('mercado 0,00'), ['amount']);
  assert.deepEqual(issues('mercado 10.000.000.000,00'), ['amount']);
  assert.deepEqual(issues('mercado 99999999999999999999'), ['amount']);
  assert.deepEqual(issues('mercado 45,999'), ['amount']);
  assert.deepEqual(issues('mercado 1.25.00'), ['amount']);
  assert.deepEqual(issues('45,90'), ['name?']);
  assert.deepEqual(issues('   '), ['amount?', 'name?']);
});

test('one-off dates resolve to the latest day up to today', () => {
  const dates: Array<[string, string]> = [
    ['pão 5', TODAY],
    ['pão 5 hoje', TODAY],
    ['pão 5 ontem', '2026-12-13'],
    ['pão 5 anteontem', '2026-12-12'],
    ['pão 5 dia 7', '2026-12-07'],
    ['pão 5 no dia 14', TODAY],
    ['pão 5 dia 20', '2026-11-20'],
    ['pão 5 7/12', '2026-12-07'],
    ['pão 5 em 07/12', '2026-12-07'],
    ['pão 5 25/12/2025', '2025-12-25'],
    ['pão 5 7/12/2024', '2024-12-07'],
    ['pão 5 7/12/25', '2025-12-07'],
    ['pão 5 dia 7 de novembro', '2026-11-07'],
    ['pão 5 7 de março de 2025', '2025-03-07'],
    ['pão 5 segunda', '2026-12-07'],
    ['pão 5 na terça', '2026-12-08'],
    ['pão 5 sexta-feira', '2026-12-11'],
    ['pão 5 sexta feira', '2026-12-11'],
    ['pão 5 sábado passado', '2026-12-12'],
    ['pão 5 DOMINGO', '2026-12-13'],
    ['pão de ontem 5', '2026-12-13'],
  ];
  for (const [text, date] of dates) {
    assert.deepEqual(brief(text), ['Pão', 5, date], text);
  }
});

test('a date a year away is asked, another month is pointed out', () => {
  // On the 14th, "15/12" is tomorrow for some and a year ago for others.
  assert.deepEqual(issues('pão 5 25/12'), ['date']);
  assert.deepEqual(issues('luz 100 15/12'), ['date']);
  assert.match(read('pão 5 dia 20').notice ?? '', /novembro/);
  // November has no 31st: October would be a guess.
  assert.deepEqual(issues('pão 5 dia 31'), ['date']);
  assert.match(read('pão 5 dia 31').issues[0]!.message, /como 31\/10/);
  assert.equal(read('pão 5 dia 7').notice, null);
});

test('dates cross the month, the year and February', () => {
  const at = (iso: string) => ({ now: new Date(iso) });
  const newYear = at('2027-01-01T15:00:00.000Z');
  assert.deepEqual(brief('pão 5 ontem', newYear)[2], '2026-12-31');
  assert.deepEqual(brief('pão 5 dia 2', newYear)[2], '2026-12-02');
  assert.deepEqual(
    brief('pão 5 29/02', at('2028-03-14T15:00:00.000Z'))[2],
    '2028-02-29',
  );
  // 23:30 of the 14th in São Paulo is already the 15th in UTC.
  assert.deepEqual(
    brief('pão 5 hoje', at('2026-12-15T02:30:00.000Z'))[2],
    TODAY,
  );
});

test('dates that do not exist are refused, never moved', () => {
  for (const date of [
    '31/02',
    '31/02/2026',
    '29/02',
    '31/4',
    '7/13',
    '0/5',
    '7/0',
    'dia 32',
    'dia 0',
    '30 de fevereiro',
  ]) {
    const entry = read(`pão 5 ${date}`);
    assert.deepEqual(issues(`pão 5 ${date}`), ['date'], date);
    assert.equal(entry.date, null, date);
    assert.equal(entry.name, 'Pão', date);
  }
  assert.deepEqual(issues('pão 5 todo mês 31/02'), ['date']);
  assert.deepEqual(issues('pão 5 todo mês dia 32'), ['date']);
});

test('only a one-off expense is refused in the future', () => {
  assert.deepEqual(issues('pão 5 20/12/2026'), ['date']);
  assert.deepEqual(issues('pão 5 amanhã'), ['date']);
  assert.deepEqual(brief('recebi 5 do freela 20/12/2026')[2], '2026-12-20');
  assert.deepEqual(brief('pão 5 todo mês 20/12/2026')[2], '2026-12-20');
});

test('recurring items start where the full form would start them', () => {
  const starts: Array<[string, string, string, number]> = [
    ['luz 5 mensal', 'mensal', TODAY, 14],
    ['luz 5 por mês dia 7', 'mensal', '2026-12-07', 7],
    ['luz 5 todo dia 20', 'mensal', '2026-12-20', 20],
    ['luz 5 dia 15 de todo mês', 'mensal', '2026-12-15', 15],
    ['luz 5 todo mês 5/1', 'mensal', '2027-01-05', 5],
    ['luz 5 todo mês dia 31', 'mensal', '2026-12-31', 31],
    ['luz 5 semanal', 'semanal', TODAY, 14],
    ['luz 5 por semana dia 3', 'semanal', '2026-12-03', 3],
    ['luz 5 toda sexta', 'semanal', '2026-12-18', 18],
    ['luz 5 todas as segundas', 'semanal', TODAY, 14],
    ['luz 5 toda semana na terça', 'semanal', '2026-12-15', 15],
  ];
  for (const [text, frequency, date, day] of starts) {
    const entry = read(text);
    assert.deepEqual(entry.issues, [], text);
    assert.deepEqual(
      [entry.name, entry.frequency, entry.date, entry.dayOfMonth],
      ['Luz', frequency, date, day],
      text,
    );
  }
});

test('a recurring item never jumps a year at the turn of the month', () => {
  const january = { now: new Date('2027-01-01T15:00:00.000Z') };
  assert.equal(read('luz 5 todo mês ontem', january).date, '2027-01-31');
  assert.equal(read('luz 5 toda semana ontem', january).date, '2027-01-07');
  const newYearsEve = { now: new Date('2026-12-31T15:00:00.000Z') };
  assert.equal(read('luz 5 toda segunda', newYearsEve).date, '2027-01-04');
  // The start year cannot be written in the form, so it is not guessed.
  assert.deepEqual(issues('luz 5 todo mês 7/12/2025'), ['date']);
});

test('amounts written the way people speak', () => {
  const amounts: Array<[string, number]> = [
    ['pão 45 e 90', 45.9],
    ['pão 45 reais e 90 centavos', 45.9],
    ['pão 45 reais e 5 centavos', 45.05],
    ['pão 50 centavos', 0.5],
    ['pão 2 mil e 500', 2500],
    ['7 belo pão 3', 3],
  ];
  for (const [text, value] of amounts) {
    assert.equal(brief(text)[1], value, text);
  }
  assert.equal(read('bala 7 belo 3').name, 'Bala 7 belo');
});

test('words glued to a number are read apart', () => {
  assert.deepEqual(brief('mercado45,90'), ['Mercado', 45.9, TODAY]);
  assert.deepEqual(brief('mercado1.250,00 hj'), ['Mercado', 1250, TODAY]);
  assert.deepEqual(brief('mercado 45,90ontem'), [
    'Mercado',
    45.9,
    '2026-12-13',
  ]);
  assert.deepEqual(brief('pão 5 dia7'), ['Pão', 5, '2026-12-07']);
  const gym = read('academia 89,90/mês');
  assert.deepEqual(
    [gym.name, gym.amountCents, gym.frequency],
    ['Academia', 8990, 'mensal'],
  );
  // Part of the name, not money.
  assert.deepEqual(brief('coca 1,5l 9,90'), ['Coca 1,5l', 9.9, TODAY]);
  assert.deepEqual(brief('filtro i30 80'), ['Filtro i30', 80, TODAY]);
});

test('short month names count, installment numbers are not dates', () => {
  assert.deepEqual(brief('pão 5 dia 5 de nov'), ['Pão', 5, '2026-11-05']);
  assert.deepEqual(brief('tv parcela 3/11 100'), [
    'Tv parcela 3/11',
    100,
    TODAY,
  ]);
});

test('one word of the card name is only enough for a bank', () => {
  const cards = [card('m', 'Mercado Pago'), card('b', 'C6 Bank')];
  const market = read('compras no mercado 80', { cards });
  assert.deepEqual([market.name, market.card], ['Compras no mercado', null]);
  assert.deepEqual(issues('paguei 80 no mercado', { cards }), []);
  assert.equal(read('pão 5 no mercado pago', { cards }).card?.id, 'm');
  assert.equal(read('pão 5 no cartão mercado', { cards }).card?.id, 'm');
  assert.equal(read('pão 5 no c6', { cards }).card?.id, 'b');
});

test('debit or credit written after the card', () => {
  for (const text of [
    'pão 5 nubank débito',
    'pão 5 no nubank débito',
    'pão 5 no cartão de débito',
  ]) {
    const entry = read(text);
    assert.deepEqual([entry.name, entry.card], ['Pão', null], text);
    assert.deepEqual(entry.issues, [], text);
  }
  const credit = read('pão 5 nubank crédito');
  assert.deepEqual([credit.name, credit.card?.id], ['Pão', 'c1']);
});

test('a card not chosen yet is asked by the full form, never paid as PIX', () => {
  const cards = [nubank, inter];
  const form = expenseFormFromQuickEntry(read('pão 5 no cartão'), now);
  assert.equal(form.payMode, 'one_card');
  assert.match(
    validateExpenseForm(form, { cards, editing: false, now })!.message,
    /Selecione um cartão/,
  );
});

test('a card is found by its whole name only', () => {
  const paid = (text: string, cards = [nubank, inter]) => {
    const entry = read(text, { cards });
    assert.deepEqual(entry.issues, [], text);
    return [entry.name, entry.payment, entry.card?.id ?? null];
  };
  assert.deepEqual(paid('pão 5 nubank'), ['Pão', 'card', 'c1']);
  assert.deepEqual(paid('pão 5 no NUBANK'), ['Pão', 'card', 'c1']);
  assert.deepEqual(paid('pão 5 cartão inter'), ['Pão', 'card', 'c2']);
  assert.deepEqual(paid('pão 5 com o cartão do Inter'), ['Pão', 'card', 'c2']);
  assert.deepEqual(paid('pão 5 no crédito do nubank'), ['Pão', 'card', 'c1']);
  assert.deepEqual(paid('internet 99,90'), ['Internet', 'unspecified', null]);
  assert.deepEqual(paid('jogo do inter 80'), [
    'Jogo do inter',
    'unspecified',
    null,
  ]);
  assert.deepEqual(paid('nubank 50'), ['Nubank', 'unspecified', null]);
  assert.deepEqual(paid('pão 5'), ['Pão', 'unspecified', null]);

  const itau = card('i', 'Itaú');
  assert.deepEqual(paid('pão 5 no itau', [itau]), ['Pão', 'card', 'i']);
  assert.deepEqual(paid('pão 5 no Itaú,', [itau]), ['Pão', 'card', 'i']);

  const gold = card('g', 'Cartão Nubank Ultravioleta');
  assert.deepEqual(paid('pão 5 no nubank ultravioleta', [nubank, gold]), [
    'Pão',
    'card',
    'g',
  ]);
  assert.deepEqual(paid('pão 5 no nubank', [gold]), ['Pão', 'card', 'g']);
  const visa = card('v', 'Visa 1234');
  assert.deepEqual(paid('pão 5 visa 1234', [visa]), ['Pão', 'card', 'v']);
});

test('pix, debit and cash are never charged to a card', () => {
  for (const [text, payment] of [
    ['pão 5 pix', 'pix'],
    ['pão 5 no pix', 'pix'],
    ['pix pão 5', 'pix'],
    ['pão 5 pix nubank', 'pix'],
    ['pão 5 no débito', 'unspecified'],
    ['pão 5 no débito do nubank', 'unspecified'],
    ['pão 5 em dinheiro', 'unspecified'],
  ] as const) {
    const entry = read(text);
    assert.deepEqual(
      [entry.name, entry.payment, entry.card, entry.issues],
      ['Pão', payment, null, []],
      text,
    );
  }
});

test('a card that cannot be used is an issue, not a silent PIX', () => {
  const old = card('o', 'Nubank', { expired: true });
  assert.deepEqual(issues('pão 5 no nubank', { cards: [old] }), ['payment']);
  assert.deepEqual(issues('pão 5 no cartão'), ['payment']);
  assert.deepEqual(issues('pão 5 no cartão', { cards: [] }), ['payment']);
  assert.equal(read('pão 5 no cartão', { cards: [inter] }).card?.id, 'c2');
  // Bought, not paid with.
  assert.deepEqual(brief('recarga no cartão de ônibus 50'), [
    'Recarga no cartão de ônibus',
    50,
    TODAY,
  ]);
});

test('income verbs', () => {
  for (const verb of ['recebi', 'Ganhei', 'entrou', 'CAIU']) {
    const entry = read(`${verb} 50 da Ana`);
    assert.deepEqual(
      [entry.kind, entry.name, entry.issues],
      ['income', 'Ana', []],
      verb,
    );
  }
  for (const verb of ['gastei', 'paguei', 'Comprei']) {
    const entry = read(`${verb} 50 no mercado`);
    assert.deepEqual([entry.kind, entry.name], ['expense', 'Mercado'], verb);
  }
  const bank = read('recebi 850 no nubank');
  assert.deepEqual([bank.name, bank.card, bank.issues], ['Nubank', null, []]);
});

test('the name keeps the way it was written', () => {
  assert.equal(read('iPhone da Ana 5000').name, 'IPhone da Ana');
  assert.equal(read('almoço 30 com João').name, 'Almoço com João');
  assert.equal(read('almoço, 30, ontem').name, 'Almoço');
  assert.equal(read('O Boticário 50').name, 'O Boticário');
  assert.equal(read('segunda via do RG 30').name, 'Segunda via do RG');
  assert.equal(read('Dr. Silva 200').name, 'Dr. Silva');
  assert.equal(read('água 5').name, 'Água');
  assert.equal(read(`${'a'.repeat(120)} 5`).name.length, 100);
});

test('category comes from the latest expense with the same name', () => {
  const expenses = [
    expense({ category: 'divida', createdAt: '2026-01-01T12:00:00.000Z' }),
    expense({ category: 'assinatura', createdAt: '2026-06-01T12:00:00.000Z' }),
    expense({
      name: 'Mercado',
      category: 'outro',
      customTagId: 't1',
      customTag: { id: 't1', name: 'Comida', color: '#fff' },
    }),
    expense({ name: 'Viagem', category: 'cofrinho' }),
    expense({ name: 'Luz', category: 'divida', isInvoice: true }),
  ];
  const type = (text: string) => read(text, { expenses }).typeKey;
  assert.equal(type('NETFLÍX 44,90'), 'assinatura');
  assert.equal(type('mercado 50'), 'tag:t1');
  assert.equal(read('mercado 50', { expenses }).tagName, 'Comida');
  assert.equal(type('viagem 50'), 'outro');
  assert.equal(type('luz 50'), 'outro');
  assert.equal(type('novidade 50'), 'outro');
});

test('income type is copied, but never the salary kept in the profile', () => {
  const incomes: Income[] = [
    {
      id: 's',
      name: 'Salário',
      amount: 1,
      type: 'salario',
      frequency: 'mensal',
    },
    { id: 'b', name: 'Bico', amount: 1, type: 'freelance', frequency: 'unica' },
  ];
  assert.equal(read('recebi 5 do bico', { incomes }).typeKey, 'freelance');
  assert.equal(read('recebi 5 salario', { incomes }).typeKey, 'outro');
});

function expensePayload(text: string, cards = [nubank, inter]) {
  const form = expenseFormFromQuickEntry(read(text, { cards }), now);
  assert.equal(
    validateExpenseForm(form, { cards, editing: false, now }),
    null,
    text,
  );
  return buildExpensePayload(form, { now });
}

test('expense payloads are the ones of the full form', () => {
  assert.deepEqual(expensePayload('mercado 1.250,90 ontem no nubank'), {
    name: 'Mercado',
    amount: 1250.9,
    category: 'outro',
    frequency: 'unica',
    date: '2026-12-13',
    cardId: 'c1',
    dueDay: null,
    startsAt: null,
    endsAt: null,
    notes: null,
    customTagId: null,
    splits: [{ kind: 'card', cardId: 'c1', percent: 100 }],
  });
  const monthly = expensePayload('netflix 44,90 todo mês dia 5/1');
  assert.deepEqual(
    [monthly.frequency, monthly.dueDay, monthly.startsAt, monthly.date],
    ['mensal', 5, '2027-01-05', undefined],
  );
  assert.equal(expensePayload('x 9999999999,99').amount, 9_999_999_999.99);
});

test('the date shown is always the date saved', () => {
  for (const text of [
    'luz 5 mensal',
    'luz 5 todo mês dia 31',
    'luz 5 todo mês 28/2',
    'luz 5 toda sexta',
    'luz 5 semanal dia 3',
  ]) {
    assert.equal(expensePayload(text).startsAt, read(text).date, text);
  }
});

test('the card limit of the full form applies', () => {
  const cards = [card('c1', 'Nubank', { limit: 100, available: 100 })];
  const problem = (text: string) =>
    validateExpenseForm(expenseFormFromQuickEntry(read(text, { cards }), now), {
      cards,
      editing: false,
      now,
    });
  assert.equal(problem('tv 100 no nubank'), null);
  assert.match(problem('tv 100,01 no nubank')!.message, /Limite insuficiente/);
  assert.match(problem('tv 30 toda semana no nubank')!.message, /Limite/);
});

test('unfinished sentences leave the full form blank where needed', () => {
  const form = expenseFormFromQuickEntry(read('mercado 31/02'), now);
  assert.deepEqual(
    [form.name, form.amount, form.occurredAt, form.frequency],
    ['Mercado', '', '', 'unica'],
  );
  const monthly = expenseFormFromQuickEntry(read('luz todo mês dia 32'), now);
  assert.deepEqual([monthly.dueDay, monthly.dueMonth], ['', '12']);
});

test('income payloads are the ones of the full form', () => {
  const form = incomeFormFromQuickEntry(
    read('recebi 850 do freela ontem'),
    now,
  );
  assert.equal(validateIncomeForm(form, { now }), null);
  const payload = buildIncomePayload(form, { now });
  assert.deepEqual(
    [payload.name, payload.amount, payload.type, payload.date],
    ['Freela', 850, 'freelance', '2026-12-13'],
  );
  const monthly = buildIncomePayload(
    incomeFormFromQuickEntry(read('recebo 500 de aluguel todo mês dia 5'), now),
    { now },
  );
  assert.deepEqual(
    [monthly.name, monthly.receiveDay, monthly.startsAt, monthly.date],
    ['Aluguel', 5, '2026-12-05', null],
  );
});

test('installments become a monthly expense that ends', () => {
  const parts = (text: string) => {
    const entry = read(text);
    assert.deepEqual(entry.issues, [], text);
    return [
      entry.name,
      entry.amountCents! / 100,
      entry.installments,
      entry.date,
      entry.endsOn,
    ];
  };
  const tv = ['Tv', 100, 12, TODAY, '2027-11-14'];
  for (const text of [
    'tv 12x de 100',
    'tv 12x 100',
    'tv 12 x de R$ 100',
    'tv 12 vezes de 100',
    'tv 1200 em 12x',
    'tv 1.200,00 em 12 vezes',
    'tv 1200 em 12x de 100',
    'tv parcelado em 12x de 100 sem juros',
    'parcelei a tv em 12x de 100 no nubank',
  ]) {
    assert.deepEqual(parts(text), tv, text);
  }
  assert.deepEqual(parts('geladeira 10x de 189,90 dia 31'), [
    'Geladeira',
    189.9,
    10,
    '2026-12-31',
    '2027-09-30',
  ]);
  assert.deepEqual(parts('sofá 100 em 3x'), [
    'Sofá',
    33.33,
    3,
    TODAY,
    '2027-02-14',
  ]);

  const entry = read('tv 12x de 100 no nubank');
  assert.deepEqual(
    [entry.typeKey, entry.frequency, entry.card?.id],
    ['parcela', 'mensal', 'c1'],
  );
  const form = expenseFormFromQuickEntry(entry, now);
  assert.equal(
    validateExpenseForm(form, { cards: [nubank], editing: false, now }),
    null,
  );
  const payload = buildExpensePayload(form, { now });
  assert.deepEqual(
    [payload.startsAt, payload.endsAt, payload.dueDay, payload.category],
    [TODAY, '2027-11-14', 14, 'parcela'],
  );
  const progress = installmentProgress(
    expense({ ...payload, dueDay: 14 } as Partial<RecurringExpense>),
    now,
  );
  assert.deepEqual([progress?.paid, progress?.total], [1, 12]);
});

test('what only looks like installments is not split', () => {
  assert.deepEqual(brief('2x pizza 80'), ['2x pizza', 80, TODAY]);
  assert.equal(read('2x pizza 80').installments, null);
  const once = read('tv 1x de 100');
  assert.deepEqual([once.frequency, once.amountCents], ['unica', 10_000]);
  // 100 could be the total or each one: ask instead of guessing.
  assert.deepEqual(issues('tv 100 12x'), ['amount']);
});

test('a salary typed by hand warns about the one in the profile', () => {
  const incomes = [
    { id: 's', name: 'Salário', type: 'salario', amount: 4200 } as Income,
  ];
  assert.match(read('recebi salário 4200', { incomes }).notice ?? '', /Perfil/);
  assert.equal(read('recebi salário 4200').notice, null);
  assert.equal(read('recebi 50 da Ana', { incomes }).notice, null);
});

/** sign name | reais | times | date | payment */
function line(text: string) {
  const entry = read(text);
  const times =
    entry.installments != null
      ? `${entry.installments}x`
      : entry.frequency === 'unica'
        ? '1'
        : entry.frequency;
  return [
    `${entry.kind === 'income' ? '+' : '-'} ${entry.name}`,
    entry.amountCents! / 100,
    times,
    [entry.date, entry.endsOn].filter(Boolean).join('..'),
    entry.card?.name ?? (entry.payment === 'pix' ? 'pix' : '-'),
  ].join(' | ');
}

test('real sentences, whole', () => {
  const sentences: Array<[string, string]> = [
    ['corrida da 99 23 no pix', '- Corrida da 99 | 23 | 1 | 2026-12-14 | pix'],
    ['paguei 200 de luz dia 10', '- Luz | 200 | 1 | 2026-12-10 | -'],
    [
      'comprei um tênis 42 por 300 no inter',
      '- Tênis 42 | 300 | 1 | 2026-12-14 | Inter',
    ],
    ['cinema 40 sexta à noite', '- Cinema | 40 | 1 | 2026-12-11 | -'],
    ['jantar 80 antes de ontem', '- Jantar | 80 | 1 | 2026-12-12 | -'],
    ['gasolina 200 há 3 dias', '- Gasolina | 200 | 1 | 2026-12-11 | -'],
    [
      'gasolina 200 dia 5 do mês passado',
      '- Gasolina | 200 | 1 | 2026-11-05 | -',
    ],
    ['boleto 200 venceu dia 10', '- Boleto | 200 | 1 | 2026-12-10 | -'],
    [
      'aluguel de janeiro 1200',
      '- Aluguel de janeiro | 1200 | 1 | 2026-12-14 | -',
    ],
    ['iptu janeiro 200', '- Iptu janeiro | 200 | 1 | 2026-12-14 | -'],
    ['mercado 45,90 às 18h', '- Mercado | 45.9 | 1 | 2026-12-14 | -'],
    ['estacionamento 2h 20', '- Estacionamento 2h | 20 | 1 | 2026-12-14 | -'],
    [
      'geladeira em 12x sem juros de 199,90 no nubank',
      '- Geladeira | 199.9 | 12x | 2026-12-14..2027-11-14 | Nubank',
    ],
    [
      'tv em 10x no nubank de 150',
      '- Tv | 150 | 10x | 2026-12-14..2027-09-14 | Nubank',
    ],
    [
      'tv em 10x no cartão nubank de 150',
      '- Tv | 150 | 10x | 2026-12-14..2027-09-14 | Nubank',
    ],
    [
      'tv 10x no nubank 150',
      '- Tv | 150 | 10x | 2026-12-14..2027-09-14 | Nubank',
    ],
    [
      'tv em 12x sem juros de 199,90',
      '- Tv | 199.9 | 12x | 2026-12-14..2027-11-14 | -',
    ],
    [
      'geladeira 12 parcelas de 199,90',
      '- Geladeira | 199.9 | 12x | 2026-12-14..2027-11-14 | -',
    ],
    [
      'geladeira 2400 em 12 parcelas',
      '- Geladeira | 200 | 12x | 2026-12-14..2027-11-14 | -',
    ],
    [
      'parcelei a tv em 10 parcelas de 150',
      '- Tv | 150 | 10x | 2026-12-14..2027-09-14 | -',
    ],
    [
      'fogão 12 prestações de 100',
      '- Fogão | 100 | 12x | 2026-12-14..2027-11-14 | -',
    ],
    [
      'fogão doze vezes de 100',
      '- Fogão | 100 | 12x | 2026-12-14..2027-11-14 | -',
    ],
    [
      'sofá em três vezes de 200',
      '- Sofá | 200 | 3x | 2026-12-14..2027-02-14 | -',
    ],
    ['fogão 12x89,90', '- Fogão | 89.9 | 12x | 2026-12-14..2027-11-14 | -'],
    [
      'fogão 12x de R$89,90/mês',
      '- Fogão | 89.9 | 12x | 2026-12-14..2027-11-14 | -',
    ],
    ['tv 1200 em 12 meses', '- Tv | 100 | 12x | 2026-12-14..2027-11-14 | -'],
    ['tv 1200 dividido em 12', '- Tv | 100 | 12x | 2026-12-14..2027-11-14 | -'],
    [
      'parcelei 1200 da tv em 12',
      '- Tv | 100 | 12x | 2026-12-14..2027-11-14 | -',
    ],
    ['tv 1200 em até 12x', '- Tv | 100 | 12x | 2026-12-14..2027-11-14 | -'],
    ['tv 3 mil em 12x', '- Tv | 250 | 12x | 2026-12-14..2027-11-14 | -'],
    [
      'comprei uma tv de 1200 reais em 12x',
      '- Tv | 100 | 12x | 2026-12-14..2027-11-14 | -',
    ],
    [
      'celular 2400 no nubank em 12x',
      '- Celular | 200 | 12x | 2026-12-14..2027-11-14 | Nubank',
    ],
    [
      'iphone 15 em 12x de 400',
      '- Iphone 15 | 400 | 12x | 2026-12-14..2027-11-14 | -',
    ],
    [
      'sofá 1000 em 10x de 110 com juros',
      '- Sofá | 110 | 10x | 2026-12-14..2027-09-14 | -',
    ],
    ['tv 12x 100 total 1200', '- Tv | 100 | 12x | 2026-12-14..2027-11-14 | -'],
    [
      'sofá 10x de 99,90 cada parcela',
      '- Sofá | 99.9 | 10x | 2026-12-14..2027-09-14 | -',
    ],
    [
      'sofá 99,90 cada em 10x',
      '- Sofá | 99.9 | 10x | 2026-12-14..2027-09-14 | -',
    ],
    ['tv 100 por mês em 12x', '- Tv | 100 | 12x | 2026-12-14..2027-11-14 | -'],
    [
      'academia 90 todo mês por 6 meses',
      '- Academia | 90 | 6x | 2026-12-14..2027-05-14 | -',
    ],
    [
      'ipva 3x de 450,33 dia 10',
      '- Ipva | 450.33 | 3x | 2026-12-10..2027-02-10 | -',
    ],
    ['curso 1x de 300', '- Curso | 300 | 1 | 2026-12-14 | -'],
    ['curso 300 à vista no pix', '- Curso | 300 | 1 | 2026-12-14 | pix'],
    [
      'tv parcela 3 de 12 100',
      '- Tv parcela 3 de 12 | 100 | 1 | 2026-12-14 | -',
    ],
    [
      'sofá 10x de 100 a partir de janeiro',
      '- Sofá | 100 | 10x | 2027-01-14..2027-10-14 | -',
    ],
    [
      'iptu 1200 em 10x a partir de fevereiro',
      '- Iptu | 120 | 10x | 2027-02-14..2027-11-14 | -',
    ],
    [
      'sofá 10x de 100 mês que vem',
      '- Sofá | 100 | 10x | 2027-01-14..2027-10-14 | -',
    ],
    [
      'sofá 10x de 100 começando dia 10/01',
      '- Sofá | 100 | 10x | 2027-01-10..2027-10-10 | -',
    ],
    [
      'sofá 10x de 100 começando em fevereiro',
      '- Sofá | 100 | 10x | 2027-02-14..2027-11-14 | -',
    ],
    [
      'sofá 10x de 100, primeira parcela em janeiro',
      '- Sofá | 100 | 10x | 2027-01-14..2027-10-14 | -',
    ],
    [
      'sofá 10x de 100 dia 5 do mês que vem',
      '- Sofá | 100 | 10x | 2027-01-05..2027-10-05 | -',
    ],
    [
      'netflix 55,90 mensal a partir de janeiro',
      '- Netflix | 55.9 | mensal | 2027-01-14 | -',
    ],
    [
      'netflix 55,90 todo mês dia 5 a partir de janeiro',
      '- Netflix | 55.9 | mensal | 2027-01-05 | -',
    ],
    [
      'sofá 10x de 100 a partir de 10/06/2027',
      '- Sofá | 100 | 10x | 2027-06-10..2028-03-10 | -',
    ],
    [
      'aluguel 1200 dia 5 de cada mês',
      '- Aluguel | 1200 | mensal | 2026-12-05 | -',
    ],
    ['diarista 150 toda sexta', '- Diarista | 150 | semanal | 2026-12-18 | -'],
    [
      'academia 89,90/mês no inter',
      '- Academia | 89.9 | mensal | 2026-12-14 | Inter',
    ],
    ['vendi a bicicleta por 300', '+ Bicicleta | 300 | 1 | 2026-12-14 | -'],
    ['vendi o sofá ontem por 450 no pix', '+ Sofá | 450 | 1 | 2026-12-13 | -'],
    ['vou receber 500 do freela dia 20', '+ Freela | 500 | 1 | 2026-12-20 | -'],
    ['recebo 1000 dia 20 do aluguel', '+ Aluguel | 1000 | 1 | 2026-12-20 | -'],
    ['recebo 500 sexta da Ana', '+ Ana | 500 | 1 | 2026-12-18 | -'],
    ['recebo 5000 de salário dia 5', '+ Salário | 5000 | 1 | 2027-01-05 | -'],
    [
      'recebo 500 de aluguel todo mês dia 5',
      '+ Aluguel | 500 | mensal | 2026-12-05 | -',
    ],
    ['vou receber 300 da Ana amanhã', '+ Ana | 300 | 1 | 2026-12-15 | -'],
    ['vão me pagar 300 do site dia 20', '+ Site | 300 | 1 | 2026-12-20 | -'],
    [
      'vai cair 13º salário 4000 dia 20',
      '+ 13º salário | 4000 | 1 | 2026-12-20 | -',
    ],
    ['me pagaram 200 do conserto', '+ Conserto | 200 | 1 | 2026-12-14 | -'],
    ['João me pagou 50', '+ João | 50 | 1 | 2026-12-14 | -'],
    ['me devolveram 50 do Uber', '+ Uber | 50 | 1 | 2026-12-14 | -'],
    ['devolveram 35 da loja ontem', '+ Loja | 35 | 1 | 2026-12-13 | -'],
    ['depositaram 700 da comissão', '+ Comissão | 700 | 1 | 2026-12-14 | -'],
    ['a mãe me deu 100', '+ A mãe | 100 | 1 | 2026-12-14 | -'],
    ['salário 5000', '+ Salário | 5000 | 1 | 2026-12-14 | -'],
    ['salário caiu 5000 dia 5', '+ Salário | 5000 | 1 | 2026-12-05 | -'],
    ['freela 850', '+ Freela | 850 | 1 | 2026-12-14 | -'],
    [
      'freelance do site 1.200 ontem',
      '+ Freelance do site | 1200 | 1 | 2026-12-13 | -',
    ],
    ['fiz um freela de 500', '+ Freela | 500 | 1 | 2026-12-14 | -'],
    [
      'reembolso do plano 120',
      '+ Reembolso do plano | 120 | 1 | 2026-12-14 | -',
    ],
    ['estorno 50 da Shein', '+ Estorno da Shein | 50 | 1 | 2026-12-14 | -'],
    ['recebi pix de 50 da maria', '+ Maria | 50 | 1 | 2026-12-14 | -'],
    [
      'recebi 3x de 100 do João',
      '+ João | 100 | 3x | 2026-12-14..2027-02-14 | -',
    ],
    ['paguei o freela 500', '- Freela | 500 | 1 | 2026-12-14 | -'],
    [
      'paguei salário da diarista 300',
      '- Salário da diarista | 300 | 1 | 2026-12-14 | -',
    ],
    ['devolvi 50 pro João', '- João | 50 | 1 | 2026-12-14 | -'],
    ['transferi 200 pra mãe', '- Mãe | 200 | 1 | 2026-12-14 | -'],
    ['emprestei 100 pro Pedro', '- Pedro | 100 | 1 | 2026-12-14 | -'],
    ['pix pra maria 50', '- Maria | 50 | 1 | 2026-12-14 | pix'],
    [
      'almoço que paguei pro João 30',
      '- Almoço pro João | 30 | 1 | 2026-12-14 | -',
    ],
    ['500 g de queijo 12', '- 500 g de queijo | 12 | 1 | 2026-12-14 | -'],
    ['carne 1,5 kg 60', '- Carne 1,5 kg | 60 | 1 | 2026-12-14 | -'],
    [
      'gasolina 30,5 litros 180',
      '- Gasolina 30,5 litros | 180 | 1 | 2026-12-14 | -',
    ],
    ['gasolina gol 1.0 200', '- Gasolina gol 1.0 | 200 | 1 | 2026-12-14 | -'],
    ['vinho 750ml 60', '- Vinho 750ml | 60 | 1 | 2026-12-14 | -'],
    ['almoço 25.5', '- Almoço | 25.5 | 1 | 2026-12-14 | -'],
    ['ipva 2026 1350', '- Ipva 2026 | 1350 | 1 | 2026-12-14 | -'],
    ['aluguel apto 1201 900', '- Aluguel apto 1201 | 900 | 1 | 2026-12-14 | -'],
    [
      'tv 55 polegadas 2500 no nubank',
      '- Tv 55 polegadas | 2500 | 1 | 2026-12-14 | Nubank',
    ],
    ['mercado 50 débito', '- Mercado | 50 | 1 | 2026-12-14 | -'],
    ['luz 200 no boleto', '- Luz | 200 | 1 | 2026-12-14 | -'],
    [
      'paguei o boleto da escola 800',
      '- Boleto da escola | 800 | 1 | 2026-12-14 | -',
    ],
    ['fatura nubank 800', '- Fatura nubank | 800 | 1 | 2026-12-14 | -'],
  ];
  for (const [text, expected] of sentences) {
    assert.deepEqual(issues(text), [], text);
    assert.equal(line(text), expected, text);
  }
});

test('sentences with two meanings are asked, never guessed', () => {
  const sentences = {
    date: [
      'gasolina 200 mês passado',
      'gasolina 200 semana passada',
      'hotel 500 fim de semana',
      'boleto 200 vence dia 20',
      'luz 200 vencimento 20/12',
      'cinema 40 sexta que vem',
      'viagem 900 mês que vem',
      'vou pagar 200 de luz',
      'tenho que pagar 300 do dentista dia 22',
      'netflix 55,90 a partir de janeiro',
      'geladeira 10x de 200 dia 10/11',
      'geladeira 10x de 200 desde 10/08',
      'geladeira 10x de 200 10/11/2026',
      'netflix 44,90 todo mês desde 10/08',
      'recebo 800 de aluguel todo mês desde 05/03',
      'sofá 10x de 100 a partir de junho',
      'sofá 10x de 100 mês passado',
      'academia 90 todo mês até junho',
      'aluguel 1200 todo 5º dia útil',
      'vou receber 500 do freela',
      'recebo 800 de aluguel',
      'recebo 800 de aluguel todo mês',
      'recebi 500 do freela mês passado',
      'aula de segunda e quarta 100',
      '1/2 pizza 30',
    ],
    amount: [
      'tv 1200 no nubank 12x',
      'comprei tv por 1200 reais, 12x',
      'tv 1200 ontem 12x',
      'academia 90 por 6 meses',
      'sofá 10 de 99,90',
      'tv 1200 em 12',
      'parcelei a tv 1200 no nubank',
      'sofá 1000 em 10x com juros',
      'sofá entrada 200 + 10x de 100',
      'coca 2x 8,50',
      'iphone 15 em 12x',
      'tv 0x de 100',
      'tv 3000 em 12x de 100',
      'dividi 80 com a Ana',
      'jantar 80 dividido por 2',
      '3 camisas 50 cada',
      '2 ingressos de 60',
      'passagem 4,40 x 2',
      'mercado 100 + 50',
      'padaria 12,50 e 8',
      'almoço 30 e café 8',
      'mercado 45 90',
      'mercado R$ 45, 90',
      'mercado 100,00 50,00',
      'mercado cem reais',
      'gasolina 5,89 200',
    ],
    frequency: [
      'sofá 10x de 50 toda semana',
      'seguro 1200 todo ano',
      'aula 80 2x por semana',
      'remédio 60 a cada 15 dias',
      'faxina 150 quinzenal',
    ],
    kind: [
      'salário da diarista 300',
      'João pagou 50',
      'pix da maria 50',
      'transferência 200',
      'mesada 100',
      'frete da bicicleta que vendi 40',
      'recebi o salário e paguei a luz 200',
      'ainda não recebi 500 do João',
      'João me deve 50',
      'recebi a conta de luz 200',
      'devolvi a camisa 80',
      'peguei 100 emprestado do Pedro',
    ],
    payment: [
      'tv 1000 no cartão itaú',
      'pão 5 no cartão da minha mãe',
      'tv 100 no nubank e no inter',
    ],
  };
  for (const [field, texts] of Object.entries(sentences)) {
    for (const text of texts) assert.deepEqual(issues(text), [field], text);
  }
});

test('numbers in names, slang and loose dates are read whole', () => {
  const sentences: Array<[string, string]> = [
    ['paguei 45 no 99', '- 99 | 45 | 1 | 2026-12-14 | -'],
    [
      'iptu 2027 em 10x de 120',
      '- Iptu 2027 | 120 | 10x | 2026-12-14..2027-09-14 | -',
    ],
    [
      'camisa da copa 2026 3x de 116,66',
      '- Camisa da copa 2026 | 116.66 | 3x | 2026-12-14..2027-02-14 | -',
    ],
    [
      'internet 500 mega 99,90 todo mês dia 10',
      '- Internet 500 mega | 99.9 | mensal | 2026-12-10 | -',
    ],
    ['condomínio ap 302 650', '- Condomínio ap 302 | 650 | 1 | 2026-12-14 | -'],
    ['corrida 10 km 80', '- Corrida 10 km | 80 | 1 | 2026-12-14 | -'],
    [
      'carro 900 parcela 3/12',
      '- Carro parcela 3/12 | 900 | 1 | 2026-12-14 | -',
    ],
    [
      'academia 120 mensalidade',
      '- Academia mensalidade | 120 | 1 | 2026-12-14 | -',
    ],
    [
      'sofá em 5 pagamentos de 200',
      '- Sofá | 200 | 5x | 2026-12-14..2027-04-14 | -',
    ],
    [
      'tênis 42 5x de 39,90',
      '- Tênis 42 | 39.9 | 5x | 2026-12-14..2027-04-14 | -',
    ],
    ['xbox 360 500 reais', '- Xbox 360 | 500 | 1 | 2026-12-14 | -'],
    ['xbox 360 por 90', '- Xbox 360 | 90 | 1 | 2026-12-14 | -'],
    ['livro 1984 R$ 35', '- Livro 1984 | 35 | 1 | 2026-12-14 | -'],
    [
      'capa iphone 15 silicone 45,90',
      '- Capa iphone 15 silicone | 45.9 | 1 | 2026-12-14 | -',
    ],
    [
      'iphone 15 pro 5000 no nubank',
      '- Iphone 15 pro | 5000 | 1 | 2026-12-14 | Nubank',
    ],
    ['foto 3x4 20', '- Foto 3x4 | 20 | 1 | 2026-12-14 | -'],
    ['pastel 10 pila', '- Pastel | 10 | 1 | 2026-12-14 | -'],
    ['padaria rs 12', '- Padaria | 12 | 1 | 2026-12-14 | -'],
    ['academia 100 p/mês', '- Academia | 100 | mensal | 2026-12-14 | -'],
    ['mercado 45,90 2026-12-10', '- Mercado | 45.9 | 1 | 2026-12-10 | -'],
    ['mercado 45,90 5-11', '- Mercado | 45.9 | 1 | 2026-11-05 | -'],
    ['mercado 45,90 dia 10 do 11', '- Mercado | 45.9 | 1 | 2026-11-10 | -'],
    ['mercado 45,90 dia 5 passado', '- Mercado | 45.9 | 1 | 2026-12-05 | -'],
    [
      'brinquedo 10-12 anos 40',
      '- Brinquedo 10-12 anos | 40 | 1 | 2026-12-14 | -',
    ],
    ['fiz um pix de 50 pra Ana', '- Ana | 50 | 1 | 2026-12-14 | pix'],
    ['fiz a unha 50', '- Unha | 50 | 1 | 2026-12-14 | -'],
    ['fiz um bico 150', '+ Bico | 150 | 1 | 2026-12-14 | -'],
    ['Ana me mandou um pix de 50', '+ Ana | 50 | 1 | 2026-12-14 | -'],
    ['Ana me paga 50 todo mês dia 10', '+ Ana | 50 | mensal | 2026-12-10 | -'],
    ['cai 1200 do aluguel dia 5', '+ Aluguel | 1200 | 1 | 2027-01-05 | -'],
    ['diária recebida 150', '+ Diária | 150 | 1 | 2026-12-14 | -'],
    ['passei 87 no mercado', '- Mercado | 87 | 1 | 2026-12-14 | -'],
    [
      'comprei mercadoria pra vender 100',
      '- Mercadoria pra vender | 100 | 1 | 2026-12-14 | -',
    ],
    [
      'faltam 5 parcelas de 200 do sofá',
      '- Sofá | 200 | 5x | 2026-12-14..2027-04-14 | -',
    ],
    [
      'curso 12x de 300, a primeira dia 10/01',
      '- Curso | 300 | 12x | 2027-01-10..2027-12-10 | -',
    ],
    [
      'jogo Inter x Grêmio 80',
      '- Jogo Inter x Grêmio | 80 | 1 | 2026-12-14 | -',
    ],
    ['presente pro Inter 40', '- Presente pro Inter | 40 | 1 | 2026-12-14 | -'],
    ['férias na praia 3000', '- Férias na praia | 3000 | 1 | 2026-12-14 | -'],
  ];
  for (const [text, expected] of sentences) {
    assert.deepEqual(issues(text), [], text);
    assert.equal(line(text), expected, text);
  }
});

test('sums left to do and loose words are asked too', () => {
  const sentences = {
    amount: [
      'tv em 10x 2500',
      'sofá 100 + 5x de 200',
      'sofá 100 mais 5x de 200',
      'geladeira 1 + 5x de 300',
      'sofá 5x de 50 frete 20',
      'jantar 180 rachado em 3',
      'rachei o jantar 180 com a Ana',
      'mercado 200 metade no pix metade no nubank',
      'tênis 200 com 20% de desconto',
      'jantar 120 com 10%',
      'pizza 40 entrega 8',
      'mercado 45 farmácia 20',
      'mercado 20 farmácia 45',
      'mercado 45,90 farmácia 20',
      'mercado 42 5',
      'tênis 42 por 5',
      '3x pizza de 40',
    ],
    kind: [
      'Ana mandou 50',
      'chegou pix de 50',
      'mandaram 50 no pix',
      'Fulano fez um pix de 50',
      'férias 3000',
      'bico 150',
      'vale 500',
      'recebi a encomenda 90',
      'cobrar João 50',
      'pagamento do cliente 300',
    ],
    date: [
      'mercado 45,90 dia dez',
      'mercado 45,90 dia vinte e cinco',
      'sofá 10x de 100 janeiro',
    ],
  };
  for (const [field, texts] of Object.entries(sentences)) {
    for (const text of texts) assert.deepEqual(issues(text), [field], text);
  }
});

test('the question says how to write it', () => {
  const messages: Array<[string, RegExp]> = [
    ['tv 1200 no nubank 12x', /"12x de 1200" ou "1200 em 12x"/],
    ['academia 89,90 em 12x', /"12x de 89,90" ou "12x de 7,49"/],
    ['pix da maria 50', /"recebi" ou "paguei"/],
    ['geladeira 10x de 200 dia 10/11', /10\/11\/2026 ou 10\/11\/2027/],
    ['geladeira 10x de 200 10/11/2026', /mês passado.*que faltam/],
    ['gasolina 200 mês passado', /como 10\/11/],
    ['netflix 55,90 a partir de janeiro', /"todo mês"/],
    ['vou pagar 200 de luz dia 20', /no futuro/],
    ['vou receber 500 do freela', /"dia 20"/],
    ['geladeira 1 + 5x de 300', /^Escreva "6x de 300"$/],
    ['sofá 100 + 5x de 200', /entrada e as parcelas/],
    ['mercado 45 farmácia 20', /"R\$ 45"/],
    ['sofá 10x de 100 janeiro', /"a partir de janeiro"/],
  ];
  for (const [text, message] of messages) {
    assert.match(read(text).issues[0]!.message, message, text);
  }
});

test('money still to come is never dated before today', () => {
  for (const text of [
    'recebo 1000 dia 20 do aluguel',
    'vou receber 500 do freela dia 10',
    'recebo 500 segunda da Ana',
    'recebo 300 dia 5 do freela',
  ]) {
    const { date, issues: found, kind } = read(text);
    assert.deepEqual([kind, found], ['income', []], text);
    assert.ok(date! > TODAY, `${text}: ${date}`);
  }
});

test('the result adds the installments up', () => {
  const rows = quickEntryRows(read('tv em 12x sem juros de 199,90'), now);
  const row = (name: string) =>
    rows.find(({ label }) => label === name)?.value?.replace(/\s/g, ' ');
  assert.equal(row('Parcelas'), '12 de R$ 199,90, até novembro de 2027');
  assert.equal(row('Total'), 'R$ 2.398,80');
  assert.ok(
    quickEntryRows(read('pão 5'), now).every(({ label }) => label !== 'Total'),
  );
  // No sign while nobody knows which way the money went.
  assert.equal(
    quickEntryAmount(read('pix da maria 50'))?.replace(/\s/g, ' '),
    'R$ 50,00',
  );
});

test('moving the day or the month never changes how many installments', () => {
  const total = (form: ExpenseFormState) => {
    const payload = buildExpensePayload(form, { now });
    return installmentProgress(
      expense(payload as Partial<RecurringExpense>),
      now,
    )?.total;
  };
  const type = (form: ExpenseFormState, dueDay: string) =>
    ['', dueDay[0]!, dueDay].reduce(
      (current, value) =>
        applyExpenseChanges(current, { dueDay: value }, { now }),
      form,
    );
  const start = expenseFormFromQuickEntry(read('tv 12x de 100'), now);
  assert.equal(total(start), 12);
  for (const day of ['20', '05', '31', '14']) {
    const moved = type(start, day);
    assert.equal(total(moved), 12, day);
    for (const dueMonth of ['1', '2', '6', '11', '12']) {
      const other = applyExpenseChanges(moved, { dueMonth }, { now });
      assert.equal(total(other), 12, `${day}/${dueMonth}`);
      assert.equal(total(type(other, '30')), 12, `30/${dueMonth}`);
    }
  }
  const payload = buildExpensePayload(type(start, '20'), { now });
  assert.deepEqual(
    [payload.startsAt, payload.endsAt],
    ['2026-12-20', '2027-11-20'],
  );
});

test('an end date typed by hand is the one that counts', () => {
  const start = expenseFormFromQuickEntry(read('tv 12x de 100'), now);
  const shorter = applyExpenseChanges(start, { endsAt: '2027-02-14' }, { now });
  assert.equal(shorter.endsAt, '2027-02-14');
  const moved = applyExpenseChanges(shorter, { dueDay: '20' }, { now });
  assert.equal(moved.endsAt, '2027-02-20');
  // A subscription that ends on a day keeps that day.
  const plan = { ...shorter, categoryKey: 'assinatura' };
  assert.equal(
    applyExpenseChanges(plan, { dueDay: '20' }, { now }).endsAt,
    '2027-02-14',
  );
});

test('income received in parts keeps how many in the full form', () => {
  const times = (form: IncomeFormState) => {
    const { startsAt, endsAt } = buildIncomePayload(form, { now });
    const [from, to] = [startsAt!, endsAt!].map(
      (day) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)),
    );
    return to! - from! + 1;
  };
  const start = incomeFormFromQuickEntry(
    read('vendi o ps5 por 2000 em 4x'),
    now,
  );
  assert.equal(times(start), 4);
  for (const receiveMonth of ['1', '2', '6', '12']) {
    const moved = applyIncomeChanges(start, { receiveMonth }, { now });
    assert.equal(times(moved), 4, receiveMonth);
    const typing = applyIncomeChanges(moved, { receiveDay: '' }, { now });
    const typed = applyIncomeChanges(typing, { receiveDay: '31' }, { now });
    assert.equal(times(typed), 4, `31/${receiveMonth}`);
  }
  // A last day chosen by hand is the one that counts.
  const shorter = applyIncomeChanges(start, { endsAt: '2027-01-31' }, { now });
  const moved = applyIncomeChanges(shorter, { receiveDay: '20' }, { now });
  assert.equal(moved.endsAt, '2027-01-31');
});
