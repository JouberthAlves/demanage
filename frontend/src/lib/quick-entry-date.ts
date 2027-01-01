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
  COUNT,
  COUNT_WORD,
  countOf,
  dropPhrases,
  findPhrase,
  isBill,
  matches,
  type Phrase,
  phrase,
  phraseAt,
  type Token,
  wordAt,
  wordSet,
} from '@/lib/quick-entry-tokens';
import { buildScheduleStartsAt } from '@/lib/schedule';
import type { ExpenseFrequency } from '@/types/finance';

export const WEEKDAY =
  /^(domingo|segunda|terca|quarta|quinta|sexta|sabado)s?(-feiras?)?$/;
const WEEKDAY_NAMES = 'domingo segunda terca quarta quinta sexta sabado'.split(
  ' ',
);

const ASK_FREQUENCY = 'Só dá para repetir toda semana ou todo mês';
export const ASK_EVERY =
  'Se repete, escreva "todo mês", "todo dia 5" ou "toda terça"';

export const WEEKDAYS = `(${WEEKDAY_NAMES.join('|')})`;
const ORDINAL =
  '((primeir|segund|terceir|quart|penultim|ultim)[oa]s?|[1-4][aªoº])';
const ORDINAL_WORD = phrase(ORDINAL);

/** "50 cada mês que vem" is a date, not a repetition. */
const EVERY =
  '(((toda|cada|por) semana|todas (as )?semanas|semanal(mente)?)|((todo|cada|por|ao) mes|todos (os )?meses|mensa(l|is)(mente)?)(?! que vem| passado))';
const REPEATS = phrase(`(de |a )?${EVERY}`);
/** "2x por semana" counts visits, not installments. */
const TIMES = phrase(
  `(em )?${COUNT}(x| x| vez| vezes) por (?<every>semana|mes)`,
);
/** The app cannot repeat these, even next to "toda segunda". */
const EVERY_OTHER = phrase(
  [
    '(dia|semana|mes|ano) sim (dia|semana|mes|ano) nao',
    // "toda primeira sexta do mês"
    `tod[oa]s?( [oa]s)? ${ORDINAL} ${WEEKDAYS}s?( do mes)?`,
  ].join('|'),
);
/** "todo ano", "a cada 15 dias", "quinzenal": nor these. */
const OTHER_FREQUENCY = phrase(
  `(a |de )?(${[
    'tod[oa]s?( [oa]s)? (dias?|anos?|quinzenas?|horas?|\\w+mestres?|\\d+\\S*)( dias?)?',
    '(por|cada) (ano|dia(?! \\d)|quinzena|hora|\\w+mestre)',
    '(semestr|trimestr|bimestr|quinzen|anu)(ais|al)(mente)?|diariamente',
    'cada \\S+ (dias|semanas|meses|anos)',
    'de (?<each>\\S+) em \\k<each> (dias|semanas|meses|anos)',
  ].join('|')})`,
);

/** The day is asked afterwards when it is "todo quinto dia útil". */
const EVERY_DAY = phrase(
  '(?<monthly>tod[oa]s?( [oa]s)?)(?= (dia (\\d{1,2}[oº°]?|primeiro)|\\S+ dia (util|do)|(fim|final|comeco|inicio) d[eo] mes)( |$))',
);
const EVERY_WEEKDAY = phrase(
  `tod[oa]s?( [oa]s)?(?= ${WEEKDAYS}s?(-feiras?)?( |$))|(as|aos|nas|nos)(?= ${WEEKDAYS}s(-feiras)?( |$))`,
);

export type WrittenFrequency = {
  frequency: ExpenseFrequency;
  /** Position of "por mês" and the like, to tell "100 por mês em 12x". */
  at: number | null;
  issue: string | null;
};

