import { MONTH_LABELS } from '@/data/labels';
import {
  addDays,
  addMonths,
  currentMonthKey,
  type DayKey,
  daysInMonth,
  formatDayKey,
  formatMonthKey,
  parseDayKey,
  parseMonthKey,
  todayKey,
} from '@/lib/dates';
import {
  consume,
  countOf,
  leadInStart,
  matches,
  phraseAt,
  type Token,
  wordAt,
  wordSet,
} from '@/lib/quick-entry-tokens';
import { buildScheduleStartsAt } from '@/lib/schedule';
import type { ExpenseFrequency } from '@/types/finance';

const WEEKDAY =
  /^(domingo|segunda|terca|quarta|quinta|sexta|sabado)s?(-feiras?)?$/;
const WEEKDAY_NAMES = [
  'domingo',
  'segunda',
  'terca',
  'quarta',
  'quinta',
  'sexta',
  'sabado',
];

const FREQUENCY_PHRASES: Array<[string, ExpenseFrequency]> = [
  ['toda semana', 'semanal'],
  ['todas as semanas', 'semanal'],
  ['todas semanas', 'semanal'],
  ['cada semana', 'semanal'],
  ['por semana', 'semanal'],
  ['semanal', 'semanal'],
  ['semanalmente', 'semanal'],
  ['todo mes', 'mensal'],
  ['todos os meses', 'mensal'],
  ['todos meses', 'mensal'],
  ['cada mes', 'mensal'],
  ['por mes', 'mensal'],
  ['ao mes', 'mensal'],
  ['mensal', 'mensal'],
  ['mensais', 'mensal'],
  ['mensalmente', 'mensal'],
];

const ASK_FREQUENCY = 'Só dá para repetir toda semana ou todo mês';
const ASK_EVERY = 'Se repete, escreva "todo mês", "todo dia 5" ou "toda terça"';

/** "todo ano", "a cada 15 dias", "quinzenal": the app cannot repeat these. */
const OTHER_FREQUENCIES = [
  /^tod[oa]s?( [oa]s)? (dias?|anos?|quinzenas?|horas?|\w+mestres?|\d+\S*)( dias?)?\b/,
  /^(por|cada) (ano|dia(?! \d)|quinzena|hora|\w+mestre)\b/,
  /^(semestr|trimestr|bimestr|quinzen|anu)(ais|al)(mente)?\b/,
  /^diariamente\b/,
  /^cada \S+ (dias|semanas|meses|anos)\b/,
  /^de (\S+) em \1 (dias|semanas|meses|anos)\b/,
];

const WEEKDAYS = '(domingo|segunda|terca|quarta|quinta|sexta|sabado)';
const ORDINAL =
  '((primeir|segund|terceir|quart|penultim|ultim)[oa]s?|[1-4][aªoº])';

/** Even next to "toda segunda". */
const EVERY_OTHER = [
  /^(dia|semana|mes|ano) sim (dia|semana|mes|ano) nao\b/,
  // "toda primeira sexta do mês"
  new RegExp(`^tod[oa]s?( [oa]s)? ${ORDINAL} ${WEEKDAYS}s?( do mes)?\\b`),
];

/** "fixo" and the like say that it repeats, but not how often. */
const SOME_FREQUENCY = [
  /^tod[oa]s? \S+ (dia|mes|semana)\b/,
  /^tod[oa]s? \S+ (dia|mes|semana)\b/,
  /^(recorrente|recorrentemente|sempre)\b/,
  /^cada (dia \d|domingo|segunda|terca|quarta|quinta|sexta|sabado)/,
];

function readOtherFrequency(tokens: Token[], patterns = OTHER_FREQUENCIES) {
  for (const index of tokens.keys()) {
    if (wordAt(tokens, index) === '') continue;
    const words = phraseAt(tokens, index, 5);
    const found = patterns
      .map((pattern) => pattern.exec(words))
      .find((match) => match != null);
    if (!found) continue;
    const start = leadInStart(tokens, index, wordSet('a de'));
    consume(tokens, start, index - start + found[0].split(' ').length);
    return true;
  }
  return false;
}

export type WrittenFrequency = {
  frequency: ExpenseFrequency;
  /** Position of "por mês" and the like, to tell "100 por mês em 12x". */
  at: number | null;
  issue: string | null;
};

export function readFrequency(tokens: Token[]): WrittenFrequency {
  if (readOtherFrequency(tokens, EVERY_OTHER)) {
    return { ...readFrequency(tokens), issue: ASK_FREQUENCY };
  }
  for (const [phrase, frequency] of FREQUENCY_PHRASES) {
    const words = phrase.split(' ');
    // "50 cada mês que vem" is a date, not a repetition.
    const index = tokens.findIndex(
      (_, i) =>
        matches(tokens, i, words) &&
        !/^(que vem|passado\b)/.test(phraseAt(tokens, i + words.length, 2)),
    );
    if (index < 0) continue;
    const start = leadInStart(tokens, index, wordSet('de a'));
    consume(tokens, start, index - start + words.length);
    // "mensal, todo dia 10"
    for (const [at, token] of tokens.entries()) {
      const next = wordAt(tokens, at + 1);
      if (/^tod[oa]s?$/.test(token.norm) && /^dia$/.test(next)) {
        token.used = true;
      }
    }

    // "2x por semana" counts visits, not installments.
    const times = /^(\d{1,3})x$/.exec(wordAt(tokens, start - 1));
    const spoken =
      /^(x|vez|vezes)$/.test(wordAt(tokens, start - 1)) &&
      countOf(wordAt(tokens, start - 2));
    if (words[0] === 'por' && (times || spoken)) {
      const count = times ? start - 1 : start - 2;
      const first = leadInStart(tokens, count, wordSet('em'));
      consume(tokens, first, start - first);
      const once = Number(times?.[1] ?? spoken) === 1;
      return { frequency, at: start, issue: once ? null : ASK_FREQUENCY };
    }
    return { frequency, at: start, issue: null };
  }

  // "todo dia 15" and "toda segunda": the day itself is read as a date.
  for (const [index, { norm }] of tokens.entries()) {
    // "às terças", "aos domingos"
    const plural =
      /^(as|aos|nas|nos)$/.test(norm) &&
      /[^s]s(-feiras)?$/.test(wordAt(tokens, index + 1));
    if (!plural && !/^tod[oa]s?$/.test(norm)) continue;
    const day =
      !plural && /^[oa]s$/.test(wordAt(tokens, index + 1))
        ? index + 2
        : index + 1;
    const monthly =
      /^dia (\d{1,2}[oº°]?|primeiro)$/.test(phraseAt(tokens, day, 2)) ||
      // The day is asked afterwards: "todo quinto dia útil".
      /^\S+ dia (util|do)$/.test(phraseAt(tokens, day, 3)) ||
      /^(fim|final|comeco|inicio) d[eo] mes$/.test(phraseAt(tokens, day, 3));
    if (plural && monthly) continue;
    if (!monthly && !WEEKDAY.test(wordAt(tokens, day))) continue;
    consume(tokens, index, day - index);
    return {
      frequency: monthly ? 'mensal' : 'semanal',
      at: null,
      issue: null,
    };
  }
  if (readOtherFrequency(tokens)) {
    return { frequency: 'unica', at: null, issue: ASK_FREQUENCY };
  }
  // "aluguel 1500 fixo", unlike "telefone fixo 80"; "faxina 150 segundas"
  const vague = tokens.some(
    ({ norm, used }, index) =>
      !used &&
      ((/^fix[oa]$/.test(norm) &&
        /\d$|^reais$/.test(wordAt(tokens, index - 1))) ||
        // "netflix 40 mês"
        (norm === 'mes' &&
          /[^ ]\d$|^reais$/.test(wordAt(tokens, index - 1)) &&
          wordAt(tokens, index + 1) === '') ||
        (WEEKDAY.test(norm) && /^(?!domingos)\w+[^s]s(-feiras)?$/.test(norm))),
  );
  const every = readOtherFrequency(tokens, SOME_FREQUENCY) || vague;
  return { frequency: 'unica', at: null, issue: every ? ASK_EVERY : null };
}

