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
  // Two of them, or two installments of 80?
  assert.deepEqual(issues('2x pizza 80'), ['amount']);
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
function line(text: string, extra: Partial<QuickEntryContext> = {}) {
  const entry = read(text, extra);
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
    ['fatura itaú 800', '- Fatura itaú | 800 | 1 | 2026-12-14 | -'],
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

test('every number is the value, a count or part of the name', () => {
  const sentences: Array<[string, string]> = [
    // A plural after the value does not turn it into a count.
    [
      'comprei 1 tênis 300 americanas no nubank',
      '- 1 tênis americanas | 300 | 1 | 2026-12-14 | Nubank',
    ],
    [
      'iphone 15 5000 casas bahia',
      '- Iphone 15 casas bahia | 5000 | 1 | 2026-12-14 | -',
    ],
    ['iphone 15 4500 marcas', '- Iphone 15 marcas | 4500 | 1 | 2026-12-14 | -'],
    ['jantar 90 lucas', '- Jantar lucas | 90 | 1 | 2026-12-14 | -'],
    ['frete 35 correios', '- Frete correios | 35 | 1 | 2026-12-14 | -'],
    ['padaria 12 pães', '- Padaria pães | 12 | 1 | 2026-12-14 | -'],
    [
      'lanche 15 depois da aula',
      '- Lanche depois da aula | 15 | 1 | 2026-12-14 | -',
    ],
    ['80 em 5 cervejas', '- 5 cervejas | 80 | 1 | 2026-12-14 | -'],
    [
      '5 marmitas 90 congeladas',
      '- 5 marmitas congeladas | 90 | 1 | 2026-12-14 | -',
    ],
    // Hundreds after "mil".
    [
      'moto 12 mil 500 em 24x',
      '- Moto | 520.83 | 24x | 2026-12-14..2028-11-14 | -',
    ],
    ['notebook 4 mil 200', '- Notebook | 4200 | 1 | 2026-12-14 | -'],
    [
      'carro 38 mil 48 vezes de 900',
      '- Carro | 900 | 48x | 2026-12-14..2030-11-14 | -',
    ],
    // One unit has no total to ask for.
    ['pão a 2 reais', '- Pão | 2 | 1 | 2026-12-14 | -'],
    ['iphone 15 a 5000', '- Iphone 15 | 5000 | 1 | 2026-12-14 | -'],
    ['almoço 30 às 12', '- Almoço | 30 | 1 | 2026-12-14 | -'],
    // "R$" answers which number is the value.
    ['uno 2015 pneus R$ 800', '- Uno 2015 pneus | 800 | 1 | 2026-12-14 | -'],
  ];
  for (const [text, expected] of sentences) {
    assert.deepEqual(issues(text), [], text);
    assert.equal(line(text), expected, text);
  }

  const asked: Array<[string, RegExp]> = [
    ['4 pneus a 380 em 10x no nubank', /valor total/],
    ['2 ingressos a R$ 60', /valor total/],
    ['gasolina 30 litros a 5,99', /valor total/],
    ['carne 2 kg 45 o quilo', /valor total/],
    ['3 camisas polo de 50', /valor total/],
    ['heineken 12x 4,99', /"12x de 4,99"/],
    ['marmita 5x 18 no nubank', /"5x de 18"/],
    ['mercado 20 100 pães', /"R\$ 100"/],
    ['jantar 90 lucas uber 15', /"R\$ 15"/],
    ['mercado 20 farmácia 90', /"R\$ 90"/],
    ['mercado 20 farmácia 45,90', /"R\$ 45,90"/],
    ['mercado 100 mas usei 20 de cashback', /um valor só/],
    ['celular 12x de 99,90 já paguei 3', /"R\$ 99,90"/],
    ['carro 12 mil 5', /valor inteiro/],
    ['tv mil e 500', /em números/],
    ['tv 2 500', /"R\$ 2500" ou "R\$ 500"/],
    ['jantar com 5 amigos', /Falta o valor/],
    ['cinema 2 ingressos', /Falta o valor/],
  ];
  for (const [text, message] of asked) {
    assert.deepEqual(
      read(text).issues.map(({ field }) => field),
      ['amount'],
      text,
    );
    assert.match(read(text).issues[0]!.message, message, text);
  }
});

test('the bill of a registered card is never bought again', () => {
  for (const text of [
    'fatura nubank 800',
    'nubank fatura 800',
    'fatura do cartão nubank 800',
    'paguei a fatura do cartão nubank 800',
    'fatura de dezembro nubank 800',
    'paguei fatura 800 nubank',
    'boleto do cartão nubank 800',
    'pagamento nubank 800',
    'paguei parte da fatura do cartão nubank 300',
    'paguei a fatura do nubank da minha mãe 800 no pix',
    'paguei o cartão nubank 800',
  ]) {
    const { card: used, issues: found } = read(text);
    assert.equal(used, null, text);
    assert.equal(found.length, 1, text);
    assert.match(found[0]!.message, /já está no app.*"Já paguei"/, text);
  }
  assert.match(
    read('fatura do cartão 800').issues[0]!.message,
    /nome do cartão/,
  );
  const normal: Array<[string, string]> = [
    [
      'anuidade do cartão nubank 40',
      '- Anuidade | 40 | 1 | 2026-12-14 | Nubank',
    ],
    [
      'boleto da escola 200 no nubank',
      '- Boleto da escola | 200 | 1 | 2026-12-14 | Nubank',
    ],
    [
      'conta de luz 120 nubank',
      '- Conta de luz | 120 | 1 | 2026-12-14 | Nubank',
    ],
    [
      'fatura do cartão itaú 800',
      '- Fatura do cartão itaú | 800 | 1 | 2026-12-14 | -',
    ],
  ];
  for (const [text, expected] of normal) {
    assert.deepEqual(issues(text), [], text);
    assert.equal(line(text), expected, text);
  }
});

test('money in is not saved as an expense, nor a broken phone as income', () => {
  for (const [text, name] of [
    ['recebimento de aluguel 900', 'Recebimento de aluguel'],
    ['faturei 900 no salão', 'Salão'],
    ['lucrei 900 com bolo', 'Bolo'],
    ['poupança rendeu 900', 'Poupança'],
    ['fui reembolsado 900 pelo trabalho', 'Trabalho'],
    ['bike vendida 900', 'Bike'],
    ['minhas vendas 900', 'Minhas vendas'],
    ['renda extra 900', 'Renda extra'],
    ['seguro desemprego 900', 'Seguro desemprego'],
    ['bolsa família 900', 'Bolsa família'],
    ['caiu 900 na conta da Ana', 'Conta da Ana'],
    ['vale refeição 900 caiu hoje', 'Vale refeição'],
    ['vendi e recebi 900 da bike', 'Bike'],
  ] as const) {
    assert.deepEqual(issues(text), [], text);
    assert.equal(line(text), `+ ${name} | 900 | 1 | 2026-12-14 | -`, text);
  }
  for (const text of [
    'celular caiu conserto 300',
    'entrou água, conserto 200',
    'internet caiu técnico 120',
    'emprestei 45 do Lucas',
    'peguei emprestado 45 do Lucas',
    'pagamento do freela 500',
    'paguei 300 de recebimento',
    'achei 50 reais na rua',
    'resgatei 500 do tesouro',
    'cliente 500',
  ]) {
    assert.deepEqual(issues(text), ['kind'], text);
  }
  // Following the question always gets out of it.
  assert.equal(
    line('paguei celular caiu conserto 300'),
    '- Celular caiu conserto | 300 | 1 | 2026-12-14 | -',
  );
  assert.equal(
    line('paguei imposto de renda 900'),
    '- Imposto de renda | 900 | 1 | 2026-12-14 | -',
  );
});

test('a day still to come that skips a month is asked', () => {
  const cases: Array<[string, string, string]> = [
    ['2027-01-31', 'dia 30', '30/03'],
    ['2026-06-14', 'dia 31', '31/07'],
    ['2027-02-28', 'dia 30', '30/03'],
  ];
  for (const [day, written, full] of cases) {
    const at = { now: new Date(`${day}T15:00:00.000Z`) };
    const text = `vou receber 700 da Bia ${written}`;
    assert.deepEqual(issues(text, at), ['date'], text);
    assert.ok(read(text, at).issues[0]!.message.includes(full), text);
    const [dd, mm] = full.split('/');
    assert.equal(
      brief(`vou receber 700 da Bia ${full}`, at)[2],
      `${day.slice(0, 4)}-${mm}-${dd}`,
    );
  }
  assert.equal(brief('vou receber 700 da Bia dia 31')[2], '2026-12-31');
  assert.deepEqual(issues('hotel 900 de 10 a 12 de dezembro'), ['date']);
});

test('repetitions the app does not have are refused', () => {
  for (const text of [
    'domínio 40 anual',
    'domínio 40 bimestral',
    'domínio 40 por trimestre',
    'domínio 40 todo semestre',
    'domínio 40 quinzenalmente',
    'domínio 40 semana sim, semana não',
    'domínio 40 toda segunda semana sim semana não',
  ]) {
    assert.deepEqual(issues(text), ['frequency'], text);
    assert.equal(read(text).name, 'Domínio', text);
  }
});

test('the name keeps no verb, preposition or payment', () => {
  for (const [text, name] of [
    ['comprei e paguei 90 de pizza', 'Pizza'],
    ['fui no cinema e gastei 64', 'Cinema'],
    ['devolvi 45 ao Lucas', 'Lucas'],
    ['gastei 100 com uber esse mês', 'Uber'],
    ['aluguel de novembro pago hoje 1200', 'Aluguel de novembro'],
    ['abasteci 150 no nubank', 'Abasteci'],
  ] as const) {
    assert.deepEqual(issues(text), [], text);
    assert.equal(read(text).name, name);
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

// The attackers' sentences: Wednesday, 15 July 2026.
const july = { now: new Date('2026-07-15T15:00:00.000Z') };

/** name | reais | times | date | payment, for sentences with one meaning. */
function julyLine(text: string) {
  assert.deepEqual(issues(text, july), [], text);
  return line(text, july);
}

test('typos, abbreviations and glued words are read like the usual ones', () => {
  const same: Array<[string, string[]]> = [
    [
      '- Tv | 250 | 10x | 2026-07-15..2027-04-15 | -',
      [
        'tv 2500 em 10 veses',
        'tv 2500 em 10 vzs',
        'tv 2500 em 10 parselas',
        'tv 2500 em10x',
        'tv 2500 em 10parcelas',
        'tv 2mil500 em 10x',
        'tv 2,5k em 10x',
        'tv x10 de 250',
        'tv 10×250',
        'tv 10x$250,00',
        'tv 2500 em 10x s/juros',
      ],
    ],
    [
      '- Mercado | 45.9 | 1 | 2026-07-15 | -',
      ['mercado 45 ,90', 'mercado 45,90rs', 'mercado $45,90', 'mercado-45,90'],
    ],
    [
      '- Mercado | 80 | 1 | 2026-07-11 | -',
      ['mercado 80 sab', 'mercado sabdo 80'],
    ],
    [
      '- Mercado | 80 | 1 | 2026-07-10 | -',
      ['mercado 80 6ª feira', 'sex mercado 80', 'mercado sex passada 80'],
    ],
    [
      '- Mercado | 80 | 1 | 2026-07-14 | -',
      ['mercado 80 onten', 'mercado ontm 80', 'mercado 80 terça agora'],
    ],
    [
      '- Mercado | 80 | 1 | 2026-07-13 | -',
      ['mercado 80 ante ontem', 'mercado antontem 80', 'mercado 80 2a feira'],
    ],
    [
      '- Mercado | 80 | 1 | 2026-07-08 | -',
      [
        'mercado 80 8-7',
        'mercado 80 dia 8.7',
        'mercado 80 08.07',
        'mercado 8jul 80',
      ],
    ],
    [
      '- Aluguel | 1500 | mensal | 2026-07-10 | -',
      ['aluguel 1500 td dia 10', 'aluguel 1500 mensal todo dia 10'],
    ],
    [
      '- Mercado | 80 | 1 | 2026-07-15 | Nubank',
      [
        'mercado 80 no nubak',
        'mercado 80 cartao nubanck',
        'mercado 80 no banco nubank',
      ],
    ],
    [
      '+ Freela | 80 | 1 | 2026-07-15 | -',
      ['recbi 80 do freela', '80 reais do freela'],
    ],
  ];
  for (const [expected, texts] of same) {
    for (const text of texts) assert.equal(julyLine(text), expected, text);
  }
  // Real words one letter away from those.
  for (const name of [
    'Domínio',
    'Pizza domino',
    'Sex shop',
    'Dom casmurro',
    'Em seguida',
  ]) {
    assert.equal(julyLine(`${name} 80`), `- ${name} | 80 | 1 | 2026-07-15 | -`);
  }
});

test('the value of each installment is not divided again', () => {
  for (const text of [
    'geladeira parcelas de 250 em 12x',
    'geladeira 250 a parcela em 12x',
    'geladeira prestação de 250 em 12 vezes',
    'geladeira em 12x com parcelas de 250',
  ]) {
    assert.equal(
      julyLine(text),
      '- Geladeira | 250 | 12x | 2026-07-15..2027-06-15 | -',
      text,
    );
  }
});

test('numbers of names and sizes are not the value nor the date', () => {
  const names: Array<[string, number]> = [
    ['Farmacia av 9 de julho', 45],
    ['Compras na 25 de março', 150],
    ['Quadro 40x60', 89.9],
    ['Tênis tamanho 42', 299.9],
    ['Calça jeans 44', 189.9],
    ['Livro 1984', 39.9],
    ['Shampoo leve 3 pague 2', 45.9],
    ['Óculos 2 em 1', 180],
    ['Windows 11 pro', 149],
    ['Blusa segunda pele', 59.9],
    ['Hotel em porto seguro', 900],
  ];
  const cards = [nubank, card('p', 'Porto Seguro')];
  for (const [name, value] of names) {
    const written = String(value)
      .replace('.', ',')
      .replace(/,(\d)$/, ',$10');
    const text = `${name} ${written}`;
    assert.deepEqual(brief(text, { ...july, cards }), [
      name,
      value,
      '2026-07-15',
    ]);
    assert.equal(read(text, { ...july, cards }).card, null, text);
  }
  assert.deepEqual(brief('presente 100 dia das mães'), [
    'Presente dia das mães',
    100,
    TODAY,
  ]);
  assert.equal(julyLine('tv 1200 1x'), '- Tv | 1200 | 1 | 2026-07-15 | -');
  // Never dropped as if they were the price without a discount.
  for (const name of ['Tênis 42', 'Xbox 360']) {
    assert.equal(
      julyLine(`${name} 3x de 25,90`),
      `- ${name} | 25.9 | 3x | 2026-07-15..2026-09-15 | -`,
    );
  }
  assert.deepEqual(issues('corrida 10 km 5 + 30', july), ['amount']);
});

test('dates written in several pieces', () => {
  const starts: Array<[string, string]> = [
    ['terapia 200 toda segunda a partir de agosto', '2026-08-03'],
    ['terapia 200 toda sexta a partir do dia 20', '2026-07-24'],
    ['terapia 200 às terças', '2026-07-21'],
    ['terapia 200 todo dia 10 a partir do próximo mês', '2026-08-10'],
    ['terapia 2000 em 10x primeira em 45 dias', '2026-08-29'],
    ['sábado terapia 200', '2026-07-11'],
    ['terapia 200 vencimento 10/07', '2026-07-10'],
  ];
  for (const [text, date] of starts) {
    assert.deepEqual(brief(text, july), ['Terapia', 200, date], text);
  }
  assert.equal(
    brief('vou receber 500 da Ana próximo mês dia 20', july)[2],
    '2026-08-20',
  );
  assert.equal(brief('domingo feira 60', july)[0], 'Feira');
});

test('the direction does not depend on the first word', () => {
  for (const text of [
    'hoje salário 900',
    'dia 15 salário 900',
    '900 de salário',
  ]) {
    assert.equal(julyLine(text), '+ Salário | 900 | 1 | 2026-07-15 | -', text);
  }
  const lines: Array<[string, string]> = [
    ['reembolsos 340', '+ Reembolsos | 340'],
    ['13 salário 2250', '+ 13 salário | 2250'],
    ['abono salarial 1518', '+ Abono salarial | 1518'],
    ['meu chefe me adiantou 500', '+ Meu chefe | 500'],
    ['entrada do show 120', '- Entrada do show | 120'],
    ['luz 187 tá paga', '- Luz | 187'],
    ['descontaram 200 do salário', '- Salário | 200'],
    // Money kept in the bank is no purchase on its card.
    ['guardei 200 no nubank', '- Nubank | 200'],
  ];
  for (const [text, expected] of lines) {
    assert.equal(julyLine(text), `${expected} | 1 | 2026-07-15 | -`, text);
  }
});

test('what a phone sentence leaves unsaid is asked', () => {
  const sentences = {
    amount: [
      'celular 10x de 1500 no total',
      'tv 150 x10',
      'tv x10 150',
      'coca 5,50 x2',
      'sofá parcelas de 200',
      'parcela da tv 150 em 10x',
      'rachei uma pizza de 90 em 3',
      'rachei o jantar 90 em 3x',
      'restaurante mil e 200 reais',
      'notebook 2 mil e meio em 10x',
      'almoço 50 reais e noventa',
      'gasolina 150 a 5,99',
      'picanha 2kg a 79,90',
      'churrasco 180 + 10%',
      'jantar 120 10% garçom',
      'tv 10x de 150 com 10% de desconto',
      'celular 1500 em 10x c/ juros',
      'jogo 20 dólares',
    ],
    date: [
      'tv 150 3/10',
      'ipva 2/3 620',
      'recebi 1/3 de férias 1500',
      'tv 10x de 150 3/12',
      'mercado 80 sábado dia 12',
      'almoço 45 ontem dia 13',
      'mercado 80 dias 13 e 14',
      'salário 4500 último dia do mês',
      'hotel 300 fim de junho',
      'mercado 80 fds',
      'van 250 todo mês de agosto a dezembro',
      'van 250 todo mês até o fim do ano',
      'tv 10x de 100 em 30 dias',
    ],
    frequency: [
      'aluguel 1500 sempre dia 10',
      'netflix 44,90 recorrente',
      'terapia 200 cada terça',
      'aluguel 1500 fixo',
      'faxina 150 segundas',
    ],
    kind: [
      'salário faxineira 200',
      '13º da empregada 1600',
      'shein estorno 89,90',
      'parte do salário 1500',
      'comissões 780',
      'pro labore 5000',
      'vale alimentação 750',
      'pizza 60 ganhei refri',
      'mercado 45,90 recebi em casa',
      'recebi compra da shein 120',
      'peguei empréstimo de 5000',
      'peguei 500 com minha mãe',
      'saquei 500 da poupança',
      'minha mãe deu 100',
      'joão quitou a dívida 200',
      'luz 90 pendente',
    ],
    payment: [
      'mercado 45 no inter ou nubank',
      'passagem inter 900 nubank',
      'mercado 45 cartao da renner',
      'mercado 45 crédito do itau',
    ],
  };
  for (const [field, texts] of Object.entries(sentences)) {
    for (const text of texts) {
      assert.deepEqual(issues(text, july), [field], text);
    }
  }
});

test('following the new questions gets out of them', () => {
  const answers: Array<[string, RegExp, string]> = [
    ['tv 150 3/10', /"parcela 3\/10".*03\/10\/2025/, 'tv 150 parcela 3/10'],
    ['tv 150 3/10', /03\/10\/2025/, 'tv 150 03/10/2025'],
    ['pizza 1/2 queijo 30', /01\/02\/2026/, 'pizza 01/02/2026 queijo 30'],
    ['tv 10x de 150 3/12', /"dia 3\/12"/, 'tv 10x de 150 dia 3/12'],
    [
      'aluguel 1500 10/08',
      /no futuro.*10\/08\/2025/,
      'aluguel 1500 10/08/2025',
    ],
    ['poco x6 1599', /"R\$ 1599"/, 'poco x6 R$ 1599'],
    ['faxina 150 fixo', /"todo mês"/, 'faxina 150 todo mês'],
  ];
  for (const [text, message, answer] of answers) {
    assert.match(read(text, july).issues[0]!.message, message, text);
    assert.deepEqual(issues(answer, july), [], answer);
  }
});

test('the first installment is never in the past nor ignored', () => {
  const starts: Array<[string, string]> = [
    ['sofá 1500 em 5x primeira parcela 10/01', '2027-01-10'],
    ['sofá 5x de 300 1a parcela 10/01/2027', '2027-01-10'],
    ['sofá 5x de 300 primeiro pagamento 10/01', '2027-01-10'],
    ['sofá 5x de 300 primeira parcela 30 dias', '2027-01-13'],
    ['sofá 5x de 300 primeira parcela primeiro de janeiro', '2027-01-01'],
    ['sofá 5x de 300 primeira parcela dia 5', '2027-01-05'],
    ['sofá 5x de 300 a partir do dia 10', '2027-01-10'],
    ['sofá 5x de 300 vencimento dia 10', '2027-01-10'],
    ['sofá 5x de 300 apartir de janeiro', '2027-01-14'],
    ['sofá 5x de 300 começa mês q vem', '2027-01-14'],
    // Only the day may be the one of the purchase.
    ['sofá 5x de 300 dia 10', '2026-12-10'],
  ];
  for (const [text, date] of starts) {
    assert.deepEqual(brief(text), ['Sofá', 300, date], text);
    assert.equal(read(text).installments, 5, text);
  }
  const monthly: Array<[string, string, string, number]> = [
    ['2026-12-31', 'van 90 mensal começa dia 5', '2027-01-05', 5],
    ['2026-12-14', 'van 90 mensal começou dia 5', '2026-12-05', 5],
    ['2026-12-14', 'van 90 todo dia 5 a contar de fevereiro', '2027-02-05', 5],
    ['2026-02-27', 'van 90 todo dia 31 a partir de abril', '2026-04-30', 31],
  ];
  for (const [day, text, date, dayOfMonth] of monthly) {
    const at = { now: new Date(`${day}T15:00:00.000Z`) };
    assert.deepEqual(brief(text, at), ['Van', 90, date], text);
    assert.equal(read(text, at).dayOfMonth, dayOfMonth, text);
  }
});

test('values and installments typed in a hurry', () => {
  const sentences: Array<[string, number, string]> = [
    ['sofá 3 k', 3000, '1'],
    ['sofá 3,2 k', 3200, '1'],
    ['sofá 1.5k', 1500, '1'],
    ['sofá 3 mill', 3000, '1'],
    ['sofá 25 cents', 0.25, '1'],
    ['sofá 45r$', 45, '1'],
    ['sofá 80 reaiss mais ou menos', 80, '1'],
    ['sofá 250 avista', 250, '1'],
    ['sofá 1500 em 5xsem juros', 300, '5x'],
    ['sofá 5xde 300', 300, '5x'],
    ['sofá 1500 em 5v', 300, '5x'],
    ['sofá 300 a parcela 5x', 300, '5x'],
    ['sofá 600 em dua vezes', 300, '2x'],
  ];
  for (const [text, value, times] of sentences) {
    assert.deepEqual(issues(text), [], text);
    assert.match(line(text), new RegExp(`^- Sofá \\| ${value} \\| ${times} `));
  }
  const names: Array<[string, number]> = [
    ['Havaianas 37/38', 35.9],
    ['Roupa bebê 9/12 meses', 80],
    ['Dorflex 36 comprimidos', 25.9],
    ['Protetor solar fps 50', 59.9],
    ['Conta de luz ref 11/2026', 187.3],
    ['Das 11/26', 75.9],
    ['Sexta básica', 120],
    ['Camisa 2xl', 80],
    ['Homem aranha', 50],
  ];
  for (const [name, value] of names) {
    const text = `${name} ${String(value).replace('.', ',')}`;
    assert.deepEqual(brief(text), [name, value, TODAY], text);
  }
});

test('a value or a count with two readings is asked', () => {
  const asked: Array<[string, RegExp]> = [
    ['notebook 4 paus', /valor inteiro/],
    ['uber 15 e 18', /"R\$ 15,18" ou "R\$ 33"/],
    ['vaga 10 e 15 reais', /"R\$ 10,15" ou "R\$ 25"/],
    ['celular 1 e 800', /"R\$ 1800" ou "R\$ 800"/],
    ['tv 43 e 800', /um valor só/],
    ['tênis 300 em três no nubank', /"3x de 300" ou "300 em 3x"/],
    ['sofá 1500 em 5 boletos', /"5x de 1500" ou "1500 em 5x"/],
    ['sofá 1500 em várias vezes', /quantas vezes/],
    ['sofá 300 5 meses', /"5x de 300" ou "300 em 5x"/],
    ['sofá 5x de 300 já paguei a primeira', /que faltam/],
    ['carne 2kg x 45', /valor total/],
    ['recebi dois pix de 50', /valor total/],
    ['paguei 2 meses de 90 da academia', /"2x de 90".*valor total/],
    ['faxina 4x 160 no mês', /valor total.*"no mês"/],
  ];
  for (const [text, message] of asked) {
    assert.match(read(text).issues[0]?.message ?? '', message, text);
  }
});

test('days written the way people say them', () => {
  const dates: Array<[string, string]> = [
    ['freela 5 sexta q vem', '2026-12-18'],
    ['freela 5 próx sexta', '2026-12-18'],
    ['freela 5 dps de amanhã', '2026-12-16'],
    ['freela 5 daqui a 2 semanas', '2026-12-28'],
    ['freela 5 primeiro de dezembro', '2026-12-01'],
    ['freela 5 tem 3 dias', '2026-12-11'],
    ['freela 5 sexta q passou', '2026-12-11'],
    ['freela 5 trasantontem', '2026-12-11'],
  ];
  for (const [text, date] of dates) {
    assert.deepEqual(brief(text), ['Freela', 5, date], text);
  }
  for (const text of [
    'freela 5 em 15 dias',
    'freela 5 no natal',
    'freela 5 na véspera de natal',
    'freela 5 há uns dias',
    'freela 5 mês pasado',
    'freela 5 no primeiro domingo do mês',
    'freela 5 10/12 dia 5',
    'van 5 todo dia 5 a partir de 2027',
  ]) {
    assert.deepEqual(issues(text), ['date'], text);
  }
  assert.deepEqual(issues('van 5 toda última sexta do mês'), ['frequency']);
  // When it was due no longer matters once it is paid.
  for (const text of [
    'paguei hoje a luz 187 que vence dia 20',
    'luz 187 vence dia 20 já paguei',
    'luz 187 venceu dia 10 paguei hoje',
  ]) {
    assert.deepEqual(brief(text), ['Luz', 187, TODAY], text);
  }
  const leap = { now: new Date('2028-02-28T15:00:00.000Z') };
  assert.match(read('luz 80 29/02', leap).issues[0]!.message, /no futuro/);
});

test('who pays whom, without the usual words', () => {
  for (const [text, name] of [
    ['uber me ressarciu 90', 'Uber'],
    ['embolsei 90 do bico', 'Bico'],
    ['ana me fez um pix de 90', 'Ana'],
    ['proventos 90', 'Proventos'],
    ['aluguel que recebi 90', 'Aluguel'],
    ['estágio 90 caiu hoje', 'Estágio'],
    ['joão me pagou os 90 que devia', 'João'],
    ['caiu meu salário 90', 'Salário'],
  ] as const) {
    assert.deepEqual(issues(text), [], text);
    assert.equal(line(text), `+ ${name} | 90 | 1 | 2026-12-14 | -`, text);
  }
  for (const text of [
    'bicicleta venda 500',
    'venda do ze 20',
    'bolsa do estágio 1100 todo dia 5',
    'meu pagamento 3200',
    'quinzena 1600',
    'gorjeta 40 do cliente',
    'aluguel do meu inquilino 900',
    'inquilina 900',
    'recuperei 90 da compra cancelada',
    'seguro me indenizou 900',
    'minha mãe me deu um celular de 900',
    'joão me pagou um lanche 20',
    'ganhei uma camisa 80',
    'retirei 500 da poupança',
    'transferi 500 da poupança',
    'transferi 500 do nubank pro inter',
  ]) {
    assert.deepEqual(issues(text), ['kind'], text);
  }
  // What the questions suggest is accepted.
  for (const text of [
    'recebi 900 da minha mãe',
    'paguei 500 da poupança',
    'transferi 500 pra poupança',
    'bolsa nova 180',
  ]) {
    assert.deepEqual(issues(text), [], text);
  }
});

test('the short name of a bank finds the only card it fits', () => {
  const cards = [nubank, card('c6', 'C6 Bank')];
  for (const text of ['mercado 98,70 c6', 'c6 mercado 98,70']) {
    assert.deepEqual(brief(text, { cards }), ['Mercado', 98.7, TODAY], text);
    assert.equal(read(text, { cards }).card?.id, 'c6', text);
  }
  assert.equal(read('mercado 80 no nu', { cards }).card?.id, 'c1');
  assert.match(
    read('fatura do nu 800', { cards }).issues[0]!.message,
    /já está no app/,
  );
});

test('a piece nobody understood is asked, never left in the name', () => {
  const sentences = {
    amount: [
      'tv 200 parcelas 12',
      '6x sem juros celular 200',
      'no nubank 3x tênis 80',
      '3 x tênis 80',
      '4 pneus 350 cda',
      '3 camisas 49,90 cd nubank',
      '2 pizzas 45 a unid',
      '4 pneus 350 por pneu',
      'rodízio 89,90 por pessoa',
      'gasolina 30 litros 5,89 o l',
      'mercado 45 .250',
      'mercado 80 5*',
      'tênis dois de 150 no inter',
      'porta 80x210 nubank',
      'azulejo 30x60',
      'mercado duzentos e 50',
      'celular 12x de 10',
    ],
    date: [
      'mercado 45 dezembro',
      'freela 900 novembro',
      'mercado 45 na semana',
      'salário 5200 todo dia 5 do ano que vem',
      'bar 60 no feriado',
      'luz 100 quarta retrasada',
    ],
    kind: [
      'receberei 45 da ana dia 10',
      'falta receber 200 do joão',
      'amazon devolvida 129 nubank',
      'compra cancelada 80',
      'ana vai transferir 200 sexta',
      'joão ficou de pagar 200',
      'ana prometeu 200 dia 20',
      'reembolso ao cliente 90',
      'dinheiro de volta da shein 120',
      'peguei de volta 300 com pedro',
      'pix pra mim 200 da ana',
      'bet365 saque 200',
      'dei aula particular 80',
      'salários funcionários 5800',
      'joão me pagou almoço 30',
      'terço de férias 1700',
      'emprestei 100 pro joão que vai devolver sexta',
      'nubank pago ontem 1200',
    ],
    payment: [
      'mercado 45,90 nubanck',
      'mercado 45,90 no bradesco',
      'mercado 45,90 crédto',
      'mercado 89 pix no crédito nubank',
      'camisa inter 199,90',
      'cartão 800',
      'paguei a fatura 900',
    ],
  };
  for (const [field, texts] of Object.entries(sentences)) {
    for (const text of texts) assert.deepEqual(issues(text), [field], text);
  }
  // These have no value at all.
  for (const text of ['tv 43" samsung nubank', 'mercado 12 itens']) {
    assert.deepEqual(issues(text), ['amount?'], text);
  }
  assert.match(
    read('6x sem juros celular 200').issues[0]!.message,
    /"6x de 200"/,
  );
  // The full form never opens with the value or the day in doubt.
  const each = expenseFormFromQuickEntry(read('4 pneus 350 cda'), now);
  assert.deepEqual([each.name, each.amount], ['4 pneus cda', '']);
  const when = expenseFormFromQuickEntry(read('bar 60 no feriado'), now);
  assert.deepEqual([when.amount, when.occurredAt], ['60,00', '']);
});

test('a purchase in installments is never moved to another day', () => {
  const march = { now: new Date('2027-03-01T15:00:00.000Z') };
  for (const day of ['ontem', 'sexta', 'sábado']) {
    assert.deepEqual(issues(`sofá 1200 em 10x ${day}`, march), ['date'], day);
  }
  assert.deepEqual(issues('sofá 10x de 120 ontem dia 5'), ['date']);
  assert.deepEqual(brief('sofá 1200 em 10x sexta'), [
    'Sofá',
    120,
    '2026-12-11',
  ]);
  // The money of a sale that is still to come.
  assert.deepEqual(brief('vendi bike 350 recebo sexta'), [
    'Bike',
    350,
    '2026-12-18',
  ]);
});

test('ordinary sentences are not asked', () => {
  const sentences: Array<[string, string]> = [
    ['fone jbl 520 249,90', '- Fone jbl 520 | 249.9 | 1 | 2026-12-14 | -'],
    ['camisa de 99 por 79', '- Camisa | 79 | 1 | 2026-12-14 | -'],
    ['blusas 2 por 30', '- Blusas 2 | 30 | 1 | 2026-12-14 | -'],
    ['bolacha 2 pct 9', '- Bolacha 2 pct | 9 | 1 | 2026-12-14 | -'],
    [
      'quebra cabeça 1000 peças 69,90',
      '- Quebra cabeça 1000 peças | 69.9 | 1 | 2026-12-14 | -',
    ],
    [
      'body 6 a 9 meses 39,90',
      '- Body 6 a 9 meses | 39.9 | 1 | 2026-12-14 | -',
    ],
    ['tv 43" 1999', '- Tv 43 polegadas | 1999 | 1 | 2026-12-14 | -'],
    ['mercado 45 ,9', '- Mercado | 45.9 | 1 | 2026-12-14 | -'],
    ['vestido 120 08 dez', '- Vestido | 120 | 1 | 2026-12-08 | -'],
    ['mercado 45 5 dezembro', '- Mercado | 45 | 1 | 2026-12-05 | -'],
    ['luz 187 paga ontem', '- Luz | 187 | 1 | 2026-12-13 | -'],
    ['luz de novembro 187', '- Luz de novembro | 187 | 1 | 2026-12-14 | -'],
    ['compras do mês 890', '- Compras do mês | 890 | 1 | 2026-12-14 | -'],
    ['enviei 60 pro lucas', '- Lucas | 60 | 1 | 2026-12-14 | -'],
    [
      'transferência para conta inter 300',
      '- Transferência para conta inter | 300 | 1 | 2026-12-14 | -',
    ],
    ['mercado 45,90 cred nubank', '- Mercado | 45.9 | 1 | 2026-12-14 | Nubank'],
    ['cartão de visita 80', '- Cartão de visita | 80 | 1 | 2026-12-14 | -'],
    ['chocolate 70% 12', '- Chocolate 70% | 12 | 1 | 2026-12-14 | -'],
  ];
  for (const [text, expected] of sentences) {
    assert.deepEqual(issues(text), [], text);
    assert.equal(line(text), expected, text);
  }
  // A card's name goes into the patterns as it was typed.
  const cards = [card('x', 'C6 (Black) +')];
  assert.deepEqual(brief('mercado 45', { cards }), ['Mercado', 45, TODAY]);
});

test('a day that is not when the money moved is asked', () => {
  const dates = [
    // Delivery, trip, show, or when somebody else pays.
    'amazon 89,90 nubank entrega sexta',
    'tênis 199 chega segunda feira nubank',
    'tv 10x de 150 chega sexta',
    'iogurte 8 validade 10/12',
    'consulta 250 marcada sexta',
    'comprei ingresso 90 show dia 20',
    'comprei ingresso 90 pro show de sábado',
    'sofá 900 montagem quinta',
    'vendi bolo 60 pra Maria, ela paga dia 5',
    'vendi a bike 450 pagamento sexta',
    'recebi 100 do João devolvo sexta',
    'reembolso 340 chega sexta',
    'pago 100 pro Lucas sexta',
    'comprei tênis 300 pra pagar sexta',
    'vendi a bike 450 ontem e recebo sexta',
    // The next one or the last one?
    'boleto 640 sexta agora',
    'freela 900 essa sexta',
    'freela 900 na outra sexta',
    'parcela da moto 489 dia 20',
    'aluguel 900 dia 20 deste mês',
    'freela 900 30 dias',
    // The fourth, or on Wednesday?
    'quarta mensalidade 300',
    'minha segunda pizza 45',
    'quinta aula autoescola 80',
  ];
  for (const text of dates) assert.deepEqual(issues(text), ['date'], text);
  // What the questions tell to write is read.
  for (const text of [
    'pizza 45 segunda-feira',
    'pizza 45 borda sexta passada',
  ]) {
    assert.deepEqual(issues(text), [], text);
  }
  const sentences: Array<[string, string]> = [
    ['vendi a bike 450 pra receber sexta', '+ Bike | 450 | 1 | 2026-12-18 | -'],
    ['vendi bolo 60 pra receber dia 5', '+ Bolo | 60 | 1 | 2027-01-05 | -'],
    ['salário 3500 dia 20 desse mês', '+ Salário | 3500 | 1 | 2026-12-20 | -'],
    ['recebo 90 dia 10 desse mês da Ana', '+ Ana | 90 | 1 | 2026-12-10 | -'],
    ['venda 900 a 30 dias', '+ Venda | 900 | 1 | 2027-01-13 | -'],
    ['mercado 45 faz 1 semana', '- Mercado | 45 | 1 | 2026-12-07 | -'],
    ['mercado 45 duas semanas atrás', '- Mercado | 45 | 1 | 2026-11-30 | -'],
    ['paguei a luz 180 que venceu dia 10', '- Luz | 180 | 1 | 2026-12-14 | -'],
    ['paguei hoje a faxina 90 de sexta', '- Faxina | 90 | 1 | 2026-12-14 | -'],
    [
      'almoço 32 com a Ana sexta',
      '- Almoço com a Ana | 32 | 1 | 2026-12-11 | -',
    ],
    ['sexta mercado 45', '- Mercado | 45 | 1 | 2026-12-11 | -'],
    ['45 uber sexta', '- Uber | 45 | 1 | 2026-12-11 | -'],
  ];
  for (const [text, expected] of sentences) {
    assert.deepEqual(issues(text), [], text);
    assert.equal(line(text), expected, text);
  }
});

test('money that may have gone the other way is asked', () => {
  const sentences = [
    'comprei sapato 129,90 e devolvi',
    'devolvi 129,90 na Renner',
    'sapato 129,90 comprei e cancelei',
    'estorno solicitado ifood 45',
    'estorno em análise 80',
    'reembolso recusado 80',
    'recebi a pizza 45',
    'recebi gás 110',
    'caiu 99 da internet no débito automático',
    'caiu 90 da netflix no nubank',
    'foi creditado 200 na minha conta',
    'depositado 200 da Ana',
    'pagamento da Ana 90',
    'grana do trampo 300',
    'sinal do cliente 400',
    'bolsa iniciação científica 700',
    'pedi 200 pra minha mãe',
    'pedi um vale 300',
    'emprestei 200 com minha mãe',
    'emprestei no banco 3000',
    'bateu 900 na conta',
    '900 na conta do freela',
    'tentando vender a bike 450',
    'minha mãe vendeu bolo 60',
    'meu marido abasteceu 200',
    'ifood entregas 142,50',
    'extra pizzaria 80',
  ];
  for (const text of sentences) assert.deepEqual(issues(text), ['kind'], text);
  const incomes = ['salário prefeitura 2.980,50', 'revendi 2 perfumes 180'];
  for (const text of incomes) assert.equal(read(text).kind, 'income', text);
  for (const text of [
    'empréstimo consignado 230 todo mês',
    'pagamento da diarista 150',
    'depositei 200 na conta da Ana',
    'uber 2 corridas 45',
    'pedi pizza 60',
    'pneu 380',
  ]) {
    assert.deepEqual(issues(text), [], text);
    assert.equal(read(text).kind, 'expense', text);
  }
});

test('"em até 10x", "ct" and cards written as one word', () => {
  const amounts = ['tv em até 10x 1500', 'tv 10x = 1500', 'uber 45 ct inter'];
  for (const text of amounts) assert.deepEqual(issues(text), ['amount'], text);
  assert.match(read('marmita 5x18').issues[0]!.message, /valor total/);
  assert.equal(line('bala 50 ct'), '- Bala | 0.5 | 1 | 2026-12-14 | -');
  const cards = [card('1', 'Mercado Pago'), card('2', 'C6'), card('3', 'Itaú')];
  const names = { mercadopago: '1', c6bank: '2', itaucard: '3' };
  for (const [name, id] of Object.entries(names)) {
    const entry = read(`mercado 80 no ${name}`, { cards });
    assert.deepEqual([entry.name, entry.card?.id], ['Mercado', id], name);
  }
  assert.match(
    read('fatura mercadopago 800', { cards }).issues[0]!.message,
    /já está no app/,
  );
});

test('thousands written with a space are never read as the last digits', () => {
  const read1000 = {
    'aluguel 1 000': '- Aluguel | 1000 | 1 | 2026-12-14 | -',
    'aluguel 1 000,00': '- Aluguel | 1000 | 1 | 2026-12-14 | -',
    'notebook 3 099 nubank': '- Notebook | 3099 | 1 | 2026-12-14 | Nubank',
    'recebi 5 000 do João': '+ João | 5000 | 1 | 2026-12-14 | -',
    // The size of the shoe stays in the name.
    'tênis 42 300': '- Tênis 42 | 300 | 1 | 2026-12-14 | -',
  };
  for (const [text, expected] of Object.entries(read1000)) {
    assert.deepEqual(issues(text), [], text);
    assert.equal(line(text), expected, text);
  }
  for (const text of ['carro 12 500', 'salário 10 500', 'moto 15 900 reais']) {
    assert.deepEqual(issues(text), ['amount'], text);
  }
});

test('ordinary words are not asked, whatever they look like', () => {
  const sentences = {
    'ferramenta 95': '- Ferramenta | 95 | 1 | 2026-12-14 | -',
    'molho de pimenta 12,50': '- Molho de pimenta | 12.5 | 1 | 2026-12-14 | -',
    'luz veio 189': '- Luz | 189 | 1 | 2026-12-14 | -',
    'notebook 2.899,90 10x sem juros nubank':
      '- Notebook | 289.99 | 10x | 2026-12-14..2027-09-14 | Nubank',
    'recebi 210 de entrega ontem': '+ Entrega | 210 | 1 | 2026-12-13 | -',
    'seguro-desemprego 1700': '+ Seguro-desemprego | 1700 | 1 | 2026-12-14 | -',
    'reenbolso 50 uber': '+ Reenbolso uber | 50 | 1 | 2026-12-14 | -',
  };
  for (const [text, expected] of Object.entries(sentences)) {
    assert.deepEqual(issues(text), [], text);
    assert.equal(line(text), expected, text);
  }
  const cards = [card('1', 'Banco do Brasil'), card('2', 'Will Bank')];
  for (const [text, id] of Object.entries({
    'farmácia 89 banco do brasil': '1',
    'óculos 780 em 6x banco do brasil': '1',
    'mercado 189,55 will': '2',
  })) {
    const entry = read(text, { cards });
    assert.deepEqual([entry.issues, entry.card?.id], [[], id], text);
  }
  assert.equal(read('cinema banco do brasil 40', { cards }).card, null);
});

test('benefits, tips and work done for somebody may be money in', () => {
  for (const text of [
    'benefício INSS 1412 todo dia 5',
    'veio 500 do INSS',
    'saiu a comissão 300',
    'vale-refeição 500',
    'fiz um serviço pro João 200',
    'gorjeta 35',
    'monitoria 300',
    'aula particular 80',
    'recisão 3000',
  ]) {
    assert.deepEqual(issues(text), ['kind'], text);
  }
  for (const text of [
    'fiz a unha 50',
    'fiz compras 200',
    'gorjeta garçom 10',
  ]) {
    assert.deepEqual(issues(text), [], text);
  }
  // "por 1 ano" would repeat forever.
  assert.deepEqual(issues('academia 100 por mês por 1 ano'), ['date']);
  assert.match(
    read('consórcio 300 12/60').issues[0]!.message,
    /escreva "parcela 12\/60"/,
  );
  assert.match(
    read('condomínio 480 vence dia 20').issues[0]!.message,
    /escreva "todo mês"/,
  );
});

test('a long run of linking words is read at once', () => {
  const start = performance.now();
  for (const word of ['de', 'com', 'e']) {
    const text = `30 ovos ${`${word} `.repeat(36)}x y 22`;
    assert.deepEqual(issues(text), ['amount'], text);
  }
  const spent = performance.now() - start;
  assert.ok(spent < 1_000, `took ${Math.round(spent)} ms`);
});
