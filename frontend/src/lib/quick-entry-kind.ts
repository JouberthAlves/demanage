import {
  BILLS,
  consume,
  dropPhrases,
  isBank,
  isBill,
  isDateWord,
  phrase,
  phraseAt,
  type Token,
  wordAt,
  wordSet,
} from '@/lib/quick-entry-tokens';

/**
 * Which way the money goes. Saving an income as an expense costs twice its
 * value, so anything that reads both ways is asked, never guessed. What no
 * rule here recognizes is taken as an expense and checked again at the end,
 * in quick-entry-doubts.
 */
export type Direction = {
  kind: 'expense' | 'income';
  /** "recebo", "vou pagar": the date written is still to come. */
  ahead: boolean;
  /** "vou", "tenho que": not even a repeating item started already. */
  upcoming: boolean;
  /** "parcelei", "dividi": the sentence has to say in how many times. */
  split: 'parcel' | 'divid' | 'rach' | null;
  issue: string | null;
  /** Whether a verb or a noun ("salário") said it, or nothing did. */
  told: 'verb' | 'noun' | null;
};

export const ASK_DIRECTION = 'Escreva "recebi" ou "paguei" no começo';
const ASK_ONE = 'Escreva uma coisa de cada vez';
const ASK_GIFT = 'Se foi dinheiro, escreva como "recebi 50 da Ana"';
const ASK_MOVED =
  'Se só mudou de conta, não precisa lançar. Se gastou, escreva "paguei"';

// ------------------------------------------------------------------- verbs

const INCOME_PAST =
  /^(receb(i|emos)|ganh(ei|amos)|(re)?vend(i|emos)|fatur(ei|amos)|lucr(ei|amos)|arrecad(ei|amos)|embolsei|entr(ou|aram)|ca(iu|iram)|pingou|rend(eu|eram)|(receb|vend)id[oa]s?|reembolsad[oa]|(pag|deposit|estorn|reembols)aram|(devolv|transfer)(er|ir)am)$/;
const EXPENSE_PAST = wordSet(
  'gastei gastamos paguei pagamos quitei comprei compramos parcelei parcelamos dividi dividimos rachei rachamos devolvi transferi mandei enviei passei torrei dei doei emprestei reembolsei enviado enviada',
);
/** They tell the story of an expense: "fui no cinema 40". */
export const SPENT = wordSet(
  'fui comi bebi almocei jantei lanchei abasteci guardei depositei investi apliquei perdi apostei joguei troquei renovei ajudei descontaram cobraram peguei coloquei botei contratei comecei assinei',
);
/** After "me": "João me pagou", "a mãe me deu", "Ana me fez um pix". */
const GAVE_ME =
  /^(pag|devolv|deposit|transfer|reembols|estorn|ressarc|restitu|mand|envi|repass|emprest|adiant|credit|quit|acert|pass|d)(ou|eu|iu|aram|eram|iram)$|^(paga|pagam|deposita|transfere)$/;
/** "o banco me cobrou 45", "João me vendeu a bike" */
const CHARGED_ME = /^(cobr|vend|cust|descont)(ou|eu|aram|eram)$/;
const GIVE_ME = wordSet('pagar devolver depositar transferir mandar dar');
const INCOME_INFINITIVE = wordSet('receber vender ganhar');
const EXPENSE_INFINITIVE = wordSet(
  'pagar comprar gastar comecar assinar contratar',
);
const AUXILIARIES = wordSet(
  'eu ja vou vamos vai vao irei preciso devo tenho ter quero a pra para',
);
const THEIRS = wordSet('vai vao');

type Verb = {
  kind: Direction['kind'];
  ahead: boolean;
  upcoming: boolean;
  /** Words of the verb: "vou receber", "me pagaram". */
  start: number;
  end: number;
  /** "a tv que vendi": describes the thing instead of saying what happened. */
  aside: boolean;
};

