import {
  consume,
  phraseAt,
  type Token,
  wordAt,
  wordSet,
} from '@/lib/quick-entry-tokens';

/**
 * Which way the money goes. Saving an income as an expense costs twice its
 * value, so anything that reads both ways is asked, never guessed.
 */
export type Direction = {
  kind: 'expense' | 'income';
  /** "recebo", "vou pagar": the date written is still to come. */
  ahead: boolean;
  /** "vou", "tenho que": not even a repeating item started already. */
  upcoming: boolean;
  /** "parcelei", "dividi": the sentence has to say in how many times. */
  split: 'parcelei' | 'dividi' | null;
  issue: string | null;
};

const ASK_DIRECTION = 'Escreva "recebi" ou "paguei" no começo';
const ASK_SETTLED = 'Escreva só o que você já pagou ou recebeu';
const ASK_ONE = 'Escreva uma coisa de cada vez';

const INCOME_PAST = wordSet(
  'recebi recebemos ganhei ganhamos entrou entraram caiu cairam pingou recebido recebida recebidos recebidas vendi vendemos pagaram devolveram depositaram transferiram reembolsaram estornaram',
);
const EXPENSE_PAST = wordSet(
  'gastei gastamos paguei pagamos comprei compramos parcelei parcelamos dividi dividimos rachei rachamos devolvi transferi mandei passei torrei dei doei emprestei',
);
/** "João pagou 50": to me or for me? Only "me pagou" says it. */
const SOMEONE_PAID = wordSet(
  'pagou devolveu depositou transferiu reembolsou estornou mandou mandaram enviou enviaram repassou emprestou chegou chegaram',
);
const GAVE_ME = wordSet('deu deram emprestaram passou passaram');
const CHARGED_ME = wordSet('vendeu cobrou cobraram');

const INCOME_INFINITIVE = wordSet('receber vender ganhar');
const EXPENSE_INFINITIVE = wordSet('pagar comprar gastar');
/** "vai cair", "vão me pagar": somebody else does it, the money is mine. */
const THEIR_INFINITIVE = wordSet('cair entrar');
const GIVE_ME_INFINITIVE = wordSet(
  'pagar devolver depositar transferir mandar dar passar',
);
const AUXILIARIES = wordSet(
  'eu ja vou vamos vai vao irei preciso devo tenho quero a pra para',
);

type Verb = {
  kind: Direction['kind'] | null;
  ahead: boolean;
  upcoming: boolean;
  /** Words of the verb: "vou receber", "me pagaram". */
  start: number;
  end: number;
  /** "a tv que vendi": describes the thing instead of saying what happened. */
  aside: boolean;
  denied: boolean;
};

function verbAt(tokens: Token[], index: number): Verb | null {
  const word = wordAt(tokens, index);
  if (!word) return null;
  const toMe = wordAt(tokens, index - 1) === 'me';
  const beforeMe = toMe ? index - 1 : index;

  const infinitive = /[aei]r$/.test(word);
  let start = beforeMe;
  while (
    infinitive
      ? AUXILIARIES.has(wordAt(tokens, start - 1)) ||
        (wordAt(tokens, start - 1) === 'que' &&
          /^(tenho|tinha|tem)$/.test(wordAt(tokens, start - 2)))
      : /^(eu|ja)$/.test(wordAt(tokens, start - 1))
  ) {
    start -= 1;
  }

  let kind: Verb['kind'] | undefined;
  let ahead = false;
  if (infinitive) {
    const led = start < beforeMe;
    const theirs = tokens
      .slice(start, beforeMe)
      .some(({ norm }) => norm === 'vai' || norm === 'vao');
    if (toMe && GIVE_ME_INFINITIVE.has(word)) kind = 'income';
    else if (!led && index > 0) return null;
    else if (INCOME_INFINITIVE.has(word)) kind = 'income';
    else if (theirs && THEIR_INFINITIVE.has(word)) kind = 'income';
    // "o João vai pagar 50" does not say whom.
    else if (EXPENSE_INFINITIVE.has(word)) kind = theirs ? null : 'expense';
    ahead = true;
  } else if (
    /^(recebo|cai|caem)$/.test(word) ||
    (word === 'ganho' && start === 0) ||
    (toMe && /^(paga|pagam|deposita|transfere)$/.test(word))
  ) {
    kind = 'income';
    ahead = true;
  } else if (/^(pago|gasto)$/.test(word) && start === 0) {
    kind = 'expense';
  } else if (INCOME_PAST.has(word)) kind = 'income';
  else if (EXPENSE_PAST.has(word)) kind = 'expense';
  else if (SOMEONE_PAID.has(word)) kind = toMe ? 'income' : null;
  else if (toMe && GAVE_ME.has(word)) kind = 'income';
  else if (toMe && CHARGED_ME.has(word)) kind = 'expense';
  // "Fulano fez um pix de 50": to me or to somebody else?
  else if (/^(fez|fizeram)$/.test(word)) {
    const sent = wordAt(tokens, index + 1) === 'um' ? index + 2 : index + 1;
    if (/^(pix|deposito)$/.test(wordAt(tokens, sent))) kind = null;
  }
  if (kind === undefined) return null;

  return {
    kind,
    ahead,
    upcoming: infinitive,
    start,
    end: index + 1,
    aside: !infinitive && wordAt(tokens, start - 1) === 'que',
    denied: /^(nao|nunca)$/.test(wordAt(tokens, start - 1)),
  };
}

