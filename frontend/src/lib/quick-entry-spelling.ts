/**
 * How people type on a phone: words glued to numbers, abbreviations and typos.
 * Everything here only rewrites the sentence, so that the readers of values,
 * dates and money direction deal with a single spelling.
 */

/** Left between "10x" and "15" of "10x15", which may be a size. */
export const JOINT = '\u2060';

/** Separates what people glue together: "mercado45,90", "dia7", "89,90/mês". */
export function unglue(text: string) {
  return (
    text
      .replace(/[\u2060\u200b]/g, '')
      .replace(/×/g, 'x')
      // "apartir de janeiro", "avista"
      .replace(/(^|\s)a(?=(?:partir|vista)(?:\s|$))/giu, '$1a ')
      .replace(/(^|\s)nu bank(?=\s|$)/giu, '$1nubank')
      // "10xsem juros", "5xno nubank", "5xx", "em 5v"; "2xl" is a size.
      .replace(/(\s\d{1,2})x+(?=\s|$)/giu, '$1x')
      .replace(/(\s\d{1,2}x)(?=\p{L}{3}|(?:de|no|na)\s|[cs]\/)/giu, '$1 ')
      .replace(/(\sem\s*\d{1,2})\s?v(?=\s|$)/giu, '$1x')
      // "100/mês", "100 p/mês", "100 p/ mês", "100 p mês"
      .replace(
        /(?:(?:^|\s)p\s*)?\/\s*(?=(?:m[eê]s|semana)(?:\s|$))/giu,
        ' por ',
      )
      .replace(/(^|\s)p\s+(?=(?:m[eê]s|semana)(?:\s|$))/giu, '$1por ')
      // "c/juros", "s/juros"
      .replace(/(^|\s)([cs]\/)(?=\p{L}{3})/giu, '$1$2 ')
      // "Rs 12", "rs12", "$12", "5x$12", "45$", "45 rs"
      .replace(/(^|\s)(?:rs\.?|\$)\s*(?=\d)/giu, '$1R$ ')
      .replace(/(\dx)\$\s*(?=\d)/giu, '$1 R$ ')
      .replace(/(\d)(?:r\$|\s?(?:\$|rs))(?=\s|$)/giu, '$1 reais')
      // "3 k", "3 mill", "25 cents", "8 mi"
      .replace(/(\d)\s*k(?:\s+mil)?(?=\s|$)/giu, '$1k')
      .replace(/(\d)\s?(?:m+i+l+|mli)(?=\s|$)/giu, '$1 mil')
      .replace(
        // "45 ct nubank" is short for the card.
        /(\d)\s?(?:cents?|ctv?s|ct(?!\s+\p{L})|centav\p{L}*)(?=\s|$)/giu,
        '$1 centavos',
      )
      .replace(/(\d)\s?mi(?=\s|$)/giu, '$1 milhões')
      // "10x = 1500"
      .replace(/(\dx)\s*=\s*(?=\d|r\$)/giu, '$1 total ')
      // "1 000", "3 099": nothing else is written like that.
      .replace(
        /(?<=^|\s|\$)[1-9]\d{0,2}(?:\s0\d{2})+(?=(?:,\d{1,2})?(?:\s|$))/g,
        (thousands) => thousands.replace(/\s/g, '.'),
      )
      // "45 ,90"
      .replace(/(\d)\s+([,.]\d{1,2})(?!\d)/g, '$1$2')
      .replace(/(^|\s)(dia|em|de|por|deu)(?=\d)/giu, '$1$2 ')
      // "2mil499", "12vezes", "5parcelas"
      .replace(/(\d)(?=mil(?!\p{L})|vez|ves|vz|par[cs]|prest)/giu, '$1 ')
      .replace(/(^|\s)(mil)(?=\d)/giu, '$1$2 ')
      // "150 x10", "x10 de 150"; a loose "x10" may be a model.
      .replace(/(\d\s+)x(\d{1,2})(?=\s|$)/giu, '$1$2x')
      .replace(/(^|\s)x(\d{1,2})(?=\s+de\s+(?:r\$\s*)?\d)/giu, '$1$2x')
      // 'tv 43"'
      .replace(/^([^"]*\d)\s?(?:"|''|”)(?=\s|$)/, '$1 polegadas')
      // "2ª feira", "10mar", "8 dez"
      .replace(
        /(^|\s)([2-6])\s?[aª][\s-]?feiras?(?=\s|$)/giu,
        (_all: string, space: string, day: string) =>
          `${space}${['segunda', 'terça', 'quarta', 'quinta', 'sexta'][Number(day) - 2]}-feira`,
      )
      .replace(
        /(^|\s)(0?[1-9]|[12]\d|3[01])[\s-]?(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)(?:eiro|ereiro|ço|co|il|o|ho|osto|embro|ubro)?(?=\s|$)/giu,
        '$1$2/$3',
      )
      // "12x89,90", "12xR$89,90", "100+50"; "foto 3x4" is a size.
      .replace(/(^|\s)(\d{1,3}x)(?=\d[\d.,]+(?:\s|$)|r\$)/giu, `$1$2${JOINT} `)
      .replace(/(\d)\+(?=\d|r\$)/giu, '$1 + ')
      .replace(
        /(\p{L})-?(?=(?:\d{1,3}(?:\.\d{3})+|\d+),\d{1,2}(?!\d))/gu,
        '$1 ',
      )
      // Not "1,50kg": units are short.
      .replace(/(\d,\d{2})(?=\p{L}{3})/gu, '$1 ')
  );
}

/** "td:todo hj:hoje" as a map from the first to the second. */
function wordMap(pairs: string) {
  return new Map(
    pairs.split(' ').map((pair) => pair.split(':') as [string, string]),
  );
}

const SHORT_FORMS = wordMap(
  'c/:com cred:credito deb:debito ont:ontem s/:sem p/:para td:todo tdo:todo tds:todos tda:toda tdas:todas vz:vezes vzs:vezes veis:vezes parc:parcelas pgto:pagamento pagto:pagamento venc:vencimento agr:agora antontem:anteontem trasanteontem:trasantontem q:que prox:proximo dps:depois tersa:terca',
);
const SHORT_WEEKDAYS = wordMap(
  'dom:domingo seg:segunda ter:terca qua:quarta qui:quinta sex:sexta sab:sabado terc:terca quin:quinta sext:sexta',
);

/** Misread, these change the date, the installments or the direction. */
const OFTEN_MISTYPED =
  'ontem anteontem domingo segunda quarta quinta sexta sabado amanha semana proximo proxima vezes parcelas juros reais recebi ganhei paguei vendi salario comissao rescisao reembolso estorno'.split(
    ' ',
  );
/** One letter away from those, and right as they are. */
const REAL_WORDS = new Set(
  'domino dominio sabao salado seguida quanta quita quina seta sesta parcela parcelar amanda aranha proximo proxima recebo recebe receba ganhe pague peguei reis sabido vozes solario venda vende vendo entorno estornou reembolsou'.split(
    ' ',
  ),
);

/** One letter missing, extra or changed, or two of them swapped. */
export function isTypo(word: string, right: string) {
  if (word === right || word[0] !== right[0]) return false;
  let start = 0;
  while (start < word.length && word[start] === right[start]) start += 1;
  let end = 0;
  const shared = Math.min(word.length, right.length) - start;
  while (
    end < shared &&
    word[word.length - 1 - end] === right[right.length - 1 - end]
  ) {
    end += 1;
  }
  const wrong = word.slice(start, word.length - end);
  const fixed = right.slice(start, right.length - end);
  const swapped = wrong.length === 2 && wrong === [...fixed].reverse().join('');
  return swapped || (wrong.length <= 1 && fixed.length <= 1);
}

/** "sab 75", "toda ter", but not "sex shop" nor "vou ter". */
function isShortWeekday(word: string, before: string, next: string) {
  if (/^(pra|para|vou|vai|quero|de|do|da|o|a|me)$/.test(before)) return false;
  // "sab padaria 12", but not "sex shop 80" nor "dom casmurro 30"
  const first = /^(|recebi|paguei|comprei|gastei|vendi)$/.test(before);
  const named =
    /^(sex (shop|toy|appeal)|dom (casmurro|quixote|juan|pedro|joao|bosco|helder|camilo|perignon))$/;
  if (first && !named.test(`${word} ${next}`)) return true;
  return (
    !/^[a-z]{3,}/.test(next) ||
    /^(passad[oa]|agora|que|feira|pix|nubank|inter|dia|dinheiro|boleto|cartao|credito|debito|por|parcelas?|prestacao)$/.test(
      next,
    ) ||
    /^(tod[oa]s?|e)$/.test(before)
  );
}

/** The usual spelling of a word already in lower case and without accents. */
export function respell(word: string, before: string, next: string) {
  const short = SHORT_FORMS.get(word);
  if (short) {
    const feminine = short === 'todo' && next === 'semana';
    return feminine ? 'toda' : short;
  }
  const [head = '', feira] = word.split('-');
  const weekday = SHORT_WEEKDAYS.get(head);
  if (weekday && feira === 'feira') return `${weekday}-feira`;
  if (weekday && word === head && isShortWeekday(word, before, next)) {
    return weekday;
  }
  // "mes pasado", "semana passda"
  const last = /^pas+a?d([oa])$/.exec(word);
  if (last) return `passad${last[1]}`;
  // "sem passada", "em dua vezes"
  if (word === 'sem' && /^(pas+ad|retrasad|que?$)/.test(next)) return 'semana';
  if (word === 'dua' && /^(vez|par|prest)/.test(next)) return 'duas';
  if (word.length < 4 || REAL_WORDS.has(word)) return word;
  const right = OFTEN_MISTYPED.find(
    (candidate) =>
      isTypo(word, candidate) &&
      // "quarto", "segundo" and "domingos" are other words.
      (!/a$/.test(candidate) || word.endsWith('a')) &&
      (word !== `${candidate}s` || candidate.endsWith('s')),
  );
  return right ?? word;
}

const MONTHS =
  '(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)';
/** Numbers that are part of a name, whatever they look like. */
const NAMED_NUMBERS = [
  // "av 9 de julho", "na 25 de março"
  new RegExp(
    `^(rua|r|av|avenida|praca|largo|travessa|rodovia|estrada|ponte|tunel|na|da) \\d{1,2} de ${MONTHS}`,
  ),
  /^(leve|pague|compre|ganhe) \d{1,2}\b/,
  /^[2-9] (em|por) 1( |$)(?!vez)/,
  /^(tamanho|tam|numero|n[º°]) \d+( |$)/,
  // "body 6 a 9 meses"
  /^\d{1,2} (a|ate) \d{1,2} (meses|anos)/,
];

/**
 * Positions of the numbers that no reader should look at, found in the words
 * of the sentence.
 */
export function namedNumbers(words: string[]) {
  const named = new Set<number>();
  for (const index of words.keys()) {
    const phrase = words.slice(index, index + 4).join(' ');
    const found = NAMED_NUMBERS.map((pattern) => pattern.exec(phrase)).find(
      (match) => match != null,
    );
    for (const offset of found?.[0].trim().split(' ').keys() ?? []) {
      if (/^\d/.test(words[index + offset]!)) named.add(index + offset);
    }
  }
  return named;
}
