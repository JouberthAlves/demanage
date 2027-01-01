import type { QuickEntryIssue } from '@/lib/quick-entry';
import {
  ASK_DIGITS,
  ASK_TOTAL,
  isMeasure,
  plain,
} from '@/lib/quick-entry-amount';
import {
  ASK_DAY,
  ASK_END,
  ASK_EVERY,
  isOrdinal,
  MONTH_WORD,
  monthNumber,
  WEEKDAY,
  WEEKDAYS,
  type WrittenDate,
} from '@/lib/quick-entry-date';
import { ASK_DIRECTION, type Direction, SPENT } from '@/lib/quick-entry-kind';
import { isTypo } from '@/lib/quick-entry-spelling';
import {
  BILLS,
  COUNT,
  COUNT_WORD,
  isBank,
  isBill,
  phrase,
  phraseAt,
  type Token,
  wordAt,
} from '@/lib/quick-entry-tokens';

/**
 * The last look at a sentence, whoever read it. A piece that nobody understood
 * ends up in the name while the defaults (once, today, money out) are saved:
 * a word of money, time or payment found there is asked instead.
 */

type Reading = {
  tokens: Token[];
  /** Value of each installment, or the whole of it. */
  cents: number;
  installments: number | null;
  repeats: boolean;
  income: boolean;
  /** "guardei 200 no nubank": the bank is where it went, not a card. */
  saved: boolean;
  /** How the person said which way the money went, if at all. */
  told: Direction['told'];
  when: WrittenDate | null;
  /** The date had to be looked for before today. */
  past: boolean;
  /** "dia 20" on the 14th became last month. */
  skipped: boolean;
  /** Names of the registered cards: "nubank", "inter". */
  cardWords: string[];
};

type Doubt = { field: QuickEntryIssue['field']; message: string };

/** Words that say something nobody read, and what to ask about them. */
type Rule = Doubt & {
  /** Anywhere in what is left of the sentence. */
  words: RegExp;
  /** Only right after the value: "350 cd", "20 euros". */
  afterValue?: RegExp;
  /** Whether this sentence is one where they matter. */
  when?: (reading: Reading) => boolean;
};

const ASK_SETTLED = 'Escreva só o que você já pagou ou recebeu';
const ASK_PAYMENT =
  'Escreva como pagou: "no pix", "no débito" ou "no cartão" com o nome dele';
const HOLIDAY =
  '(natal|reveillon|carnaval|pascoa|feriad(o|ao)|ano novo|semana santa)';
const MANY = `(${COUNT}|uns|umas|alguns|algumas|poucos|poucas)`;

/** "minha mãe deu 100", unlike "o mercado deu 100". */
const RELATIVE =
  '(mae|pai|avo|vo|vovo|irmaos?|irmas?|ti[oa]s?|prim[oa]|sogr[oa]|filh[oa]s?|maridos?|esposa|namorad[oa]|amig[oa]s?|chefe|patrao|patroa|padrinho|madrinha|vizinh[oa])';
/** "luz paga 187", "faxina paga 90": it is the thing that is paid. */
const PAID_THING = `(${BILLS}|compra|diarista|faxina|ta|esta|ja|foi)( |$)`;
/** "levei 100 no bolão", "juntei 200": mine, but which way? */
const KNOWN_EI = `(volei|hoquei|joquei|ponei|${[...SPENT].join('|')})( |$)`;

type More = { after?: string; when?: Rule['when'] };
const rule =
  (field: Doubt['field']) =>
  (message: string, words: string, { after, when }: More = {}): Rule => ({
    field,
    message,
    when,
    words: phrase(words),
    afterValue: after ? phrase(after) : undefined,
  });
/** "salário 3000", "estorno 80": money that comes in, or still will. */
const isDue = ({ told, income }: Reading) => told === 'noun' && income;
const amount = rule('amount');
const date = rule('date');
const kind = rule('kind');