// ------------------------------------------------------ sentences with no verb

const DETERMINERS = wordSet('o a os as um uma meu minha');
const INCOME_NOUNS = wordSet(
  'salario freela freelas freelance freelances reembolso estorno cashback dividendo dividendos rendimento rendimentos aposentadoria venda restituicao lucro',
);
const EITHER_WAY_NOUNS = wordSet(
  'entrada entradas mesada pensao comissao deposito emprestimo transferencia bonus premio plr adiantamento auxilio fgts indenizacao rescisao devolucao ferias bico',
);
const TO_SOMEONE = wordSet('pra pro para pras pros');
const FROM_SOMEONE = wordSet('da do das dos');
/** "salário do mês" is mine, "salário da diarista" is what I pay her. */
const MY_WORK = wordSet('mes trabalho emprego empresa servico');

/** First word after `index` that is not the amount ("pix de 50 da Maria"). */
function wordPastAmount(tokens: Token[], index: number) {
  const isAmount = (word: string) =>
    /^(r\$)?[\d.,]*\d(reais)?$/.test(word) || /^(r\$|reais|real)$/.test(word);
  let at = index + 1;
  while (
    isAmount(wordAt(tokens, at)) ||
    (wordAt(tokens, at) === 'de' && isAmount(wordAt(tokens, at + 1)))
  ) {
    at += 1;
  }
  return at;
}

function kindOfNoun(tokens: Token[]): Direction['kind'] | null {
  let index = 0;
  // "fiz um freela" is work done; "contratei um freela" is not.
  const did = wordAt(tokens, 0) === 'fiz';
  if (did) index = 1;
  while (DETERMINERS.has(wordAt(tokens, index))) index += 1;
  const noun = wordAt(tokens, index);
  const extraHours = /^horas? extras?$/.test(phraseAt(tokens, index, 2));
  if (did) {
    // "fiz um bico 150" is income, "fiz a unha 50" is not: the verb goes away.
    consume(tokens, 0);
    if (/^(freela|bico$|extra$)/.test(noun) || extraHours) return 'income';
    if (!INCOME_NOUNS.has(noun) && !EITHER_WAY_NOUNS.has(noun)) {
      return 'expense';
    }
  }
  if (extraHours) return null;

  const after = wordPastAmount(tokens, index);
  const next = wordAt(tokens, after);
  // "vale 500" may be the advance; "vale transporte 200" is bought.
  if (noun === 'vale' && next === '') return null;
  if (noun === 'pagamento' && /^client/.test(wordAt(tokens, after + 1))) {
    return null;
  }
  const thirteenth =
    /^13[oº°]$/.test(noun) ||
    (noun === 'decimo' && wordAt(tokens, index + 1) === 'terceiro');
  if (thirteenth) return 'income';
  if (INCOME_NOUNS.has(noun)) {
    if (noun.startsWith('freela')) return 'income';
    if (TO_SOMEONE.has(next)) return null;
    const theirs =
      noun === 'salario' &&
      FROM_SOMEONE.has(next) &&
      !MY_WORK.has(wordAt(tokens, after + 1));
    return theirs ? null : 'income';
  }
  // "férias na praia 3000" is a trip, "férias 3000" may be the pay.
  const trip = /^(em|n[oa]s?|com)$/.test(wordAt(tokens, index + 1));
  if (noun === 'ferias' && trip) return 'expense';
  if (EITHER_WAY_NOUNS.has(noun)) {
    return TO_SOMEONE.has(next) ? 'expense' : null;
  }
  // "pix da Maria 50" came from her; "pix do mercado 50" went to them.
  if (noun === 'pix' && FROM_SOMEONE.has(next)) return null;
  return 'expense';
}