function verbAt(tokens: Token[], index: number): Verb | null {
  const word = wordAt(tokens, index);
  if (!word) return null;
  const toMe = wordAt(tokens, index - 1) === 'me';
  const infinitive = /[aei]r$/.test(word);
  let start = toMe ? index - 1 : index;
  let theirs = false;
  for (;;) {
    const before = wordAt(tokens, start - 1);
    const led = infinitive
      ? AUXILIARIES.has(before) ||
        /^(tenho|tinha|tem|ter) que$/.test(phraseAt(tokens, start - 2, 2))
      : /^(eu|ja)$/.test(before) ||
        (/d[oa]$/.test(word) && /^(fui|foi|foram)$/.test(before));
    if (!led) break;
    theirs ||= THEIRS.has(before);
    start -= 1;
  }

  const kindOf = (): { kind: Direction['kind']; ahead: boolean } | null => {
    const income = (ahead: boolean) => ({ kind: 'income' as const, ahead });
    const expense = (ahead: boolean) => ({ kind: 'expense' as const, ahead });
    if (infinitive) {
      if (toMe && GIVE_ME.has(word)) return income(true);
      if (start === index && index > 0) return null;
      if (INCOME_INFINITIVE.has(word)) return income(true);
      if (theirs) return /^(cair|entrar)$/.test(word) ? income(true) : null;
      return EXPENSE_INFINITIVE.has(word) ? expense(true) : null;
    }
    if (/^(recebo|cai|caem|entra|entram)$/.test(word)) return income(true);
    if (word === 'ganho' && start === 0) return income(true);
    if (/^(pago|gasto)$/.test(word) && start === 0) return expense(false);
    if (toMe && GAVE_ME.test(word)) {
      return income(/^(paga|pagam|deposita|transfere)$/.test(word));
    }
    if (toMe && CHARGED_ME.test(word)) return expense(false);
    if (toMe && phraseAt(tokens, index, 3) === 'fez um pix') {
      return income(false);
    }
    if (INCOME_PAST.test(word)) return income(false);
    // "pix enviado pela Ana" came in.
    const byThem = /^pel[oa]$/.test(wordAt(tokens, index + 1));
    if (EXPENSE_PAST.has(word) && !byThem) return expense(false);
    return null;
  };
  const found = kindOf();
  return (
    found && {
      ...found,
      upcoming: infinitive,
      start,
      end: index + 1,
      aside: !infinitive && wordAt(tokens, start - 1) === 'que',
    }
  );
}

// ------------------------------------------------------ sentences with no verb

const INCOME_NOUN =
  /^(salarios?|freelas?|freelances?|reembolsos?|estornos?|cashback|dividendos?|rendimentos?|aposentadoria|vendas?|restituic(ao|oes)|lucros?|proventos|ordenado|soldo|remuneracao|ressarcimentos?|recebimentos?|faturamento|renda|abono|bpc|holerite|contracheque)$/;
const EITHER_WAY_NOUN =
  /^(entradas?|mesada|pensao|comiss(ao|oes)|depositos?|emprestimos?|transferencias?|bonus|premios?|plr|ppr|adiantamentos?|auxilio|fgts|pis|pasep|inss|indenizacao|rescisao|devoluc(ao|oes)|ferias|bicos?|clientes?|estagio|quinzenas?|diarias?|cache|jcp|acertos?|premiac(ao|oes)|repasses?|plant(ao|oes)|trampos?|apurado|participacao|honorarios|ganhos|resgates?|retiradas?|saques?|pro-?labore|gratificac(ao|oes)|gorjetas|heranca|beneficios?|monitoria|terco|consignado|vr|va)$/;
/** Several words that may go either way. */
const EITHER_WAY =
  /^(pro labore|ajuda de custo|dinheiro extra|horas? extras?|ticket alimentacao|caixa do dia|extra ((d[aeo]|n[ao]) )?(bar|restaurante|buffet|evento|trabalho|\w+[ae]ria)|venda d[oa] (ze|seu|dona|tio|tia|esquina|bairro|rua)|bolsa (d[aeo] )?(estagio|auxilio|iniciacao|pibic|estudos?|capes|cnpq|fapesp|mestrado|doutorado|pesquisa|monitoria|faculdade|permanencia)|bolsa .*(tod[oa]s?|mensal)|vale( (alimentacao|refeicao|hoje|ontem|dia)|$)|renda fixa|gorjeta$|aulas? particular(es)?|licenca (maternidade|paternidade)|juros (d[aeo] )?(poupanca|cdb|tesouro|investimentos?|aplicac(ao|oes))|gorjeta .*client\w*|(pagamentos?|compras?) .*(client\w*|empresa|firma|quinzena|trabalho|patrao|salarios?|freelas?|vendas?)|(sinal|adiantado) .*client\w*|(pix|dinheiro|grana|ajuda) d[aeo]s?)( |$)/;