const RULES: Rule[] = [
  // "mil e 200", "2 mil e meio", "50 reais e noventa"
  amount(
    ASK_DIGITS,
    'mil|milhao|milhoes|cem|cento|(duz|trez)entos|\\w+centos|quinhentos|vinte|trinta|(quar|cinqu|sess|set|oit|nov)enta',
    { after: `e (mei[oa]|poucos?|tantos|${COUNT_WORD})` },
  ),
  amount('Escreva só o valor, em reais', 'us?\\$|usd', {
    after: '(dolar|euro)\\w*|ct',
  }),
  amount('Escreva quanto você pagou, sem "metade"', 'metade|meio a meio'),
  amount(ASK_TOTAL, `cada(?! ${WEEKDAYS})|cda|unitari[oa]s?|unid|por pessoa`, {
    after:
      'cd|un|und|pc|kg|([oa]|por) (k|kg|kilo|quilo|l|litro|g|m|metro|pc|par|pct|un\\w*|duzia|hora|diaria|peca|pneu|pacote|caixa|cabeca)',
  }),
  amount('Escreva "2x de 100" ou só a sua parte', '(rach|divid)[ai]d[oa]s?'),
  amount('Lance a entrada e as parcelas separadas', 'entrada|sinal', {
    when: ({ installments }) => installments != null,
  }),
  amount(
    'Em quantas vezes? Escreva "12x de 100"',
    'parcelas|parcelad[oa]s?|vezes|prestacoes|(com|sem|c) juros|em meses',
    { after: '(parcela|prestacao)(?! \\d)' },
  ),
  // "aluguel 1500 fixo", "netflix 40 mês", "terapia 200 cada terça"
  rule('frequency')(
    ASK_EVERY,
    `tod[oa]s?|recorrente\\w*|sempre|cada ${WEEKDAYS}`,
    { after: 'fix[oa]|mes', when: ({ repeats }) => !repeats },
  ),
  date(ASK_END, `ate|${MONTH_WORD} (a|ate|e) ${MONTH_WORD}`),
  // "academia 100 por mês por 1 ano"
  date(ASK_END, `(por|durante) ${COUNT} (anos?|semestres?)`, {
    when: ({ repeats }) => repeats,
  }),
  // A time, but not which day: "em meados de abril", "freela 900 30 dias".
  date(
    ASK_DAY,
    [
      'ontem|hoje|amanha|anteontem|agora|venc\\w*',
      'atras|uteis|util|desses|n?es[st]es dias|fds|vespera|seg|qua|qui|sab|retrasad[oa]|anterior|seguinte|partir|daqui',
      `(fim|final|finalzinho|comeco|comecinho|inicio|meio|meados) d[eoa] (semana|mes|ano|${MONTH_WORD})`,
      '(primeiro|ultimo|1[oº]) dia|outro dia|noite passada|em breve|que vem|faz tempo',
      `(ha|faz|tem|em|com|dentro de)( ate)? (${MANY} )?${MANY} (dias?|semanas?|mes|meses|anos?)`,
      `(antes|depois) de ${MONTH_WORD}`,
      `(n[oa]|n?es[st][ea]|dia d[eo]|(antes|depois) d[eo]) ${HOLIDAY}`,
    ].join('|'),
    { after: '(prazo )?(1[5-9]|[2-9]\\d|\\d{3}) dias' },
  ),
  // "ainda não recebi 500", "emprestei 100 pro João que vai devolver sexta"
  kind(ASK_SETTLED, 'nao|nunca|vai|vao'),
  kind(
    ASK_SETTLED,
    'dev(e|em|endo|o|ia)|falt(a|ou|am|ando)|ia|promet\\w*|pendentes?|cobra(r|nca)|pagar|(ficou|ficaram) de|em aberto',
    { when: ({ told }) => told !== 'verb' },
  ),
  // "freela 800, o cliente paga dia 20"
  kind(ASK_SETTLED, 'pagam?', { when: isDue }),
  // "estorno negado 80", "salário atrasado 900": not here yet.
  kind(
    ASK_SETTLED,
    '(?!mercado|estado|marido|liquido|advogado|recebido|caido|creditado)\\w{3,}[ai]d[oa]|em analise|aberto|processando',
    {
      when: (reading) =>
        isDue(reading) &&
        !reading.tokens.some(({ norm }) => /^(vendas?|compra)$/.test(norm)),
    },
  ),
  // "comprei e cancelei", "netshoes 80 devolvido"
  kind(
    ASK_DIRECTION,
    '(cancel|devolv|estorn|reembols)(ei|i|ou|eu|aram|eram|[ai]d[oa])',
    { when: (reading) => !isDue(reading) },
  ),
  // Stems, so that no conjugation is missing: "receberei", "devolvida".
  kind(
    ASK_DIRECTION,
    [
      '(receb|transfer|devol|reembols|estorn|cancel|repass|resgat|ressarc|restitu|recuper|indeniz|saqu)\\w*',
      // Whatever somebody else did: "mandou", "bancou", "devolveram".
      '(?!subiu|museu|pneu|chapeu|trofeu|romeu)\\w{3,}[oei]u|(?!descontaram|cobraram)\\w{2,}[aei]ram|(envi|emprest|credit|deposit|liber)ad[oa]|pag[oa] (por|pel[oa])',
      'pag(ando|am|arei|aria)|manda|deposita|empresta(r)?|cobro|retirada|adiantamento|sac[ao]r?|fiz|me',
      '(pra|para) (mim|gente)|(fez|fizeram) (um )?(pix|deposito)',
      '(re)?vend(o|endo|er|em|emos)|na (minha )?conta(?! d[ea])',
      'pedi (pix |de |= |reais )*(pr[ao]|para)',
      '(pedi|peguei|contratei|tirei) (o |um |uma )?(emprestimo|vale|adiantamento|consignado|dinheiro|grana)',
      // "peguei 200 no caixa", but not "peguei 2 pizzas 80"
      '(consegui|peguei|pegamos|deram) =',
      `${RELATIVE} deu|(?!${KNOWN_EI})\\w{2,}ei`,
      `(?!${PAID_THING})[a-z]\\S* paga`,
      // "peguei de volta 300", unlike a ticket: "passagem de volta 320"
      '(?!passagem|viagem|voo|trecho|uber)[a-z]\\S* (= )?de volta',
    ].join('|'),
    { when: ({ told }) => !told },
  ),
];