// ---------------------------------------------------------------------- reader

/** "recebi a conta de luz 200" is a bill; "ganhei 10 de desconto", nothing. */
function isOddIncome(tokens: Token[], verb: Verb) {
  let next = verb.end;
  while (DETERMINERS.has(wordAt(tokens, next))) next += 1;
  return (
    /^(conta|boleto|fatura|multa|cobranca|encomenda|pacote|visita)$/.test(
      wordAt(tokens, next),
    ) || tokens.some(({ norm }) => norm === 'desconto')
  );
}

/** "devolvi 50 pro João" went out; "devolvi a camisa 80" may have come in. */
function isOddReturn(tokens: Token[], verb: Verb) {
  const next = wordAt(tokens, verb.end);
  return (
    wordAt(tokens, verb.end - 1) === 'devolvi' &&
    next !== '' &&
    !/^(r\$|\d)/.test(next) &&
    !TO_SOMEONE.has(next) &&
    next !== 'ao'
  );
}

export function readDirection(tokens: Token[]): Direction {
  const nothing = { ahead: false, upcoming: false, split: null, issue: null };
  const ask = (issue: string): Direction => ({
    ...nothing,
    kind: 'expense',
    issue,
  });

  const verbs = [...tokens.keys()]
    .map((index) => verbAt(tokens, index))
    .filter((verb) => verb != null);
  // "comprei mercadoria pra vender 100": what it is for, not what happened.
  const happened = verbs.some(({ upcoming, aside }) => !upcoming && !aside);
  const known = verbs.filter(
    ({ kind, aside, upcoming, start }) =>
      kind &&
      !aside &&
      !(happened && upcoming && /^(pra|para)$/.test(wordAt(tokens, start))),
  );
  if (known.some(({ denied }) => denied)) return ask(ASK_SETTLED);

  const verb =
    known[0] ?? verbs.find(({ kind, aside }) => kind === 'expense' && aside);
  if (!verb) {
    if (verbs.length > 0) return ask(ASK_DIRECTION);
    // "João me deve 50", "peguei 100 emprestado"
    if (
      tokens.some(({ norm }) =>
        /^(devo|deve|devem|devendo|cobrar|cobrei)$/.test(norm),
      )
    ) {
      return ask(ASK_SETTLED);
    }
    if (tokens.some(({ norm }) => /^emprestad[oa]$/.test(norm))) {
      return ask(ASK_DIRECTION);
    }
    const kind = tokens[0]?.raw.startsWith('+') ? null : kindOfNoun(tokens);
    return kind ? { ...nothing, kind } : ask(ASK_DIRECTION);
  }

  if (known.some(({ kind }) => kind !== verb.kind)) return ask(ASK_ONE);
  if (verb.kind === 'income' && isOddIncome(tokens, verb)) {
    return ask(ASK_DIRECTION);
  }
  if (isOddReturn(tokens, verb)) return ask(ASK_DIRECTION);

  const word = wordAt(tokens, verb.end - 1);
  const start = verb.aside ? verb.start - 1 : verb.start;
  consume(tokens, start, verb.end - start);
  if (verb.kind === 'income') {
    // "me devolveram 50 de volta"
    for (const index of tokens.keys()) {
      if (wordAt(tokens, index) !== 'de') continue;
      if (wordAt(tokens, index + 1) === 'volta') consume(tokens, index, 2);
    }
  }
  return {
    kind: verb.kind!,
    ahead: verb.ahead,
    upcoming: verb.upcoming,
    split: word.startsWith('parcel')
      ? 'parcelei'
      : /^(dividi|rach)/.test(word)
        ? 'dividi'
        : null,
    issue: null,
  };
}