// ------------------------------------------------------------------- date

/** What the words around a date say about it. */
type Lead = {
  /** "que vem", "próximo": after today, even for what repeats. */
  next?: boolean;
  /** "vence", "para": after today when it happens once. */
  due?: boolean;
  /** "venceu", or any of the due words: not when it was paid. */
  billed?: boolean;
  /** "paguei a luz que vence dia 20": today is as late as it can be. */
  paid?: boolean;
  /** "a partir de", "começando": something that repeats. */
  starting?: boolean;
  /** "primeira parcela": never one that already passed. */
  first?: boolean;
  /** "desde": it already started. */
  since?: boolean;
  /** "até": the end, not the date. */
  until?: boolean;
  /** "nesta quarta", "quarta agora": today, when today is one. */
  nearest?: boolean;
  /** Weekday written next to another date: "sábado dia 11". */
  weekday?: number;
  /** "ontem dia 13": how many days from today the other words say. */
  days?: number;
  /** "3/10": also how a bill writes the third of ten installments. */
  fraction?: boolean;
};

export type WrittenDate = Lead &
  (
    | {
        type: 'day';
        day: number;
        month?: number;
        year?: number;
        /** "todo dia 31 a partir de abril": the last day will do. */
        everyMonth?: boolean;
      }
    | { type: 'month'; month: number; year?: number }
    | { type: 'weekday'; weekday: number }
    | { type: 'relative'; days: number }
    | { type: 'unclear'; message: string }
  );