export function readFrequency(tokens: Token[]): WrittenFrequency {
  const take = (pattern: RegExp) => {
    const found = findPhrase(tokens, pattern);
    if (found) consume(tokens, found.start, found.end - found.start);
    return found;
  };
  if (take(EVERY_OTHER)) {
    return { ...readFrequency(tokens), issue: ASK_FREQUENCY };
  }
  const times = take(TIMES);
  if (times) {
    return {
      frequency: times.match.groups?.every === 'mes' ? 'mensal' : 'semanal',
      at: times.start,
      issue: countOf(times.match[2]!) === 1 ? null : ASK_FREQUENCY,
    };
  }
  const every = take(REPEATS);
  if (every) {
    // "mensal, todo dia 10"
    const day = findPhrase(tokens, phrase('tod[oa]s? dia'));
    if (day) consume(tokens, day.start);
    return {
      frequency: every.match[3] ? 'semanal' : 'mensal',
      at: every.start,
      issue: null,
    };
  }

  // "todo dia 15", "toda segunda", "às terças": the day itself is read later.
  const daily = take(EVERY_DAY) ?? take(EVERY_WEEKDAY);
  if (daily) {
    return {
      frequency: daily.match.groups?.monthly ? 'mensal' : 'semanal',
      at: null,
      issue: null,
    };
  }
  const other = take(OTHER_FREQUENCY);
  return { frequency: 'unica', at: null, issue: other ? ASK_FREQUENCY : null };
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
  /** "essa quarta", "quarta agora": today, or either side of it. */
  nearest?: boolean;
  /** Weekday written next to another date: "sábado dia 11". */
  weekday?: number;
  /** "ontem dia 13": how many days from today the other words say. */
  days?: number;
  /** "3/10": also how a bill writes the third of ten installments. */
  fraction?: boolean;
  /** "sexta passada": nobody means another one. */
  passed?: boolean;
  /** Where it starts in the sentence. */
  at?: number;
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
const MONTH_NAMES =
  'janeiro fevereiro marco abril maio junho julho agosto setembro outubro novembro dezembro'.split(
    ' ',
  );

/** Any of them inside a pattern. */
export const MONTH_WORD = `(${MONTH_NAMES.flatMap((name) => [name, name.slice(0, 3)]).join('|')})`;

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
const DUE = phrase('((que|com) )*(vence|vencer|vencendo|vencimento)');
/** "segunda via", "quinta parcela", "Quinta da Boa Vista": not a weekday. */
const AFTER_ORDINAL = wordSet(
  'via parcela mao vez temporada etapa fase pele opcao dose chamada serie linha camada demao unidade parte categoria basica',
);

/** "primeira parcela 10/01", "a 1ª dia 5" */
const FIRST = /^(primeir[ao]|proxim[ao]|1[aªoº])$/;
const FIRST_PART =
  /^(parcela|prestacao|mensalidade|cobranca|pagamento|vencimento|boleto)$/;

/** Words before a date, and what they add to it. */
const LEAD_INS: Array<[RegExp, Lead]> = [
  [/^proxim[oa]$/, { next: true }],
  [/^(primeir[ao]|1[aªoº]|parcelas)$/, { first: true }],
  [/^(vence|vencer|vencendo|vencimento)$/, { due: true, billed: true }],
  [/^(venceu|vencia|vencida|vencido)$/, { billed: true }],
  [/^(para|pra|pro)$/, { due: true }],
  [/^(comec(o|a|ar|ando)|inici(o|a|ando))$/, { starting: true }],
  [/^(desde|comecou)$/, { since: true }],
  [/^ate$/, { until: true }],
  [/^(n|d)?es[st][ae]$/, { nearest: true }],
];

function leadBefore(tokens: Token[], index: number): Lead & { start: number } {
  const lead: Lead & { start: number } = { start: index };
  for (;;) {
    const word = wordAt(tokens, lead.start - 1);
    const before = wordAt(tokens, lead.start - 2);
    const known = LEAD_INS.find(([pattern]) => pattern.test(word));
    if (/^(partir|contar|comecar|iniciar)$/.test(word) && before === 'a') {
      lead.starting = true;
      lead.start -= 1;
    } else if (FIRST_PART.test(word) && FIRST.test(before)) {
      lead.first = true;
      lead.start -= 1;
    } else if (known) Object.assign(lead, known[1]);
    // "até o dia 10"
    else if (word === 'o' && before === 'ate') lead.until = true;
    else if (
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

export const ASK_END = 'Escreva "12x", ou ajuste o fim no formulário';
const ASK_ONE_DATE = 'Escreva uma data só';
export const ASK_DAY = 'Escreva o dia, como "ontem", "dia 5" ou 10/12';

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
  return { ...lead, at: start };
}

function shiftMonth(today: DayKey, delta: number) {
  return parseMonthKey(addMonths(today.slice(0, 7), delta))!;
}

const DAY_31 = '(0?[1-9]|[12]\\d|3[01])[oº°]?|primeiro';
const MONTH = `(?<month>${MONTH_WORD})`;
const YEAR =
  '( (d[eo] )?(?<year>20[23]\\d|ano que vem|proximo ano|ano passado))?';
const MONTH_YEAR = phrase(`${MONTH}${YEAR}`);
const OTHER_MONTH =
  '(?<other>mes que vem|proximo mes|mes seguinte|mes passado|mes anterior|ultimo mes|mes retrasado)';

/** Month and year as they were written, or the ones "mês passado" means. */
function monthOf({ groups = {} }: RegExpExecArray, today: DayKey) {
  const { month = '', number, other, year, current } = groups;
  if (current) return shiftMonth(today, 0);
  if (other) {
    const back = /retrasad/.test(other) ? -2 : -1;
    const past = /passad|anterior|ultim|retrasad/.test(other);
    return shiftMonth(today, past ? back : 1);
  }
  const shift = /^\d/.test(year ?? '') ? 0 : year?.endsWith('passado') ? -1 : 1;
  const written =
    shift === 0 ? Number(year) : Number(today.slice(0, 4)) + shift;
  return {
    month: number ? Number(number) : monthNumber(month) || undefined,
    year: year ? written : undefined,
  };
}

/** "10/11", with zeros. */
function dayMonth(day: number, month: number) {
  return [day, month].map((part) => String(part).padStart(2, '0')).join('/');
}

/** The year of the latest "10/11" up to today. */
function lastYear(day: number, month: number, today: DayKey) {
  const [dd, mm] = dayMonth(day, month).split('/');
  return Number(today.slice(0, 4)) - (`${mm}-${dd}` <= today.slice(5) ? 0 : 1);
}

function lastFull(day: number, month: number, today: DayKey) {
  return `${dayMonth(day, month)}/${lastYear(day, month, today)}`;
}

/** "luz ref 11/2026", "das 11/2026": what it is about, not when it was paid. */
function isReference(tokens: Token[], index: number) {
  const before = wordAt(tokens, index - 1);
  if (/^(ref|referente|competencia)$/.test(before)) return true;
  return (
    !/^(em|desde|ate|dia|partir|comecando)$/.test(before) &&
    tokens.some(({ norm }) => isBill(norm) || norm === 'salario') &&
    !tokens.some(({ norm }) =>
      /^(\d+x|vezes|parcelas?|tod[oa]s?|mensal|partir)$/.test(norm),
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

/** 7/12, 7/12/26, 7/dez, 07-12, 7.12.2026 */
const DATE_FORMS = [
  /^(?<d>\d{1,2})\/(?<m>\d{1,2}|[a-z]{3,9})(\/(?<y>\d{4}|\d{2}))?$/,
  /^(?<d>\d{2})-(?<m>\d{2})(-(?<y>\d{4}|\d{2}))?$/,
  /^(?<d>0?[1-9]|[12]\d|3[01])-(?<m>0?[1-9]|1[0-2])$/,
  /^(?<y>20\d{2})-(?<m>\d{2})-(?<d>\d{2})$/,
  /^(?<d>\d{1,2})[.-](?<m>\d{1,2})[.-](?<y>20\d{2})$/,
  // "05.07" has the zero nobody writes in a price.
  /^(?<d>0[1-9])\.(?<m>0[1-9]|1[0-2])$/,
];

/** The day, month and year of "7/12", or null when it says something else. */
function slashAt(tokens: Token[], index: number, today: DayKey) {
  const { norm } = tokens[index]!;
  const before = wordAt(tokens, index - 1);
  // "dia 8.7", unlike "pão 8.7"
  const written =
    before === 'dia' ? norm.replace(/^(\d+)\.(\d+)$/, '$1/$2') : norm;
  const { d, m, y } =
    DATE_FORMS.map((form) => form.exec(written)?.groups).find(Boolean) ?? {};
  if (!d || !m) return null;
  const day = Number(d);
  const month = Number(m) || (/\d/.test(m) ? 0 : monthNumber(m));
  if (/[a-z]/.test(m)) return month ? { day, month, year: y } : null;
  // "conta de luz 11/26"
  const near = Math.abs(month - Number(today.slice(2, 4))) <= 1;
  if (month > 12 && near && isReference(tokens, index)) return null;
  if (y == null && isSize(tokens, index, day, month)) return null;
  // "parcela 3/12" counts installments; "em 3 parcelas 5/12", "primeira
  // parcela 5/12" and "10x, parcela 5/12" are dates.
  const which = wordAt(tokens, index - 2);
  const dated =
    FIRST.test(which) ||
    (countOf(which) != null && before === 'parcelas') ||
    day > month ||
    tokens.some((token) => /^\d+x$/.test(token.norm));
  return /^parcelas?$/.test(before) && !dated ? null : { day, month, year: y };
}

function readSlashDate(tokens: Token[], today: DayKey): WrittenDate | null {
  for (const [index, { norm, used }] of tokens.entries()) {
    const found = used ? null : slashAt(tokens, index, today);
    if (!found) continue;
    const { day, month, year } = found;
    const next = wordAt(tokens, index + 1);
    const said = /^(dia|em|n[oa]|desde|de)$/.test(wordAt(tokens, index - 1));
    // "camiseta infantil 4/6" is a size, "festa infantil 5/12" a date.
    const child =
      /^\d+\/\d+$/.test(norm) &&
      tokens.some((token) => /^(infantil|bebe)$/.test(token.norm));
    if (child || /^(1\/[2-5]|2\/3|3\/4)$/.test(norm)) {
      // "1/2 kg de carne" is a half; "1/2 pizza" could be February 1st.
      if (/^(kg|g|quilos?|kilos?|litros?|l|duzia)$/.test(next)) continue;
      const alone = /^[13]\/[24]$/.test(norm)
        ? next === '' || /^(r\$)?\d/.test(next)
        : !child && !/^d[eoa]s?$/.test(next);
      if (!alone && wordAt(tokens, index - 1) !== 'dia') {
        consumeDate(tokens, index, 1);
        const message = `Se for data, escreva ${lastFull(day, month, today)}. Se não, tire o ${norm}`;
        return { type: 'unclear', message };
      }
    }
    return {
      ...consumeDate(tokens, index, 1),
      fraction: /^\d+\/\d+$/.test(norm) && !said && month > 1 && day <= month,
      type: 'day',
      day,
      month,
      year: year ? Number(year.padStart(4, '20')) : undefined,
    };
  }
  return null;
}

/** "dias 13 e 14", "10 a 12 de dezembro", "10-15/7" */
const SEVERAL_DAYS = phrase(
  `dias? \\d{1,2} (e|a|ate) \\d{1,2}|\\d{1,2} (a|e|ate) \\d{1,2} d[eo] ${MONTH}|\\d{1,2}-\\d{1,2}/\\d{1,2}`,
);
const SPELLED_DAY = phrase(
  `dia (?!primeiro)${COUNT_WORD}( e ${COUNT_WORD})?|(${COUNT_WORD} e )?${COUNT_WORD} d[eo] ${MONTH}`,
);
/** dia 7, 7 de dezembro, dia 7 de dezembro de 2026, dia 7 do mês que vem */
const DAYS = [
  phrase(`(dia \\d{1,2}[oº°]?|(dia )?(${DAY_31})) d[eo] ${MONTH}${YEAR}`),
  phrase(`(dia )?(${DAY_31}) do (?<number>0?[1-9]|1[0-2])`),
  phrase(
    `dia (${DAY_31}|\\d{1,2}) (d[eo] ${OTHER_MONTH}|(?<current>(n|d)?es[st]e mes))`,
  ),
  phrase(`dia (${DAY_31}|\\d{1,2})( ${MONTH}${YEAR}| do mes| passado)?`),
];

function readWordedDate(tokens: Token[], today: DayKey): WrittenDate | null {
  const take = ({ start, end }: Phrase) =>
    consumeDate(tokens, start, end - start);
  const several = findPhrase(tokens, SEVERAL_DAYS);
  if (several) {
    return { ...take(several), type: 'unclear', message: ASK_ONE_DATE };
  }
  const spelled = findPhrase(tokens, SPELLED_DAY);
  if (spelled) {
    const message = 'Escreva o dia em números, como "dia 5"';
    return { ...take(spelled), type: 'unclear', message };
  }
  for (const pattern of DAYS) {
    const found = findPhrase(tokens, pattern);
    if (!found) continue;
    const [day] = found.match[0].replace('dia ', '').split(' ');
    return {
      ...take(found),
      type: 'day',
      day: day === 'primeiro' ? 1 : Number.parseInt(day!, 10),
      ...monthOf(found.match, today),
    };
  }
  return null;
}

/**
 * "a partir de janeiro", "em janeiro", "mês que vem", "01/2027". A month on
 * its own stays in the name: "aluguel de janeiro".
 */
function readMonth(tokens: Token[], today: DayKey): WrittenDate | null {
  const found =
    findPhrase(tokens, phrase(OTHER_MONTH)) ??
    findPhrase(tokens, phrase('(?<number>0?[1-9]|1[0-2])/(?<year>20\\d{2})'));
  const { number } = found?.match.groups ?? {};
  if (found && !(number && isReference(tokens, found.start))) {
    const { month, year } = monthOf(found.match, today);
    const lead = consumeDate(tokens, found.start, found.end - found.start);
    return { ...lead, type: 'month', month: month!, year };
  }
  for (const at of tokens.keys()) {
    if (!monthNumber(wordAt(tokens, at))) continue;
    // "a partir do mês de janeiro"
    const start = matches(tokens, at - 2, ['mes', 'de']) ? at - 2 : at;
    const written = MONTH_YEAR.exec(phraseAt(tokens, at, 5))!;
    const end = at + written[0].split(' ').length;
    const lead = leadBefore(tokens, start);
    const marked = Object.keys(lead).length > 1;
    // "mar", "set" and "dez" are other words too.
    const loose =
      !/^(mar|set|mai|out|dez)$/.test(wordAt(tokens, at)) &&
      (/^(em|no)$/.test(wordAt(tokens, start - 1)) ||
        matches(tokens, end, ['que', 'vem']));
    if (!marked && !loose) continue;
    const { month, year } = monthOf(written, today);
    return {
      ...consumeDate(tokens, start, end - start),
      type: 'month',
      month: month!,
      year,
    };
  }
  return null;
}
/** "à noite", "cedo" right after the day. */
function dayPartLength(tokens: Token[], index: number) {
  if (/^(cedo)$/.test(wordAt(tokens, index))) return 1;
  return /^(a|de|pela) (manha|tarde|noite)$/.test(phraseAt(tokens, index, 2))
    ? 2
    : 0;
}

/** "segunda via", "Quinta da Boa Vista": a name, not a day of the week. */
export function isOrdinal(tokens: Token[], index: number) {
  const next = wordAt(tokens, index + 1);
  return AFTER_ORDINAL.has(next) || /^d[aeo]$/.test(next);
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
    // "primeiro domingo", "último domingo do mês", "domingo de Páscoa"
    const which = ORDINAL_WORD.exec(wordAt(tokens, index - 1))?.[0];
    const of = phraseAt(tokens, end, 2);
    const holiday = /^d[eo] (natal|pascoa|carnaval|reveillon)$/.test(of);
    const ofMonth = /^d[eo] mes$/.test(of);
    if (holiday || (which && (ofMonth || !which.startsWith('ultim')))) {
      const lead = consumeDate(
        tokens,
        index,
        holiday || ofMonth ? end - index + 2 : 1,
      );
      return { ...lead, type: 'unclear', message: ASK_DAY };
    }
    const passed = /^passad[oa]$/.test(wordAt(tokens, end));
    if (passed) end += 1;
    end += dayPartLength(tokens, end);
    const now = wordAt(tokens, end) === 'agora';
    const lead = consumeDate(tokens, index, end - index + (now ? 1 : 0));
    return {
      ...lead,
      nearest: now || (lead.nearest && !passed),
      passed,
      type: 'weekday',
      weekday: WEEKDAY_NAMES.indexOf(match[1]!),
    };
  }
  return null;
}

const UNITS = '(dias?|semanas?)';
/** How many days from today, for the words that say it. */
const RELATIVE: Array<[RegExp, (days: number) => number]> = [
  [phrase('depois (de )?amanha'), () => 2],
  [phrase('ant(e|es|i|is) (de )?ontem'), () => -2],
  [phrase('amanha'), () => 1],
  [phrase('hoje|hj|agora( pouco)?|agorinha'), () => 0],
  [phrase('ontem'), () => -1],
  [phrase('anteontem'), () => -2],
  [phrase('trasantontem'), () => -3],
  [
    phrase(
      `daqui (a )?((uns|umas) )?(?<n>${COUNT}) (?<unit>${UNITS})(?! uteis)`,
    ),
    (days) => days,
  ],
  // "boleto pra 30 dias", "venda a 30 dias", but not "comida pra 3 dias"
  [
    phrase(
      '(a )?((primeira|1[aª]) )?(parcela )?(pra|para|a) (?<n>1[5-9]|[2-9]\\d|\\d{3}) dias(?! atras)',
    ),
    (days) => days,
  ],
  // "a 2 dias" is how many people write "há 2 dias".
  [
    phrase(
      `(ha|faz|fazem|fazia|tem|a) (uns )?(?<n>${COUNT}) (?<unit>${UNITS})( atras)?(?! uteis)`,
    ),
    (days) => -days,
  ],
  [phrase(`(uns )?(?<n>${COUNT}) (?<unit>${UNITS}) atras`), (days) => -days],
  // "a primeira parcela em 30 dias"
  [
    phrase(
      `(primeir[ao]|1[aª]) (parcela )?((em|pra|para|com) )?(?<n>${COUNT}) dias?`,
    ),
    (days) => days,
  ],
];

function readRelativeDay(tokens: Token[]): WrittenDate | null {
  for (const [pattern, daysOf] of RELATIVE) {
    const found = findPhrase(tokens, pattern);
    if (!found) continue;
    const { start, end, match } = found;
    // "sexta agora" is a Friday.
    if (match[0] === 'agora' && WEEKDAY.test(wordAt(tokens, start - 1))) {
      continue;
    }
    const { n = '', unit = '' } = match.groups ?? {};
    const days = countOf(n) ?? 0;
    return {
      ...consumeDate(tokens, start, end + dayPartLength(tokens, end) - start),
      type: 'relative',
      days: daysOf(unit.startsWith('semana') ? days * 7 : days),
    };
  }
  return null;
}

/**
 * "às 18h", "12:30" and "uber 100 esse mês" change no date; "almoço 30 às 12"
 * is an hour, unlike "paguei as 5 cervejas". "estacionamento 2h" is a name.
 */
const CLOCK = phrase(
  '(n|d)?es[st]e mes|as (1?\\d|2[0-3])( da (manha|tarde|noite)|(?! [a-z]))|as? \\d{1,2}h(\\d{2})?|(as? )?\\d{1,2}[h:]\\d{2}',
);

/** Whatever any of the dates says about the day. */
function joinLeads(dates: WrittenDate[]): Lead {
  const said = dates.flatMap((date) => Object.entries(date));
  return Object.fromEntries(said.filter(([, value]) => value === true));
}

/** The most precise date written; the vaguer ones only leave the name. */
export function readDate(tokens: Token[], today: DayKey): WrittenDate | null {
  const readers = [
    readSlashDate,
    readWordedDate,
    readRelativeDay,
    readMonth,
    readWeekday,
  ];
  // The second time around tells "sexta" from "sexta ou sábado".
  const all = [...readers, ...readers].flatMap((reader) => {
    const date = reader(tokens, today);
    return date ? [{ reader, date }] : [];
  });
  // "paguei hoje a luz que vence dia 20": when it was due no longer matters.
  const paid = tokens.some(({ norm }) =>
    /^(paguei|pagamos|quitei|pag[oa]|recebi|recebemos)$/.test(norm),
  );
  const settled = paid && all.some(({ date }) => !date.billed);
  const kept = all.filter(({ date }) => !settled || !date.billed);
  const found = kept.map(({ date }) => date);
  const [slash, worded, relative, month, weekday] = readers.map(
    (wanted) => kept.find(({ reader }) => reader === wanted)?.date ?? null,
  );
  const again = new Set(kept.map(({ reader }) => reader)).size < kept.length;
  dropPhrases(tokens, CLOCK);

  // "boleto 200 dia 20, vencimento": wherever it was written.
  const due = findPhrase(tokens, DUE) != null;
  dropPhrases(tokens, DUE);
  if (found.length === 0) return null;
  const lead = joinLeads(found);
  lead.due ||= due && !settled;
  lead.paid = paid && lead.billed;
  if (weekday?.type === 'weekday') lead.weekday = weekday.weekday;
  if (relative?.type === 'relative') lead.days = relative.days;

  if (lead.until) {
    return { ...lead, type: 'unclear', message: ASK_END };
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
  return { ...(day ?? relative ?? month ?? weekday)!, ...lead };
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
  const year = lastYear(day, month, today);
  const last = lastFull(day, month, today);
  return past
    ? `${NOT_IN_FUTURE}. Se foi em ${year}, escreva ${last}`
    : `Qual ano? Escreva ${last} ou ${dayMonth(day, month)}/${year + 1}`;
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

/** Days after which "dia 10/11" is as likely to be the one that passed. */
const NEAR_DAYS = 184;

/** "dia 20", without a month: the closest one before or after today. */
function closestDay(day: number, today: DayKey, step: 1 | -1): ResolvedDate {
  let skipped = false;
  // At most two months in a row lack a day (31, or 30 around February).
  for (let away = 0; away <= 2; away += 1) {
    const { year, month } = shiftMonth(today, away * step);
    const key = existingDay(year, month, day);
    if (key && (step > 0 ? key >= today : key <= today)) {
      // "dia 31" on 14/12 skips November: nobody means October without saying.
      if (skipped) {
        const written = dayMonth(day, month);
        return refused(`Qual mês? Escreva a data inteira, como ${written}`);
      }
      const name = MONTH_LABELS[month]?.toLowerCase();
      const passed = step < 0 && away > 0;
      return resolved(
        key,
        passed
          ? `Ficou em ${name}. Se for outro mês, escreva a data inteira.`
          : null,
      );
    }
    skipped ||= !key && (step > 0 || away > 0);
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
  // Written is when it was due.
  if (written?.paid && date) return resolved(today);
  // "paguei hoje a faxina de sexta", unlike "fiz ontem, recebo sexta"
  const settled = written?.type === 'relative' && !options.ahead;
  if (!date || !written || settled) return when;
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
    if (written.nearest && !ahead && back > 1) return refused(ASK_DAY);
    return resolved(addDays(today, ahead ? 7 - back : -(back || 7)));
  }

  const { day, month, year } = written;
  if (month != null && year != null) {
    return resolved(existingDay(year, month, day));
  }
  // "consórcio 300 12/60"
  if (written.fraction && month != null && month > 12) {
    return refused(`Se for parcela, escreva "parcela ${day}/${month}"`);
  }
  if (month == null) return closestDay(day, today, ahead ? 1 : -1);
  const thisYear = Number(today.slice(0, 4));
  const inYear = (candidate: number) => existingDay(candidate, month, day);
  const last = [thisYear, thisYear - 1]
    .map(inYear)
    .find((key) => key != null && key <= today);
  const near = last != null && last >= addDays(today, -NEAR_DAYS);
  // "vencimento 10/07" on the 15th is the bill that was just due.
  const overdue = near && !verbAhead && !written.next;
  if (ahead && !overdue) {
    const date = [thisYear, thisYear + 1]
      .map(inYear)
      .find((key) => key != null && key >= today);
    return date && date > addDays(today, NEAR_DAYS)
      ? refused(askYear(day, month, today))
      : resolved(date ?? null);
  }
  if (last && written.fraction && last < addDays(today, -RECENT_DAYS)) {
    return refused(
      `Se for parcela, escreva "parcela ${day}/${month}". Se for data, ${lastFull(day, month, today)}`,
    );
  }
  // "15/12" on the 14th: nobody notes down what happened a year ago.
  // 29/02 a day before it, in a leap year.
  if (!last && past && inYear(thisYear)) return refused(NOT_IN_FUTURE);
  return last && !near
    ? refused(askYear(day, month, today, past))
    : resolved(last ?? null);
}

type Start =
  | { dayOfMonth: number; startsAt: DayKey; issue: null }
  | { dayOfMonth: null; startsAt: null; issue: string };

function refuseStart(issue: string): Start {
  return { dayOfMonth: null, startsAt: null, issue };
}

function startAtDay(day: number, month: number, now: Date): Start {
  return {
    dayOfMonth: day,
    startsAt: buildScheduleStartsAt(day, month, { now }),
    issue: null,
  };
}

function startOn(date: DayKey, now: Date) {
  return startAtDay(Number(date.slice(8)), Number(date.slice(5, 7)), now);
}

const TOO_FAR = 'Não dá para começar nessa data';
export const ALREADY_STARTED = 'Não dá para começar em mês passado';

/** "sofá em 10x sexta" was bought last Friday, like any other purchase. */
function purchaseDay(written: WrittenDate | null, today: DayKey) {
  if (written?.type !== 'weekday' && written?.type !== 'relative') return null;
  const { next, due, starting, first } = written;
  if (next || due || starting || first) return null;
  return latestDate(written, today, { ahead: false, past: true });
}

/** First occurrence, with the same rule as the day / month of the full form. */
export function resolveStart(
  written: WrittenDate | null,
  frequency: ExpenseFrequency,
  now: Date,
  { upcoming, bought }: { upcoming: boolean; bought: boolean },
): Start {
  const today = todayKey(now);
  const purchase = bought ? purchaseDay(written, today) : null;
  if (purchase?.issue) return refuseStart(purchase.issue);
  if (purchase?.date && purchase.date.slice(0, 7) < today.slice(0, 7)) {
    return refuseStart(ALREADY_STARTED);
  }
  if (purchase?.date) return startOn(purchase.date, now);
  if (written?.type === 'day') {
    const { startsAt } = startOf(written, frequency, now, upcoming);
    const { day, days, fraction, month, starting } = written;
    // "tv 10x de 150 ontem dia 5"
    if (startsAt && days != null && startsAt !== addDays(today, days)) {
      return refuseStart(ASK_ONE_DATE);
    }
    // "tv 10x de 150 3/12" in July
    const far = startsAt && startsAt > addDays(today, RECENT_DAYS);
    if (fraction && far && !starting && written.year == null) {
      return refuseStart(`Se for data, escreva "dia ${day}/${month}"`);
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
    return refuseStart(ASK_ONE_DATE);
  }
  return startOn(addDays(start.startsAt, wait), now);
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
  const startAt = (day: number, month: number) => startAtDay(day, month, now);

  if (written?.type === 'unclear') return refuseStart(written.message);
  if (written?.type === 'day' || written?.type === 'month') {
    const { month } = written;
    const day = written.type === 'day' ? written.day : Number(today.slice(8));
    const everyMonth = written.type === 'day' && written.everyMonth;
    if (day < 1 || day > 31) return refuseStart(NO_SUCH_DAY);
    if (month == null) {
      // Weekly items keep the weekday of this date, so it has to be real.
      if (frequency === 'semanal' && day > daysInMonth(year, currentMonth)) {
        return refuseStart(NO_SUCH_DAY);
      }
      const passed = day < Number(today.slice(8));
      const { next, starting, first } = written;
      return passed && (upcoming || next || starting || first)
        ? startAt(day, (currentMonth % 12) + 1)
        : startAt(day, currentMonth);
    }
    if (month < 1 || month > 12) return refuseStart(NO_SUCH_DAY);

    if (written.year != null) {
      const target = formatMonthKey(written.year, month);
      if (target < current) return refuseStart(ALREADY_STARTED);
    } else {
      const away = (month - currentMonth + 12) % 12;
      if (written.since && away > 0) return refuseStart(ALREADY_STARTED);
      // "10/11" in December is last month, never eleven months from now.
      const thisYear = month >= currentMonth;
      const starting = written.starting || written.first;
      const clear = thisYear
        ? away <= 6 || starting
        : away <= (starting ? 5 : 3);
      const last = daysInMonth(year, month);
      if (!clear) {
        return refuseStart(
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
      return refuseStart(NO_SUCH_DAY);
    }
    return written.year != null && Number(saved.slice(0, 4)) !== written.year
      ? refuseStart(TOO_FAR)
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
  return startOn(first, now);
}