/** Wherever they are: "aluguel do meu inquilino", "shein estorno 89,90". */
const ELSEWHERE =
  /(^| )(inquilin[oa]s?|alugo|meu pagamento|salarios?|reembolsos?|estornos?|estornad[oa]s?|restituic(ao|oes)|aposentadoria|holerite|dividendos?|13[oº°]|(?<!\d )(entregas|corridas))( |$)|(^| )(?!(d[aeo]|n[ao]|pra|para) )\S+ venda( |$)/;
/** "entrada do show" is a ticket; nobody gets a loan every month. */
const BOUGHT =
  /^((emprestimo|consignado) .*(todo|mensal)|ferias (em|n[oa]s?|com)|entradas? ((d[eoa]|pr[oa]) )?(shows?|cinema|teatro|jogo|estadio|festa|balada|parque|museu|zoologico|circo|festival|evento|boate|clube|carro|moto|casa|ap|apto|apartamento|terreno|imovel)|diarias? .*(hotel|pousada|hostel|airbnb|resort|carro|faxina|faxineira|diarista|baba)|\S+ (pra|pro|para|pras|pros|aos?))( |$)/;
/** "salário do mês" is mine, "salário da diarista" is what I pay her. */
const WAGE = /^(salarios?|(13[oº°]?|decimo)( terceiro)?( salario)?)( |$)/;
const MY_WORK = wordSet(
  'mes trabalho emprego empresa servico prefeitura estado governo escola faculdade hospital marido esposa liquido bruto integral mensal semanal familia minimo caiu pix conta todo toda todos primeiro quinto ultimo fim final comeco inicio ref referente com pra para pelo pela maternidade',
);
/** What else "me deu um ...", "ganhei uma ..." can be and still be money. */
const MONEY =
  /^(pix|dinheiro|grana|aluguel|vale|notas?|parte|metade|valor|diferenca|resto|troco|divida|parcela|pagamento|servico|trabalho|extra|bolao|aposta|rifa|bingo|sorteio|loteria|raspadinha|mega|jogo|causa|processo|acao|bolsa|caucao|restante|seguro|gorjeta|horas?|13\S?)$/;
/** "pagamento da Ana" may be hers, "pagamento da luz" is mine. */
const THEIR_PAYMENT = phrase(
  `pagamento d[ao] (?!${BILLS} |${BILLS}$|diarista|faxin|baba|empregad|funcionari|dentista|medic|advogad|pedreiro|carro|moto|casa|curso|compra)\\S+`,
);
const DETERMINERS = wordSet('o a os as um uma meu minha meus minhas');

function isMoneyNoun(word: string) {
  return (
    MONEY.test(word) || INCOME_NOUN.test(word) || EITHER_WAY_NOUN.test(word)
  );
}

function isAmount(tokens: Token[], index: number) {
  return /^(r\$)?[\d.,]*\d(reais)?$|^(r\$|reais|real|mil)$/.test(
    wordAt(tokens, index),
  );
}

/** First word after `index` that is not the amount ("pix de 50 da Maria"). */
function wordPastAmount(tokens: Token[], index: number) {
  let at = index + 1;
  while (
    isAmount(tokens, at) ||
    (wordAt(tokens, at) === 'de' && isAmount(tokens, at + 1))
  ) {
    at += 1;
  }
  return at;
}

/** "seguro-desemprego", "vale-refeição" */
function apart(words: string) {
  return words.replace(/([a-z])-(?=[a-z])/g, '$1 ');
}