/** Right after the value: "45 cada", "350 cd". */
function isAfterValue(tokens: Token[], index: number) {
  const before = tokens[index - 1];
  return (
    before != null &&
    before.used &&
    /\d$|^(reais|real|mil|centavos)$/.test(before.norm)
  );
}

function ruleDoubts(reading: Reading, index: number): Doubt[] {
  const { tokens } = reading;
  // Read or not, with "=" for the value.
  const here = tokens
    .slice(index, index + 5)
    .map(({ norm, used }) => (used && /\d$/.test(norm) ? '=' : norm))
    .join(' ');
  const after = isAfterValue(tokens, index);
  return RULES.filter(
    ({ words, afterValue, when }) =>
      (words.test(here) || (after && afterValue?.test(here))) &&
      (!when || when(reading)),
  );
}

// ---------------------------------------------------- words that need a look

/** Sizes, models, versions and ordinals: "40x60", "s23", "750ml", "1.0", "2ª". */
const NAMED_NUMBER =
  /^(#.*|\d+|\d+([.,]\d+)?x\d.*|\d+[/:-]\d+(\/\d+)?|\d\.\d|1x|\d+[ªº°%]|[a-z].*)$/;
/** "45r", "6x", "10c": letters of money or of installments, not of a unit. */
const GLUED_UNIT = /^\d+([.,]\d+)?(?!(r|re|rea|reai)$)[a-z][^,]*$/;
const MATH =
  /^(desconto|off|gorjeta|servico|juros|multa|taxa|acrescimo|garcom)$/;

/** "45r", ",9" and ".250" are pieces of a value, "6x" of installments. */
function numberDoubt({ tokens, cents }: Reading, index: number): Doubt | null {
  const { norm, raw } = tokens[index]!;
  const before = wordAt(tokens, index - 1);
  const ask = (message: string): Doubt => ({ field: 'amount', message });
  // "120 10%", "180 + 10%", "200 com 20% de desconto"; "chocolate 70%" is a name
  if (/^[+-]?\d+([.,]\d+)?%$/.test(norm)) {
    const named =
      /^inclus/.test(wordAt(tokens, index + 1)) ||
      (/^(?!mais|menos)[a-z]{4}/.test(before) &&
        !tokens.some((token) => MATH.test(token.norm)));
    return named ? null : ask('Escreva só o valor final, já com a conta feita');
  }
  // "6x celular 200", "3 x tênis 80"
  const times =
    norm === 'x'
      ? /^\d+$/.exec(before)?.[0]
      : /^(\d+)x(?![lg]+$|\d)/.exec(norm)?.[1];
  if (times && times !== '1') {
    return ask(`Escreva "${times}x de ${plain(cents)}" ou o valor total`);
  }
  const explained =
    !/\d/.test(norm) ||
    NAMED_NUMBER.test(norm) ||
    GLUED_UNIT.test(norm) ||
    isMeasure(tokens, index);
  return explained
    ? null
    : ask(
        `Não entendi "${raw}". Se o valor é ${plain(cents)}, escreva "R$ ${plain(cents)}"`,
      );
}

function timeDoubt(
  { tokens, installments }: Reading,
  index: number,
): Doubt | null {
  const { norm, raw } = tokens[index]!;
  const named = /^d[aeo]$/.test(wordAt(tokens, index - 1));
  const month = monthNumber(norm) > 0;
  if (month && installments && !named) {
    return { field: 'date', message: `Escreva "a partir de ${raw}"` };
  }
  const loose =
    // "compras do mês" says what they are.
    (/^(semana|mes|proxim[oa]|passad[oa])$/.test(norm) &&
      !named &&
      !(norm === 'mes' && isAfterValue(tokens, index)) &&
      !/^\d/.test(wordAt(tokens, index + 1))) ||
    (WEEKDAY.test(norm) && !isOrdinal(tokens, index)) ||
    // "45 dezembro", but not "luz de novembro" nor "iptu janeiro 200"
    (month && /\d$/.test(tokens[index - 1]?.norm ?? ''));
  return loose ? { field: 'date', message: ASK_DAY } : null;
}

/** "nubanck", "nuban": close enough to a registered card to be it. */
function isAlmostCard(word: string, cardWords: string[]) {
  return cardWords.some(
    (name) =>
      name.length > 5 &&
      word !== name &&
      (isTypo(word, name) ||
        (word.startsWith(name.slice(0, 4)) &&
          Math.abs(word.length - name.length) <= 2)),
  );
}

function paymentDoubt(
  { tokens, cardWords, income, saved }: Reading,
  index: number,
): Doubt | null {
  const { norm } = tokens[index]!;
  if (income) return null;
  const before = wordAt(tokens, index - 1);
  const next = wordAt(tokens, index + 1);
  const cued = !saved && /^(no|na|pelo|com)$/.test(before);
  const after = isAfterValue(tokens, index);
  // "cartão de visita", "crédito celular", "anuidade do cartão"
  const thing =
    (/^[a-z]/.test(next) &&
      phraseAt(tokens, index + 1, 2) !== 'de credito' &&
      !after &&
      (!cued || next === 'de')) ||
    (/^d[aeo]$/.test(before) && !isAfterValue(tokens, index - 1));
  const loose =
    norm === 'pix' ||
    (/^(credito|debito|cartao|cartoes)$/.test(norm) && !thing) ||
    (isBank(norm) && (cued || (!saved && after))) ||
    ['credito', 'debito'].some((word) => isTypo(norm, word)) ||
    isAlmostCard(norm, cardWords);
  if (loose) return { field: 'payment', message: ASK_PAYMENT };
  // "paguei a fatura 900" may be a card's, "fatura da Claro" is not.
  const alone = tokens.every(
    (token, at) =>
      at === index || token.used || !/^(?!d[aeo]$)[a-z]\w/.test(token.norm),
  );
  return /^faturas?$/.test(norm) && alone && cardWords.length > 0
    ? {
        field: 'payment',
        message: 'Escreva de quem é, como "fatura da Claro" ou "fatura Nubank"',
      }
    : null;
}

// ------------------------------------------------------------ whose day it is

const ASK_WHEN = 'Escreva só o dia em que pagou ou recebeu';
/** Delivery, trip, show or somebody else's payment, not this purchase. */
const COMING =
  /^(cheg|entreg|previs|retir|viaj|embarq|check|valid|marcad|agend|devolv|deposit|transfer|acerta|receber|recebimento|pagar|vem$|volta$|outr[oa]$)/;
/** "pago 100 pro Lucas sexta": not out yet. */
const NOT_YET = /^(pago|mando|dou|compro|gasto|envio|deposito|transfiro)$/;
const PAID_ON = /^(pag[oa]s?|atrasad[oa]|comprad[oa]s?|compra|data)$/;
/** Could be the second or the fifth of them: "pizza", "prestação". */
const COUNTED = /^(?!farmacia|academia|\w+[ae]ria$)\w{2,}(\wa|ao|ade|agem)$/;
const LINK = /^(com|n[ao]s?|d[aeo]s?|em|pr[ao]s?|para|pel[ao]|e|mais|aos?|a)$/;

/**
 * A day without its month is looked for before today, which is only right
 * when it says when the money moved.
 */
function whenDoubt(reading: Reading): Doubt | null {
  const { tokens, when, past, installments, repeats, income, told } = reading;
  if (when?.at == null || (repeats ? !installments : !past)) return null;
  if (when.next || when.due || when.starting || when.first) return null;
  const { at } = when;
  const ask = (message: string): Doubt => ({ field: 'date', message });
  const [of, before] = [wordAt(tokens, at - 2), wordAt(tokens, at - 1)];
  // "chega sexta", "ele paga sexta", "ingresso pro show de sábado"
  if (
    // "recebi 210 de entrega ontem" is the work.
    (COMING.test(before) && !(income && /^entreg/.test(before))) ||
    /^el[ea]s?$/.test(of) ||
    (tokens[at]!.norm === 'de' && before && /^(pr[ao]|para)$/.test(of)) ||
    (income && /^pag[oa]$/.test(before)) ||
    (!repeats && NOT_YET.test(tokens[0]!.norm))
  ) {
    return ask(ASK_WHEN);
  }
  const weekday = when.type === 'weekday';
  if (weekday ? when.passed : when.type !== 'day' || when.month != null) {
    return null;
  }
  const day = tokens.findIndex(({ norm }) => WEEKDAY.test(norm));
  const name = tokens[day]?.norm ?? '';
  // "segunda pizza 45": the second one, or bought on Monday?
  if (
    /^(segunda|quarta|quinta|sexta)$/.test(name) &&
    COUNTED.test(wordAt(tokens, day + 1))
  ) {
    return ask(`Se foi nesse dia, escreva "${name}-feira"`);
  }
  // "parcela da moto 489 dia 20" on the 14th is when it is due.
  const bill = !income && tokens.some(({ norm }) => isBill(norm));
  if (reading.skipped && bill && told !== 'verb' && when.type === 'day') {
    return ask(
      `Se repete, escreva "todo dia ${when.day}". Se já pagou, a data inteira`,
    );
  }
  // "amazon 89,90 nubank entrega sexta": it says something about the day,
  // unlike "almoço 30 com a Ana sexta" and "45 mercado sexta".
  const value = tokens
    .slice(0, at)
    .map(({ norm, used }) => used && /\d|^reais$/.test(norm))
    .lastIndexOf(true);
  const isWord = ({ norm, used }: Token) => !used && /^[a-z]/.test(norm);
  const thing = tokens.slice(value + 1, at).find(isWord)?.norm;
  const named = value >= 0 && tokens.slice(0, value).some(isWord);
  if (!named || !thing || LINK.test(thing)) return null;
  if (!income && (PAID_ON.test(thing) || isBill(thing))) return null;
  const full = weekday ? `"${name} passada"` : 'a data inteira';
  return ask(`Se pagou nesse dia, escreva ${full}. Se não, tire o dia`);
}

// -------------------------------------------------------------- the result

/** Longer than any plan people pay off: the count was read wrong. */
const MAX_INSTALLMENTS = 48;

/** What nobody writes that way: 200 installments of R$ 12. */
function resultDoubt(reading: Reading): Doubt | null {
  const { tokens, installments, cents, repeats } = reading;
  const count = installments ?? 0;
  if (count > MAX_INSTALLMENTS || count * 100 > cents) {
    return {
      field: 'amount',
      message: `São mesmo ${count} parcelas de ${plain(cents)}? Se sim, toque em "Ajustar" e escreva o valor`,
    };
  }
  // "faxina 150 terças-feiras" was read as the last one.
  const days = /^(segunda|terca|quarta|quinta|sexta|sabado)s(-feiras?)?$/;
  return !repeats && tokens.some(({ norm }) => days.test(norm))
    ? { field: 'frequency', message: ASK_EVERY }
    : null;
}

export function readDoubts(reading: Reading): QuickEntryIssue[] {
  const found = [
    resultDoubt(reading),
    ...reading.tokens.flatMap(({ used }, index) =>
      used
        ? []
        : [
            numberDoubt(reading, index),
            ...ruleDoubts(reading, index),
            timeDoubt(reading, index),
            paymentDoubt(reading, index),
          ],
    ),
  ].filter((doubt) => doubt != null);
  const late = found.length === 0 && whenDoubt(reading);
  if (late) found.push(late);
  // One question for each field.
  return found
    .filter(
      ({ field }, at) =>
        found.findIndex((other) => other.field === field) === at,
    )
    .map(({ field, message }) => ({ field, message, missing: false }));
}
