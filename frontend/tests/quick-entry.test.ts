import assert from 'node:assert/strict';
import test from 'node:test';

import { buildExpensePayload, validateExpenseForm } from '@/lib/expense-form';
import { buildIncomePayload, validateIncomeForm } from '@/lib/income-form';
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
    ['pão 5 dia 31', '2026-10-31'],
    ['pão 5 7/12', '2026-12-07'],
    ['pão 5 em 07/12', '2026-12-07'],
    ['pão 5 25/12', '2025-12-25'],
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

test('dates cross the month, the year and February', () => {
  const at = (iso: string) => ({ now: new Date(iso) });
  const newYear = at('2027-01-01T15:00:00.000Z');
  assert.deepEqual(brief('pão 5 ontem', newYear)[2], '2026-12-31');
  assert.deepEqual(brief('pão 5 dia 2', newYear)[2], '2026-12-02');
  assert.deepEqual(
    brief('pão 5 dia 30', at('2027-03-14T15:00:00.000Z'))[2],
    '2027-01-30',
  );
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