/** What the sentence is about: no "hoje", "todo dia 5" nor "800 reais do". */
function subjectOf(tokens: Token[]) {
  const words: string[] = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const word = wordAt(tokens, index);
    // "13 salário 2250", "13 2250"
    const next = wordAt(tokens, index + 1);
    const thirteenth =
      word === '13' && (next === 'salario' || isAmount(tokens, index + 1));
    if (!word || (isAmount(tokens, index) && !thirteenth)) continue;
    if (word === 'de' && isAmount(tokens, index + 1)) continue;
    const said =
      !DETERMINERS.has(word) &&
      !isDateWord(word) &&
      !/^(d[aeo]|n[ao]|em|tod[ao]s?|manha|tarde|noite|ant(e|es|i))$/.test(word);
    if (said || words.length > 0) words.push(word);
  }
  return apart(words.join(' '));
}

const WORK = phrase(
  '(servico|trabalho|faxina|conserto|frete|carreto|site|projeto)s?',
);

function kindOfNoun(tokens: Token[]): Direction['kind'] | 'likely' | null {
  // "veio 500 do INSS", "saiu a comissão 300", unlike "a luz veio 200"
  if (/^(veio|vieram|saiu|sairam)$/.test(wordAt(tokens, 0))) return null;
  // "fiz um bico 150" is income, "fiz a unha 50" is not: the verb goes away.
  const did = wordAt(tokens, 0) === 'fiz';
  // "fiz 250 no uber", unlike "fiz 2 exames 300", may be what I earned.
  const earned =
    did &&
    isAmount(tokens, 1) &&
    !/^[a-z]{3}/.test(wordAt(tokens, wordPastAmount(tokens, 0)));
  if (earned) return null;
  if (did) consume(tokens, 0);
  const subject = subjectOf(tokens);
  const said = apart(tokens.map((_, index) => wordAt(tokens, index)).join(' '));
  // "fiz um serviço pro João 200": who did it was paid.
  if (did && WORK.test(subject)) return null;
  if (did && /^(freela|(bico|extra|horas? extras?)( |$))/.test(subject)) {
    return 'income';
  }
  if (/(seguro desemprego|bolsa familia)/.test(said)) return 'income';
  if (EITHER_WAY.test(subject) || THEIR_PAYMENT.test(subject)) return null;

  const [noun = '', ...rest] = subject.split(' ');
  if (EITHER_WAY_NOUN.test(noun)) {
    return BOUGHT.test(subject) ? 'expense' : null;
  }
  const wage = WAGE.exec(subject)?.[0];
  if (wage) {
    const [who = ''] = subject
      .slice(wage.length)
      .replace(/^d[aeo]s? /, '')
      .split(' ');
    const mine =
      !/^[a-z]{3,}$/.test(who) ||
      MY_WORK.has(who) ||
      isDateWord(who) ||
      isBank(who);
    return mine ? 'income' : null;
  }
  if (INCOME_NOUN.test(noun)) {
    const toSomeone = /^(pra|pro|para|pras|pros|aos?)$/.test(rest[0] ?? '');
    return toSomeone && !noun.startsWith('freela') ? null : 'income';
  }
  // "descontaram 200 do salário" went out.
  return ELSEWHERE.test(said) && noun !== 'descontaram' ? null : 'likely';
}

// ---------------------------------------------------------------- odd uses

/** "caiu 50 da Ana", "o aluguel caiu 900", but not "celular caiu 300". */
function isThingMoving(tokens: Token[], verb: Verb) {
  if (!/^(cai|ca[ei]|entr)/.test(wordAt(tokens, verb.end - 1))) return false;
  const money = tokens.some(
    ({ norm }) =>
      INCOME_NOUN.test(norm) ||
      EITHER_WAY_NOUN.test(norm) ||
      /^(pix|dinheiro|grana|aluguel|vale|pagamento|13\S?)$/.test(norm),
  );
  const alone = tokens
    .slice(0, verb.start)
    .every(({ norm }) => /^(n?[oa]|\d.*)$/.test(norm) || isDateWord(norm));
  // "caiu 50 da Ana", but "caiu 300 conserto do celular"
  const at = wordPastAmount(tokens, verb.end - 1);
  const what = wordAt(tokens, at);
  // "caiu 99 da internet", "entrou 45 do ifood no cartão" went out.
  const sender = /^d[aeo]$/.test(what) ? wordAt(tokens, at + 1) : '';
  const charged =
    (isBill(sender) && !/^(aluguel|inss)$/.test(sender)) ||
    tokens.some(({ norm }) => /^(cartao|credito|debito|fatura)$/.test(norm));
  const account = phraseAt(tokens, verb.end, 2) === 'na conta';
  const amount =
    isAmount(tokens, verb.end) && (!/^[a-z]{4}/.test(what) || isDateWord(what));
  return charged || (!money && !(alone && (account || amount)));
}