/** Full or shortened ("5 de nov"); the first three letters tell them apart. */
const MONTH_NAMES = [
  'janeiro',
  'fevereiro',
  'marco',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

export function monthNumber(word: string) {
  return (
    MONTH_NAMES.findIndex(
      (name) => word === name || word === name.slice(0, 3),
    ) + 1
  );
}

const PLAIN_LEAD_INS = wordSet(
  'no na em de do da nesta neste nessa nesse desta deste dessa desse esta este essa esse ultima ultimo dia as aos nas nos so ja',
);
const NEXT_LEAD_INS = wordSet('proximo proxima');
const DUE_WORDS = wordSet('vence vencer vencendo vencimento');
const EXPIRED = wordSet('venceu vencia vencida vencido');
const DUE_LEAD_INS = wordSet('para pra pro');
const START_LEAD_INS = wordSet(
  'comeco comecando comeca comecar iniciando inicia inicio',
);
const RELATIVE_DAYS = new Map([
  ['amanha', 1],
  ['hoje', 0],
  ['hj', 0],
  ['agora', 0],
  ['agorinha', 0],
  ['ontem', -1],
  ['anteontem', -2],
  ['trasantontem', -3],
]);
/** "segunda via", "quinta parcela", "Quinta da Boa Vista": not a weekday. */
const AFTER_ORDINAL = wordSet(
  'via parcela mao vez temporada etapa fase pele opcao dose chamada serie linha camada demao unidade parte categoria basica',
);

/** "primeira parcela 10/01", "a 1ª dia 5" */
const FIRST = /^(primeir[ao]|proxim[ao]|1[aªoº])$/;
const FIRST_PART =
  /^(parcela|prestacao|mensalidade|cobranca|pagamento|vencimento|boleto)$/;

/** Words before a date, and what they add to it. */
function leadBefore(tokens: Token[], index: number): Lead & { start: number } {
  const lead: Lead & { start: number } = { start: index };
  for (;;) {
    const word = wordAt(tokens, lead.start - 1);
    const before = wordAt(tokens, lead.start - 2);
    if (/^(partir|contar|comecar|iniciar)$/.test(word) && before === 'a') {
      lead.starting = true;
      lead.start -= 2;
      continue;
    }
    if (FIRST_PART.test(word) && FIRST.test(before)) {
      lead.first = true;
      lead.start -= 2;
      continue;
    }
    if (NEXT_LEAD_INS.has(word)) lead.next = true;
    else if (FIRST.test(word) || word === 'parcelas') lead.first = true;
    else if (DUE_WORDS.has(word)) lead.due = lead.billed = true;
    else if (EXPIRED.has(word)) lead.billed = true;
    else if (DUE_LEAD_INS.has(word)) lead.due = true;
    else if (START_LEAD_INS.has(word)) lead.starting = true;
    else if (/^(desde|comecou)$/.test(word)) lead.since = true;
    else if (word === 'ate') lead.until = true;
    else if (/^(nest[ae]|est[ae])$/.test(word)) lead.nearest = true;
    // "até o dia 10"
    else if (word === 'o' && before === 'ate') {
      lead.until = true;
    } else if (
      !PLAIN_LEAD_INS.has(word) &&
      // "que vence dia 20", "que começa dia 5"
      !(word === 'que' && (lead.billed || lead.starting)) &&
      // "com a primeira dia 5"
      !(/^(a|com)$/.test(word) && lead.first)
    ) {
      return lead;
    }
    lead.start -= 1;
  }
}

const ASK_ONE_DATE = 'Escreva uma data só';

/** Marks a date with the words around it as understood. */
function consumeDate(tokens: Token[], index: number, count: number): Lead {
  const { start, ...lead } = leadBefore(tokens, index);
  let end = index + count;
  if (matches(tokens, end, ['que', 'vem'])) {
    lead.next = true;
    end += 2;
  } else if (matches(tokens, end, ['que', 'passou'])) end += 2;
  end += dayPartLength(tokens, end);
  if (matches(tokens, end, ['em', 'diante'])) {
    lead.starting = true;
    end += 2;
  }
  consume(tokens, start, end - start);
  return lead;
}

function shiftMonth(today: DayKey, delta: number) {
  return parseMonthKey(addMonths(today.slice(0, 7), delta))!;
}

/** "mês que vem", "próximo mês", "mês passado", "este mês" as an offset. */
function monthOffsetAt(tokens: Token[], index: number) {
  const three = phraseAt(tokens, index, 3);
  if (three === 'mes que vem') return { delta: 1, count: 3 };
  const two = phraseAt(tokens, index, 2);
  if (/^(proximo mes|mes seguinte)$/.test(two)) return { delta: 1, count: 2 };
  if (/^(mes (passado|anterior)|ultimo mes)$/.test(two)) {
    return { delta: -1, count: 2 };
  }
  if (two === 'mes retrasado') return { delta: -2, count: 2 };
  return null;
}

/** "de 2027", "2027", "do ano que vem" after a month. */
function yearAt(tokens: Token[], index: number, today: DayKey) {
  const at = /^d[eo]$/.test(wordAt(tokens, index)) ? index + 1 : index;
  if (/^20[23]\d$/.test(wordAt(tokens, at))) {
    return { year: Number(wordAt(tokens, at)), end: at + 1 };
  }
  const thisYear = Number(today.slice(0, 4));
  if (phraseAt(tokens, at, 3) === 'ano que vem') {
    return { year: thisYear + 1, end: at + 3 };
  }
  if (phraseAt(tokens, at, 2) === 'proximo ano') {
    return { year: thisYear + 1, end: at + 2 };
  }
  if (phraseAt(tokens, at, 2) === 'ano passado') {
    return { year: thisYear - 1, end: at + 2 };
  }
  return null;
}

/** 2026-12-07, in the same order as the others: day, month, year. */
function isoDate(word: string) {
  const match = /^(20\d{2})-(\d{2})-(\d{2})$/.exec(word);
  return match && [match[0], match[3], match[2], match[1]];
}

/** The latest "10/11" up to today, with its year. */
function lastFull(day: number, month: number, today: DayKey) {
  const [dd, mm] = [day, month].map((part) => String(part).padStart(2, '0'));
  const passed = `${mm}-${dd}` <= today.slice(5);
  return `${dd}/${mm}/${Number(today.slice(0, 4)) - (passed ? 0 : 1)}`;
}

const BILLS =
  /^(contas?|luz|agua|energia|gas|internet|condominio|aluguel|iptu|ipva|das|darf|inss|mei|impostos?|salario|escola|faculdade|mensalidade)$/;

/** "luz ref 11/2026", "das 11/2026": what it is about, not when it was paid. */
function isReference(tokens: Token[], index: number) {
  const before = wordAt(tokens, index - 1);
  if (/^(ref|referente|competencia)$/.test(before)) return true;
  return (
    !/^(em|desde|ate|dia|partir|comecando)$/.test(before) &&
    tokens.some(({ norm }) => BILLS.test(norm)) &&
    !tokens.some(({ norm }) =>
      /^(\d+x|vezes|parcelas|tod[oa]s?|mensal|partir)$/.test(norm),
    )
  );
}

/** Clothes and shoes: "9/12 meses", "37/38". */
function isSize(tokens: Token[], index: number, from: number, to: number) {
  return (
    /^(anos|meses|pessoas)$/.test(wordAt(tokens, index + 1)) ||
    (from > 12 && to > 12 && (from > 31 || to > from))
  );
}

/** 7/12, 7/12/26, 7/12/2026, dia 7/12, 7/dez, 07-12, 7.12.2026 */
function readSlashDate(tokens: Token[], today: DayKey): WrittenDate | null {
  for (const [index, token] of tokens.entries()) {
    const match =
      /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?$/.exec(token.norm) ??
      /^(\d{1,2})\/([a-z]{3,9})(?:\/(\d{4}|\d{2}))?$/.exec(token.norm) ??
      /^(\d{2})-(\d{2})(?:-(\d{4}|\d{2}))?$/.exec(token.norm) ??
      /^(0?[1-9]|[12]\d|3[01])-(0?[1-9]|1[0-2])$/.exec(token.norm) ??
      isoDate(token.norm) ??
      // "dia 8.7", unlike "pão 8.7"
      (wordAt(tokens, index - 1) === 'dia'
        ? /^(\d{1,2})\.(\d{1,2})$/.exec(token.norm)
        : null) ??
      // "05.07" has the zero nobody writes in a price.
      /^(0[1-9])\.(0[1-9]|1[0-2])$/.exec(token.norm) ??
      /^(\d{1,2})[.-](\d{1,2})[.-](20\d{2})$/.exec(token.norm);
    if (token.used || !match) continue;
    const next = wordAt(tokens, index + 1);
    const [first, last] = [Number(match[1]), Number(match[2])];
    if (match[3] == null && isSize(tokens, index, first, last)) continue;
    // "conta de luz 11/26"
    const near = Math.abs(last - Number(today.slice(2, 4))) <= 1;
    if (last > 12 && near && isReference(tokens, index)) {
      continue;
    }
    // "parcela 3/12" counts installments; "em 3 parcelas 5/12", "primeira
    // parcela 5/12" and "10x, parcela 5/12" are dates.
    const before = wordAt(tokens, index - 2);
    const dated =
      FIRST.test(before) ||
      (countOf(before) != null && wordAt(tokens, index - 1) === 'parcelas') ||
      first > last ||
      tokens.some(({ norm }) => /^\d+x$/.test(norm));
    if (/^parcelas?$/.test(wordAt(tokens, index - 1)) && !dated) continue;
    const month = /^\d/.test(match[2]!)
      ? Number(match[2])
      : monthNumber(match[2]!);
    if (!/^\d/.test(match[2]!) && !month) continue;
    // "camiseta infantil 4/6" is a size, "festa infantil 5/12" a date.
    const child =
      /^\d+\/\d+$/.test(token.norm) &&
      tokens.some(({ norm }) => /^(infantil|bebe)$/.test(norm));
    if (child || /^(1\/[2-5]|2\/3|3\/4)$/.test(token.norm)) {
      // "1/2 kg de carne" is a half; "1/2 pizza" could be February 1st.
      if (/^(kg|g|quilos?|kilos?|litros?|l|duzia)$/.test(next)) continue;
      const half = /^[13]\/[24]$/.test(token.norm);
      const alone = half
        ? next === '' || /^(r\$)?\d/.test(next)
        : !child && !/^d[eoa]s?$/.test(next);
      if (!alone && wordAt(tokens, index - 1) !== 'dia') {
        consumeDate(tokens, index, 1);
        return {
          type: 'unclear',
          message: `Se for data, escreva ${lastFull(Number(match[1]), month, today)}. Se não, tire o ${token.norm}`,
        };
      }
    }
    const year = match[3];
    const said = /^(dia|em|n[oa]|desde|de)$/.test(wordAt(tokens, index - 1));
    return {
      ...consumeDate(tokens, index, 1),
      fraction:
        /^\d+\/\d+$/.test(token.norm) &&
        !said &&
        month > 1 &&
        Number(match[1]) <= month,
      type: 'day',
      day: Number(match[1]),
      month,
      year: year ? Number(year.padStart(4, '20')) : undefined,
    };
  }
  return null;
}

/** dia 7, 7 de dezembro, dia 7 de dezembro de 2026, dia 7 do mês que vem */
function readWordedDate(tokens: Token[], today: DayKey): WrittenDate | null {
  for (const [index, token] of tokens.entries()) {
    const hasDia = wordAt(tokens, index - 1) === 'dia';
    // "dias 13 e 14", "dia 5 e 20", "10-15/7"
    const two = /^dias? \d{1,2} (e|a|ate) \d{1,2}$/;
    const several = two.test(phraseAt(tokens, index, 4)) ? 4 : 0;
    const range = /^\d{1,2}-\d{1,2}\/\d{1,2}$/.test(wordAt(tokens, index));
    if (several || range) {
      const lead = consumeDate(tokens, index, several || 1);
      return { ...lead, type: 'unclear', message: ASK_ONE_DATE };
    }
    const ofMonth =
      /^d[eo]$/.test(wordAt(tokens, index + 1)) &&
      monthNumber(wordAt(tokens, index + 2)) > 0;
    const day =
      (hasDia || ofMonth) && token.norm === 'primeiro'
        ? 1
        : Number(/^(\d{1,2})[oº°]?$/.exec(token.norm)?.[1] ?? Number.NaN);
    if (
      (hasDia || ofMonth) &&
      !token.used &&
      /^[a-z]/.test(token.norm) &&
      !day
    ) {
      if (countOf(token.norm) == null) continue;
      const count = wordAt(tokens, index + 1) === 'e' ? 3 : 1;
      const lead = consumeDate(tokens, index, count);
      const message = 'Escreva o dia em números, como "dia 5"';
      return { ...lead, type: 'unclear', message };
    }
    if (token.used || Number.isNaN(day)) continue;
    const linked = /^d[eo]$/.test(wordAt(tokens, index + 1));
    // "10 a 12 de dezembro"
    if (
      /^\d{1,2} (a|e|ate)$/.test(phraseAt(tokens, index - 2, 2)) &&
      linked &&
      monthNumber(wordAt(tokens, index + 2))
    ) {
      const lead = consumeDate(tokens, index - 2, 5);
      return { ...lead, type: 'unclear', message: ASK_ONE_DATE };
    }
    // "10 do 12"
    const spoken = Number(
      wordAt(tokens, index + 1) === 'do' &&
        /^(0?[1-9]|1[0-2])$/.exec(wordAt(tokens, index + 2))?.[0],
    );
    if (spoken) {
      const lead = consumeDate(tokens, index, 3);
      return { ...lead, type: 'day', day, month: spoken };
    }
    const named = linked ? index + 2 : hasDia ? index + 1 : -1;

    const offset = hasDia && linked ? monthOffsetAt(tokens, index + 2) : null;
    if (offset) {
      const { year, month } = shiftMonth(today, offset.delta);
      const lead = consumeDate(tokens, index, 2 + offset.count);
      return { ...lead, type: 'day', day, month, year };
    }

    const month = named < 0 ? 0 : monthNumber(wordAt(tokens, named));
    if (!hasDia && (!month || day > 31)) continue;
    let end = month ? named + 1 : index + 1;
    const written = month ? yearAt(tokens, end, today) : null;
    if (written) end = written.end;
    // "dia 5 do mês"
    if (!month && phraseAt(tokens, end, 2) === 'do mes') end += 2;
    else if (wordAt(tokens, end) === 'passado') end += 1;
    return {
      ...consumeDate(tokens, index, end - index),
      type: 'day',
      day,
      month: month || undefined,
      year: written?.year,
    };
  }
  return null;
}

/**
 * "a partir de janeiro", "em janeiro", "mês que vem", "01/2027". A month on
 * its own stays in the name: "aluguel de janeiro".
 */
function readMonth(tokens: Token[], today: DayKey): WrittenDate | null {
  for (const [index, { norm, used }] of tokens.entries()) {
    if (used) continue;
    const offset = monthOffsetAt(tokens, index);
    if (offset) {
      const { year, month } = shiftMonth(today, offset.delta);
      const lead = consumeDate(tokens, index, offset.count);
      return { ...lead, type: 'month', month, year };
    }

    const digits = /^(0?[1-9]|1[0-2])\/(20\d{2})$/.exec(norm);
    if (digits && !isReference(tokens, index)) {
      const lead = consumeDate(tokens, index, 1);
      return {
        ...lead,
        type: 'month',
        month: Number(digits[1]),
        year: Number(digits[2]),
      };
    }

    const month = monthNumber(norm);
    if (!month) continue;
    // "a partir do mês de janeiro"
    const named = matches(tokens, index - 2, ['mes', 'de']) ? index - 2 : index;
    const { start, ...lead } = leadBefore(tokens, named);
    const written = yearAt(tokens, index + 1, today);
    const end = written?.end ?? index + 1;
    const marked = Object.keys(lead).length > 0;
    // "mar", "set" and "dez" are other words too.
    const loose =
      !/^(mar|set|mai|out|dez)$/.test(norm) &&
      (/^(em|no)$/.test(wordAt(tokens, named - 1)) ||
        matches(tokens, end, ['que', 'vem']));
    if (!marked && !loose) continue;
    consume(tokens, named, index - named);
    consume(tokens, start, named - start);
    const after = consumeDate(tokens, index, end - index);
    return {
      ...lead,
      ...after,
      type: 'month',
      month,
      year: written?.year,
    };
  }
  return null;
}

/**
 * "tv 12x de 100 janeiro": the month left at the end may be the first one.
 * "parcela de janeiro" is a name.
 */
export function looseMonthAtEnd(tokens: Token[]) {
  const left = tokens.filter(({ used }) => !used);
  const last = left[left.length - 1];
  if (left.length < 2 || !last || last.norm.length < 4) return null;
  if (!monthNumber(last.norm) || wordAt(tokens, last.at - 1) === 'de') {
    return null;
  }
  return last.raw;
}

/** "à noite", "cedo" right after the day. */
function dayPartLength(tokens: Token[], index: number) {
  if (/^(cedo)$/.test(wordAt(tokens, index))) return 1;
  return /^(a|de|pela) (manha|tarde|noite)$/.test(phraseAt(tokens, index, 2))
    ? 2
    : 0;
}

function readWeekday(tokens: Token[]): WrittenDate | null {
  for (const [index, token] of tokens.entries()) {
    const match = WEEKDAY.exec(token.norm);
    if (token.used || !match) continue;
    let end = index + 1;
    // "sábado, feira 60": only the others are called "-feira".
    if (
      /^feiras?$/.test(wordAt(tokens, end)) &&
      !/^(sabado|domingo)$/.test(match[1]!)
    ) {
      end += 1;
    }
    const plain = !match[2] && end === index + 1;
    // "sexta da Ana" is a Friday, unlike a name: "Quinta da Boa Vista".
    const place =
      /^d[aeo]$/.test(wordAt(tokens, end)) &&
      wordAt(tokens, end + 1) !== 'semana' &&
      (index === 0 || /^\p{Lu}/u.test(token.raw));
    const ordinal = AFTER_ORDINAL.has(wordAt(tokens, end));
    if (plain && (place || ordinal)) continue;
    if (/^passad[oa]$/.test(wordAt(tokens, end))) end += 1;
    let next = false;
    if (/^proxim[oa]$/.test(wordAt(tokens, end))) {
      next = true;
      end += 1;
    }
    end += dayPartLength(tokens, end);
    const now = wordAt(tokens, end) === 'agora';
    const lead = consumeDate(tokens, index, end - index + (now ? 1 : 0));
    return {
      ...lead,
      next: next || lead.next,
      nearest: now || lead.nearest,
      type: 'weekday',
      weekday: WEEKDAY_NAMES.indexOf(match[1]!),
    };
  }
  return null;
}

function readRelativeDay(tokens: Token[]): WrittenDate | null {
  for (const [index, { norm, used }] of tokens.entries()) {
    if (used) continue;
    const found = relativeAt(tokens, index, norm);
    if (!found) continue;
    const { days, start } = found;
    const end = found.end + dayPartLength(tokens, found.end);
    return {
      ...consumeDate(tokens, start, end - start),
      type: 'relative',
      days,
    };
  }
  return null;
}

function relativeAt(tokens: Token[], index: number, norm: string) {
  const days = RELATIVE_DAYS.get(norm);
  // "sexta agora" is a Friday.
  const near = norm === 'agora' && WEEKDAY.test(wordAt(tokens, index - 1));
  if (days !== undefined && !near) {
    const of = wordAt(tokens, index - 1) === 'de' ? 1 : 0;
    const before = wordAt(tokens, index - 1 - of);
    const apart = before === 'depois' && days === 1;
    const further = /^ant(e|es|i|is)$/.test(before) && days === -1;
    return {
      days: apart ? 2 : further ? -2 : days,
      start: apart || further ? index - 1 - of : index,
      end: index + (wordAt(tokens, index + 1) === 'pouco' ? 2 : 1),
    };
  }

  // "há 3 dias", "3 dias atrás", "daqui a 10 dias"
  const count = countOf(norm);
  const unit = wordAt(tokens, index + 1);
  if (count == null || /^uteis$/.test(wordAt(tokens, index + 2))) return null;
  const here = leadInStart(tokens, index, wordSet('a uns umas')) - 1;
  if (/^(dias?|semanas?)$/.test(unit) && wordAt(tokens, here) === 'daqui') {
    const days = unit.startsWith('dia') ? count : count * 7;
    return { days, start: here, end: index + 2 };
  }
  if (!/^dias?$/.test(unit)) return null;
  const about = /^uns$/.test(wordAt(tokens, index - 1)) ? 1 : 0;
  const before = wordAt(tokens, index - 1 - about);
  // "a 2 dias" is how many people write "há 2 dias".
  const ago = /^(ha|faz|fazem|fazia|tem)$/.test(before) || before === 'a';
  // "boleto pra 30 dias", but not "comida pra 3 dias"
  if (/^(pra|para)$/.test(before) && count >= 15) {
    const first = leadInStart(
      tokens,
      index - 1,
      wordSet('a parcela primeira 1a 1ª'),
    );
    return { days: count, start: first, end: index + 2 };
  }
  const back = wordAt(tokens, index + 2) === 'atras';
  if (ago || back) {
    return {
      days: -count,
      start: index - about - (ago ? 1 : 0),
      end: index + (back ? 3 : 2),
    };
  }
  // "a primeira parcela em 30 dias"
  const first = [index - 3, index - 2, index - 1].find(
    (at) =>
      /^(primeir[ao]|1[aª])$/.test(wordAt(tokens, at)) &&
      /^(parcela ?)?(em|pra|para|com)?$/.test(
        phraseAt(tokens, at + 1, index - at - 1),
      ),
  );
  return first == null ? null : { days: count, start: first, end: index + 2 };
}

const SOME =
  '(uns|umas|alguns|algumas|varios|varias|poucos|poucas|muitos|muitas|quase|mais de)';
const MANY = `((${SOME} )?N|${SOME})`;
const HOLIDAY =
  '(natal|reveillon|carnaval|pascoa|feriado|feriadao|ano novo|semana santa)';
const PART = '(fim|final|finalzinho|comeco|comecinho|inicio|meio|meados)';

/**
 * "semana passada", "fim do mês", "quinto dia útil", "no natal": no day to
 * save. Months are read as MONTH and numbers as N.
 */
const VAGUE_DATES = [
  '\\S+ (dias uteis|dia util)',
  '(dias uteis|dia util)',
  'fim de semana passado',
  '(semana|ano) (passad[oa]|retrasad[oa]|atrasad[oa]|anterior|que vem|que passou)',
  '(ultim[oa]|proxim[oa]) (semana|ano)',
  '(outro dia|noite passada|em breve|daqui a pouco)',
  `outr[oa] (semana|mes|ano|${WEEKDAYS})`,
  `${WEEKDAYS} seguinte`,
  `(antes|depois) d[eo] ${HOLIDAY}`,
  'sexta([- ]feira)? santa',
  '((n|d)?es[st]es dias|N dia desses)',
  '(ultimo|primeiro|1[oº°]) dia do (mes|ano) (passado|anterior|atual)',
  '(ultimo|primeiro|1[oº°]) dia (do (mes|ano)|de MONTH)',
  `${PART} (d[eoa] (semana|mes)|do ano|de MONTH)`,
  'fds',
  `(ha|a|faz|fazem|fazia|tem|daqui|em|dentro de)( a| ate)? ${MANY} (dias?|semanas?)`,
  `(ha|faz|fazem|fazia|tem|daqui|dentro de)( a)? ${MANY} (mes|meses|anos?)`,
  `(${MANY} )?(dias?|semanas?|mes|meses|anos?) atras`,
  '(ha|faz|tem)( \\S+)? tempos?',
  `${WEEKDAYS} retrasad[oa]`,
  // "primeiro domingo do mês", "segunda sexta"
  `${ORDINAL} ${WEEKDAYS} d[eo] (mes|MONTH)`,
  `(?!ultim)${ORDINAL} ${WEEKDAYS}`,
  // "bebida no carnaval", unlike "roupa de carnaval"
  `(n[oa]|n?es[st][ea]) (vespera d[eo] |dia d[eo] |semana d[eo] )?${HOLIDAY}`,
  `(vespera|dia|${WEEKDAYS}) d[eo] ${HOLIDAY}`,
  'no dia d[ao]s \\S+',
].map((pattern) => new RegExp(`^${pattern}(?= |$)`));

function readVagueDate(tokens: Token[], today: DayKey): WrittenDate | null {
  for (const index of tokens.keys()) {
    if (wordAt(tokens, index) === '') continue;
    const words = phraseAt(tokens, index, 5)
      .split(' ')
      .map((word) =>
        monthNumber(word) ? 'MONTH' : countOf(word) == null ? word : 'N',
      )
      .join(' ');
    const vague = VAGUE_DATES.map((pattern) => pattern.exec(words)).find(
      (match) => match != null,
    )?.[0];
    if (!vague) continue;
    const lead = consumeDate(tokens, index, vague.split(' ').length);
    const ahead = lead.next || /que vem|proxim|^(em|daqui|dentro) /.test(vague);
    const [, month, day] = addDays(today, ahead ? 7 : -7).split('-');
    return {
      ...lead,
      type: 'unclear',
      message: `Escreva o dia, como ${day}/${month}`,
    };
  }
  return null;
}

/** "de agosto a dezembro", "entre agosto e dezembro": the app has no end of a repetition by month. */
function readMonthRange(tokens: Token[]): WrittenDate | null {
  for (const index of tokens.keys()) {
    if (!monthNumber(wordAt(tokens, index))) continue;
    const between = wordAt(tokens, index - 1) === 'entre';
    const to = wordAt(tokens, index + 1);
    if (!/^(a|ate)$/.test(to) && !(between && to === 'e')) continue;
    if (!monthNumber(wordAt(tokens, index + 2))) continue;
    const lead = consumeDate(
      tokens,
      index - (between ? 1 : 0),
      between ? 4 : 3,
    );
    return { ...lead, until: true, type: 'unclear', message: ASK_ONE_DATE };
  }
  return null;
}

/** "às 18h", "12:30" and other words that change no date. */
function dropClock(tokens: Token[]) {
  for (const index of tokens.keys()) {
    // "uber 100 esse mês" says no day.
    if (/^[nd]?es[st]e mes$/.test(phraseAt(tokens, index, 2))) {
      consumeDate(tokens, index, 2);
    }
    // "almoço 30 às 12", but not "paguei as 5 cervejas"
    const last = !/^[a-z]/.test(wordAt(tokens, index + 1));
    const part = /^da (manha|tarde|noite)$/.test(
      phraseAt(tokens, index + 1, 2),
    );
    if (
      (last || part) &&
      /^as (1?\d|2[0-3])$/.test(phraseAt(tokens, index - 1, 2))
    ) {
      consume(tokens, index - 1, part ? 4 : 2);
    }
    const written = /^\d{1,2}(:\d{2}|h(\d{2})?)$/.exec(wordAt(tokens, index));
    if (!written) continue;
    const at = /^(a|as)$/.test(wordAt(tokens, index - 1));
    // "estacionamento 2h" is how long it took.
    if (at || !/h$/.test(written[0])) {
      consume(tokens, at ? index - 1 : index, at ? 2 : 1);
    }
  }
}

function joinLeads(dates: WrittenDate[]): Lead {
  return {
    next: dates.some(({ next }) => next),
    due: dates.some(({ due }) => due),
    starting: dates.some(({ starting }) => starting),
    since: dates.some(({ since }) => since),
    first: dates.some(({ first }) => first),
    billed: dates.some(({ billed }) => billed),
    until: dates.some(({ until }) => until),
    nearest: dates.some(({ nearest }) => nearest),
  };
}

/** The most precise date written; the vaguer ones only leave the name. */
export function readDate(tokens: Token[], today: DayKey): WrittenDate | null {
  const readers = {
    slash: readSlashDate,
    worded: readWordedDate,
    relative: readRelativeDay,
    vague: readVagueDate,
    month: readMonth,
    weekday: readWeekday,
  };
  const range = readMonthRange(tokens);
  const read = Object.entries(readers).map(([name, reader]) => ({
    name,
    date: reader(tokens, today),
  }));
  const second = read
    .filter(({ name }) => !/^(vague|month)$/.test(name))
    .map(({ name }) => ({
      name,
      date: readers[name as keyof typeof readers](tokens, today),
    }));
  const all = [{ name: 'range', date: range }, ...read, ...second].flatMap(
    ({ name, date }) => (date ? [{ name, date }] : []),
  );
  // "paguei hoje a luz que vence dia 20": when it was due no longer matters.
  const paid = tokens.some(({ norm }) =>
    /^(paguei|pagamos|quitei|pag[oa]|recebi|recebemos)$/.test(norm),
  );
  const settled = paid && all.some(({ date }) => !date.billed);
  const kept = all.filter(({ date }) => !settled || !date.billed);
  const found = kept.map(({ date }) => date);
  const named = (wanted: string) =>
    kept.find(({ name }) => name === wanted)?.date ?? null;
  const [slash, worded, relative, vague, month, weekday] =
    Object.keys(readers).map(named);
  const again = kept.some(
    ({ name }, at) => kept.findIndex((other) => other.name === name) !== at,
  );
  dropClock(tokens);

  // "boleto 200 dia 20, vencimento": wherever it was written.
  let due = false;
  for (const [index, { used, norm }] of tokens.entries()) {
    if (used || !DUE_WORDS.has(norm)) continue;
    consume(tokens, leadInStart(tokens, index, wordSet('que com')));
    consume(tokens, index);
    due = true;
  }
  if (found.length === 0) return null;
  const lead = joinLeads(found);
  lead.due ||= due && !settled;
  lead.paid = paid && lead.billed;
  if (weekday?.type === 'weekday') lead.weekday = weekday.weekday;
  if (relative?.type === 'relative') lead.days = relative.days;

  if (lead.until) {
    return {
      ...lead,
      type: 'unclear',
      message: 'Escreva "12x", ou ajuste o fim no formulário',
    };
  }
  if (again) {
    return { ...lead, type: 'unclear', message: ASK_ONE_DATE };
  }
  // "mercado 80 10/12 dia 5", "todo dia 5 a partir de 10/01"
  if (
    slash?.type === 'day' &&
    worded?.type === 'day' &&
    (slash.day !== worded.day || worded.month != null)
  ) {
    return { ...lead, type: 'unclear', message: ASK_ONE_DATE };
  }
  const day = slash ?? worded;
  if (day?.type === 'day' && day.month == null && month?.type === 'month') {
    // "dia 10 a partir de janeiro"
    return { ...month, ...lead, type: 'day', day: day.day, everyMonth: true };
  }
  // "sexta da semana passada" can be two Fridays: the vague part wins.
  return { ...(day ?? relative ?? vague ?? month ?? weekday)!, ...lead };
}

function weekdayOf(day: DayKey) {
  return new Date(`${day}T00:00:00Z`).getUTCDay();
}

/** The date when the calendar has it (31/02 does not exist). */
function existingDay(year: number, month: number, day: number): DayKey | null {
  const key = formatDayKey({ year, month, day });
  return parseDayKey(key) ? key : null;
}

const NO_SUCH_DAY = 'Essa data não existe';
const ASK_REPEAT = 'Se repete, escreva "todo mês"';

export const NOT_IN_FUTURE = 'Uma despesa única não pode ser no futuro';

/** The last and the next "10/11", whichever the person meant. */
function askYear(day: number, month: number, today: DayKey, past = false) {
  const [dd, mm] = [day, month].map((part) => String(part).padStart(2, '0'));
  const thisYear = Number(today.slice(0, 4));
  const next = `${mm}-${dd}` < today.slice(5) ? thisYear + 1 : thisYear;
  const last = `${dd}/${mm}/${next - 1}`;
  return past
    ? `${NOT_IN_FUTURE}. Se foi em ${next - 1}, escreva ${last}`
    : `Qual ano? Escreva ${last} ou ${dd}/${mm}/${next}`;
}

export type ResolvedDate = {
  date: DayKey | null;
  issue: string | null;
  /** Said in the result when the month had to be assumed. */
  notice: string | null;
};

function resolved(date: DayKey | null, notice: string | null = null) {
  return { date, issue: date ? null : NO_SUCH_DAY, notice };
}

function refused(issue: string): ResolvedDate {
  return { date: null, issue, notice: null };
}

function askMonth(key: DayKey) {
  return `Qual mês? Escreva a data inteira, como ${key.slice(8)}/${key.slice(5, 7)}`;
}

/** Days after which "dia 10/11" is as likely to be the one that passed. */
const NEAR_DAYS = 184;

/** The next day that fits, for what is still to happen. */
function resolveAhead(
  { day, month }: { day: number; month?: number },
  today: DayKey,
): ResolvedDate {
  const thisYear = Number(today.slice(0, 4));
  if (month != null) {
    const date =
      [thisYear, thisYear + 1]
        .map((candidate) => existingDay(candidate, month, day))
        .find((key) => key != null && key >= today) ?? null;
    return date && date > addDays(today, NEAR_DAYS)
      ? refused(askYear(day, month, today))
      : resolved(date);
  }
  let skipped = false;
  for (let forward = 0; forward <= 2; forward += 1) {
    const target = shiftMonth(today, forward);
    const key = existingDay(target.year, target.month, day);
    // "dia 30" on 31/01 skips February: nobody means March without saying.
    if (key && key >= today) {
      return skipped ? refused(askMonth(key)) : resolved(key);
    }
    skipped ||= !key;
  }
  return resolved(null);
}

/** How long ago "3/10" still reads as a date before an installment. */
const RECENT_DAYS = 31;

type OneOffOptions = {
  /** "recebo", "vou pagar" */
  ahead: boolean;
  /** Money spent once cannot be in the future. */
  past: boolean;
};

export function resolveOneOffDate(
  written: WrittenDate | null,
  today: DayKey,
  options: OneOffOptions,
): ResolvedDate {
  const when = latestDate(written, today, options);
  const { date } = when;
  if (written?.paid && date && date > today) return resolved(today);
  if (!date || written?.type !== 'day') return when;
  // "sábado dia 12" when the 12th is a Sunday, "ontem dia 13" on the 15th.
  const { days, weekday } = written;
  const agrees =
    (weekday == null || weekdayOf(date) === weekday) &&
    (days == null || date === addDays(today, days));
  return agrees ? when : refused(ASK_ONE_DATE);
}

/**
 * One-offs already happened, so a date without a year is the latest one,
 * unless the sentence speaks of the future.
 */
function latestDate(
  written: WrittenDate | null,
  today: DayKey,
  { ahead: verbAhead, past }: OneOffOptions,
): ResolvedDate {
  if (!written) return resolved(today);
  if (written.type === 'unclear') return refused(written.message);
  if (written.starting || written.since) return refused(ASK_REPEAT);
  if (written.type === 'relative') {
    return resolved(addDays(today, written.days));
  }
  if (written.type === 'month') {
    const month = String(written.month).padStart(2, '0');
    return refused(`Escreva o dia, como 10/${month}`);
  }

  const ahead = verbAhead || written.next || written.due;
  if (written.type === 'weekday') {
    const back = (weekdayOf(today) - written.weekday + 7) % 7;
    if (back === 0 && written.nearest) return resolved(today);
    return resolved(addDays(today, ahead ? 7 - back : -(back || 7)));
  }

  const { day, month, year } = written;
  if (month != null && year != null) {
    return resolved(existingDay(year, month, day));
  }
  const thisYear = Number(today.slice(0, 4));
  const last =
    month == null
      ? null
      : ([thisYear, thisYear - 1]
          .map((candidate) => existingDay(candidate, month, day))
          .find((key) => key != null && key <= today) ?? null);
  const near = last != null && last >= addDays(today, -NEAR_DAYS);
  // "vencimento 10/07" on the 15th is the bill that was just due.
  const overdue = near && !verbAhead && !written.next;
  if (ahead && !overdue) return resolveAhead({ day, month }, today);
  if (month != null) {
    if (last && written.fraction && last < addDays(today, -RECENT_DAYS)) {
      return refused(
        `Se for parcela, escreva "parcela ${day}/${month}". Se for data, ${lastFull(day, month, today)}`,
      );
    }
    // "15/12" on the 14th: nobody notes down what happened a year ago.
    // 29/02 a day before it, in a leap year.
    if (!last && past && existingDay(thisYear, month, day)) {
      return refused(NOT_IN_FUTURE);
    }
    return last && !near
      ? refused(askYear(day, month, today, past))
      : resolved(last);
  }
  // At most two months in a row lack a day (31, or 30 around February).
  for (let back = 0; back <= 2; back += 1) {
    const target = shiftMonth(today, -back);
    const key = existingDay(target.year, target.month, day);
    if (!key || key > today) continue;
    if (back > 1) {
      // "dia 31" on 14/12 skips November: nobody means October without saying.
      return refused(askMonth(key));
    }
    const name = MONTH_LABELS[target.month]?.toLowerCase();
    return resolved(
      key,
      back > 0
        ? `Ficou em ${name}. Se for outro mês, escreva a data inteira.`
        : null,
    );
  }
  return resolved(null);
}

type Start =
  | { dayOfMonth: number; startsAt: DayKey; issue: null }
  | { dayOfMonth: null; startsAt: null; issue: string };

const TOO_FAR = 'Não dá para começar nessa data';
export const ALREADY_STARTED = 'Não dá para começar em mês passado';

/** First occurrence, with the same rule as the day / month of the full form. */
export function resolveStart(
  written: WrittenDate | null,
  frequency: ExpenseFrequency,
  now: Date,
  upcoming: boolean,
): Start {
  const today = todayKey(now);
  const refuse = (issue: string): Start => ({
    dayOfMonth: null,
    startsAt: null,
    issue,
  });
  if (written?.type === 'day') {
    const { startsAt } = startOf(written, frequency, now, upcoming);
    const { day, days, fraction, month, starting } = written;
    if (startsAt && days != null && startsAt !== addDays(today, days)) {
      return refuse(ASK_ONE_DATE);
    }
    // "tv 10x de 150 3/12" in July
    const far = startsAt && startsAt > addDays(today, RECENT_DAYS);
    if (fraction && far && !starting && written.year == null) {
      return refuse(`Se for data, escreva "dia ${day}/${month}"`);
    }
  }
  if (written?.weekday == null || written.type === 'weekday') {
    return startOf(written, frequency, now, upcoming);
  }
  // "toda segunda a partir de agosto": the first Monday from then on.
  const later =
    written.type === 'month' && written.month !== Number(today.slice(5, 7));
  const from: WrittenDate = later
    ? { ...written, type: 'day', day: 1 }
    : written;
  const start = startOf(from, frequency, now, upcoming);
  if (!start.startsAt) return start;
  const wait = (written.weekday - weekdayOf(start.startsAt) + 7) % 7;
  if (wait === 0) return start;
  const starts = written.starting || written.since;
  if (frequency !== 'semanal' || !starts) {
    return refuse(ASK_ONE_DATE);
  }
  const first = addDays(start.startsAt, wait);
  return startAtDay(Number(first.slice(8)), Number(first.slice(5, 7)), now);
}

function startAtDay(day: number, month: number, now: Date): Start {
  return {
    dayOfMonth: day,
    startsAt: buildScheduleStartsAt(day, month, { now }),
    issue: null,
  };
}

function startOf(
  written: WrittenDate | null,
  frequency: ExpenseFrequency,
  now: Date,
  upcoming: boolean,
): Start {
  const today = todayKey(now);
  const current = currentMonthKey(now);
  const { year, month: currentMonth } = parseMonthKey(current)!;
  const refuse = (issue: string): Start => ({
    dayOfMonth: null,
    startsAt: null,
    issue,
  });
  const startAt = (day: number, month: number) => startAtDay(day, month, now);

  if (written?.type === 'unclear') return refuse(written.message);
  if (written?.type === 'day' || written?.type === 'month') {
    const { month } = written;
    const day = written.type === 'day' ? written.day : Number(today.slice(8));
    const everyMonth = written.type === 'day' && written.everyMonth;
    if (day < 1 || day > 31) return refuse(NO_SUCH_DAY);
    if (month == null) {
      // Weekly items keep the weekday of this date, so it has to be real.
      if (frequency === 'semanal' && day > daysInMonth(year, currentMonth)) {
        return refuse(NO_SUCH_DAY);
      }
      const passed = day < Number(today.slice(8));
      const { next, starting, first } = written;
      return passed && (upcoming || next || starting || first)
        ? startAt(day, (currentMonth % 12) + 1)
        : startAt(day, currentMonth);
    }
    if (month < 1 || month > 12) return refuse(NO_SUCH_DAY);

    if (written.year != null) {
      const target = formatMonthKey(written.year, month);
      if (target < current) return refuse(ALREADY_STARTED);
    } else {
      const away = (month - currentMonth + 12) % 12;
      if (written.since && away > 0) return refuse(ALREADY_STARTED);
      // "10/11" in December is last month, never eleven months from now.
      const thisYear = month >= currentMonth;
      const starting = written.starting || written.first;
      const clear = thisYear
        ? away <= 6 || starting
        : away <= (starting ? 5 : 3);
      const last = daysInMonth(year, month);
      if (!clear) {
        return refuse(
          askYear(everyMonth ? Math.min(day, last) : day, month, today),
        );
      }
    }
    const start = startAt(day, month);
    const saved = start.startsAt!;
    if (
      written.type === 'day' &&
      !everyMonth &&
      Number(saved.slice(8)) !== day
    ) {
      return refuse(NO_SUCH_DAY);
    }
    return written.year != null && Number(saved.slice(0, 4)) !== written.year
      ? refuse(TOO_FAR)
      : start;
  }

  let first = today;
  if (written?.type === 'weekday') {
    const wait = (written.weekday - weekdayOf(today) + 7) % 7;
    first = addDays(today, wait || (written.next ? 7 : 0));
  } else if (written) {
    first = addDays(today, written.days);
  }
  // "ontem" on the 1st: repeat from this month on, never from last month.
  if (first.slice(0, 7) < today.slice(0, 7)) {
    if (frequency === 'mensal') {
      return startAt(Number(first.slice(8)), currentMonth);
    }
    first = addDays(first, 7);
  }
  return startAt(Number(first.slice(8)), Number(first.slice(5, 7)));
}