/** "recebi a conta de luz 200" is a bill; "pizza 60 ganhei refri", nothing. */
function oddIncome(tokens: Token[], verb: Verb): string | null {
  if (isThingMoving(tokens, verb)) return ASK_DIRECTION;
  const word = tokens[verb.end - 1]!.norm;
  let next = verb.end;
  while (DETERMINERS.has(wordAt(tokens, next))) next += 1;
  const led = next > verb.end;
  const thing = wordAt(tokens, next);
  const isThing =
    /^[a-z]{3,}$/.test(thing) &&
    !/^(mais|quase|uns|que|com|por|pra|para|pel[oa]|d[ao]s)$/.test(thing) &&
    // "um dinheiro", "meu primeiro salário"
    !isMoneyNoun(thing) &&
    !isMoneyNoun(wordAt(tokens, next + 1)) &&
    !WAGE.test(phraseAt(tokens, next, 3)) &&
    !isBank(thing) &&
    !isDateWord(thing);
  // "me deu um celular de 900", "ganhei uma camisa 80": no money came in.
  const given =
    /^ganh/.test(word) ||
    tokens[verb.end - 2]?.norm === 'me' ||
    (/^receb/.test(word) && /^uma?$/.test(wordAt(tokens, next - 1)));
  if (given && (isThing || phraseAt(tokens, next, 2) === 'de presente')) {
    return ASK_GIFT;
  }
  // "ifood 60 recebi frio", "mercado 45,90 recebi em casa"
  const before = tokens
    .slice(0, verb.start)
    .some(({ norm, used }) => !used && /^[a-z]{3,}$/.test(norm));
  const place = /^(em|no|na)$/.test(thing) ? wordAt(tokens, next + 1) : thing;
  const aside =
    before &&
    /^[a-z]{3,}$/.test(place) &&
    !/^(pix|conta|pel[oa]|d[ao]s|tod[oa]s?|por)$/.test(place) &&
    !isBank(place) &&
    !isDateWord(place);
  const parcel =
    /^(cobranca|encomendas?|pacotes?|visitas?|compras?|pedidos?|mercadorias?|produtos?|entregas?)$/;
  const odd =
    parcel.test(thing) ||
    (isBill(thing) && !isMoneyNoun(thing)) ||
    // "recebi a pizza 45", unlike "recebi faxina 150"
    (led && isThing && /^receb/.test(word)) ||
    (/^(receb|ganh)/.test(word) && aside) ||
    tokens.some(({ norm }) => norm === 'desconto');
  return odd ? ASK_GIFT : null;
}

/** "devolvi 50 pro João" went out; "devolvi a camisa 80" may have come in. */
function oddExpense(tokens: Token[], verb: Verb): string | null {
  const word = wordAt(tokens, verb.end - 1);
  const next = wordAt(tokens, verb.end);
  const past = wordPastAmount(tokens, verb.end - 1);
  const from = /^d[ao]s?$/.test(wordAt(tokens, past));
  // "emprestei 45 do Lucas", "com a Ana", "no banco": says who lent it.
  const lender = /^(dinheiro |grana )?(d[aeo]s?|com|n[ao](?! pix))( |$)/;
  const lent = word === 'emprestei' && lender.test(phraseAt(tokens, past, 3));
  const back = /^(aos?|pr[ao]s?|para)$/.test(wordAt(tokens, past));
  if (lent || (word === 'devolvi' && !back)) return ASK_DIRECTION;
  if (from && /^(transferi|mandei|enviei|passei)$/.test(word)) return ASK_MOVED;
  // "dei aula particular 80": who teaches is paid.
  if (word === 'dei' && /^aulas?$/.test(next)) return ASK_DIRECTION;
  // "paguei 300 de recebimento", unlike "paguei o frete das vendas 40".
  let object = past;
  while (/^(d?[oae]s?|d?um|uma)$/.test(wordAt(tokens, object))) object += 1;
  return /^(recebimentos?|faturamento|vendas|lucro|rendimentos?|dividendos?)$/.test(
    wordAt(tokens, object),
  )
    ? ASK_ONE
    : null;
}

// ------------------------------------------------------------------ reader

/** "me devolveu os 150 que devia", "me pagou 50 de volta" */
const TAILS = phrase('de volta|(o )?que (me )?deviam?');

export function readDirection(tokens: Token[]): Direction {
  const nothing = {
    ahead: false,
    upcoming: false,
    split: null,
    issue: null,
    told: null,
  };
  const ask = (issue: string): Direction => ({
    ...nothing,
    kind: 'expense',
    issue,
  });

  const verbs = [...tokens.keys()]
    .map((index) => verbAt(tokens, index))
    .filter((verb) => verb != null);
  // "comprei bolo pra vender 100" says why, "vendi pra receber sexta" when.
  const happened = verbs.find(({ upcoming, aside }) => !upcoming && !aside);
  const isPurpose = ({ start, kind }: Verb) => {
    const lead = phraseAt(tokens, start, 2);
    const when = /(receber|pagar)$/.test(lead) && kind === happened?.kind;
    return /^(pra|para) /.test(lead) && !when;
  };
  const said = verbs.filter(
    (verb) => !verb.aside && !(happened && isPurpose(verb)),
  );
  // "paguei 300 do celular, caiu no chão": what fell is not money.
  const money = said.filter((verb) => !isThingMoving(tokens, verb));
  const known = money.length > 0 ? money : said;

  // "almoço que paguei", "aluguel que recebo", but not "a tv que vendi"
  const told = verbs.find(
    ({ kind, aside, start, end }) =>
      aside &&
      (kind === 'expense' ||
        (/^receb/.test(wordAt(tokens, end - 1)) &&
          isMoneyNoun(wordAt(tokens, start - 2)))),
  );
  const verb = known[0] ?? told;
  if (!verb) {
    if (verbs.length > 0) return ask(ASK_DIRECTION);
    const kind = tokens[0]?.raw.startsWith('+') ? null : kindOfNoun(tokens);
    if (!kind) return ask(ASK_DIRECTION);
    return kind === 'likely'
      ? { ...nothing, kind: 'expense' }
      : { ...nothing, kind, told: 'noun' };
  }

  if (known.some(({ kind }) => kind !== verb.kind)) return ask(ASK_ONE);
  const income = verb.kind === 'income';
  const odd = income
    ? oddIncome(tokens, verb)
    : known.map((each) => oddExpense(tokens, each)).find(Boolean);
  if (odd) return ask(odd);

  const word = wordAt(tokens, verb.end - 1);
  const start = verb.aside ? verb.start - 1 : verb.start;
  consume(tokens, start, verb.end - start);
  // "comprei e paguei 90 de pizza"
  for (const same of known) consume(tokens, same.start, same.end - same.start);
  if (income) {
    dropPhrases(tokens, TAILS);
    // "me pagou o aluguel" is "aluguel", "meu salário" is "salário"
    const owned =
      /^(meu|minha)$/.test(wordAt(tokens, verb.end)) &&
      INCOME_NOUN.test(wordAt(tokens, verb.end + 1));
    const led = verb.start > 0 && DETERMINERS.has(wordAt(tokens, verb.end));
    if (owned || led) consume(tokens, verb.end);
  }
  return {
    kind: verb.kind,
    // "vendi a bike, recebo sexta"
    ahead: known.some(({ ahead }) => ahead),
    upcoming: verb.upcoming,
    split: (/^(parcel|rach|divid)/.exec(word)?.[0] ??
      null) as Direction['split'],
    issue: null,
    told: 'verb',
  };
}
