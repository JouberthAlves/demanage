import {
  consume,
  isBank,
  isDateWord,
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
  split: 'parcelei' | 'dividi' | 'rachei' | null;
  issue: string | null;
};

const ASK_DIRECTION = 'Escreva "recebi" ou "paguei" no começo';
const ASK_SETTLED = 'Escreva só o que você já pagou ou recebeu';
const ASK_ONE = 'Escreva uma coisa de cada vez';
const ASK_GIFT = 'Se foi dinheiro, escreva como "recebi 50 da Ana"';
const ASK_MOVED =
  'Se só mudou de conta, não precisa lançar. Se gastou, escreva "paguei"';

const INCOME_PAST = wordSet(
  'recebi recebemos ganhei ganhamos entrou entraram caiu cairam pingou recebido recebida recebidos recebidas vendi vendemos vendido vendida vendidos vendidas faturei faturamos lucrei lucramos embolsei arrecadei arrecadamos rendeu renderam reembolsado reembolsada pagaram devolveram depositaram transferiram reembolsaram estornaram',
);
const EXPENSE_PAST = wordSet(
  'gastei gastamos paguei pagamos quitei comprei compramos parcelei parcelamos dividi dividimos rachei rachamos devolvi transferi mandei passei torrei dei doei emprestei reembolsei enviado enviada',
);
/** "João pagou 50": to me or for me? Only "me pagou" says it. */
const SOMEONE_PAID = wordSet(
  'ressarciu ressarciram restituiu restituiram recuperei retirei puxei pagou devolveu depositou transferiu reembolsou estornou mandou mandaram enviou enviaram repassou emprestou adiantou adiantaram creditou creditaram quitou quitaram acertou acertaram chegou chegaram paga pagam sacaram saquei sacamos resgatei resgatamos',
);
const GAVE_ME = wordSet('deu deram emprestaram passou passaram');
/** "minha mãe deu 100", unlike "o mercado deu 100". */
const RELATIVE =
  /^(mae|pai|avo|vo|vovo|irmaos?|irmas?|ti[oa]s?|prim[oa]|sogr[oa]|filh[oa]s?|maridos?|esposa|namorad[oa]|amig[oa]s?|chefe|patrao|patroa|padrinho|madrinha|vizinh[oa]|clientes?|pais)$/;
/** "luz paga 187": it is the bill that is paid. */
const BILL =
  /^(contas?|luz|agua|energia|gas|internet|fatura|escola|faculdade|creche|academia|mensalidade|parcela|prestacao|multa|taxa|divida|compra|diarista|faxina)$/;
const CHARGED_ME = wordSet(
  'vendeu cobrou cobraram custou custaram saiu descontou descontaram',
);

const INCOME_INFINITIVE = wordSet('receber vender ganhar');
const EXPENSE_INFINITIVE = wordSet(
  'pagar comprar gastar comecar assinar contratar',
);
/** "vai cair", "vão me pagar": somebody else does it, the money is mine. */
const THEIR_INFINITIVE = wordSet('cair entrar');
const GIVE_ME_INFINITIVE = wordSet(
  'pagar devolver depositar transferir mandar dar passar',
);
const AUXILIARIES = wordSet(
  'eu ja vou vamos vai vao irei preciso devo tenho ter quero a pra para',
);

/** Who does it, money or a thing? "salário caiu 5000", "celular caiu". */
const MOVED = wordSet(
  'caiu cairam entrou entraram cai caem entra entram cair entrar',
);
const REPAIRS = wordSet(
  'conserto reparo tecnico dentista oficina troca medico',
);
/** "achei 50 na rua" is money, "achei a chave 50" is not. */
const GOT = wordSet('achei tirei consegui fiz peguei pegamos');
/** "peguei um vale 300", "contratei empréstimo 5000" */
const BORROWED = /^(emprestimo|vale|adiantamento|consignado|dinheiro|grana)$/;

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
  const participle = /^(vendid|reembolsad|recebid|enviad)[oa]s?$/.test(word);
  let start = beforeMe;
  while (
    infinitive
      ? AUXILIARIES.has(wordAt(tokens, start - 1)) ||
        (wordAt(tokens, start - 1) === 'que' &&
          /^(tenho|tinha|tem|ter)$/.test(wordAt(tokens, start - 2)))
      : /^(eu|ja)$/.test(wordAt(tokens, start - 1)) ||
        (participle && /^(fui|foi|foram)$/.test(wordAt(tokens, start - 1)))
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
    /^(recebo|cai|caem|entra|entram)$/.test(word) ||
    (word === 'ganho' && start === 0) ||
    (toMe && /^(paga|pagam|deposita|transfere)$/.test(word))
  ) {
    kind = 'income';
    ahead = true;
  } else if (/^(pago|gasto)$/.test(word) && start === 0) {
    kind = 'expense';
  } else if (INCOME_PAST.has(word)) kind = 'income';
  // "pix enviado pela Ana" came in.
  else if (word === 'enviado' && /^pel[oa]$/.test(wordAt(tokens, index + 1))) {
    kind = null;
  } else if (EXPENSE_PAST.has(word)) kind = 'expense';
  // "luz 187 paga", "luz tá paga 187"
  else if (
    word === 'paga' &&
    !toMe &&
    (BILL.test(wordAt(tokens, index - 1)) ||
      /^(ta|esta|ja|foi)$/.test(wordAt(tokens, index - 1)) ||
      (/^(|venc\w*|vence\w*)$/.test(wordAt(tokens, index + 1)) &&
        /\d$|^reais$/.test(wordAt(tokens, index - 1))))
  ) {
    return null;
  } else if (SOMEONE_PAID.has(word)) kind = toMe ? 'income' : null;
  else if (toMe && GAVE_ME.has(word)) kind = 'income';
  else if (
    GAVE_ME.has(word) &&
    (word.startsWith('pass') || RELATIVE.test(wordAt(tokens, index - 1))) &&
    isAmount(tokens, index + 1)
  ) {
    kind = null;
  } else if (toMe && CHARGED_ME.has(word)) kind = 'expense';
  // "tirei 200 no caixa", but not "fiz 2 exames 300"
  else if (GOT.has(word) && isAmount(tokens, index + 1)) {
    const next = wordAt(tokens, wordPastAmount(tokens, index));
    const thing = /^[a-z]{3,}$/.test(next) && !/^(com|pra|para)$/.test(next);
    if (!thing || FROM_SOMEONE.has(next) || isDateWord(next)) kind = null;
  } else if (/^(peguei|tirei|contratei)$/.test(word)) {
    const at = DETERMINERS.has(wordAt(tokens, index + 1)) ? 2 : 1;
    if (BORROWED.test(wordAt(tokens, index + at))) kind = null;
  }
  // "Fulano fez um pix de 50": to me or to somebody else?
  else if (/^(fez|fizeram)$/.test(word)) {
    const sent = wordAt(tokens, index + 1) === 'um' ? index + 2 : index + 1;
    if (/^(pix|deposito)$/.test(wordAt(tokens, sent))) {
      kind = toMe ? 'income' : null;
    }
  }
  // Any other verb of what somebody did to me: "me indenizou 90".
  else if (toMe && /([aeio]u|ram|^pix)$/.test(word)) kind = null;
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

const DETERMINERS = wordSet('o a os as um uma meu minha meus minhas');
const INCOME_NOUN =
  /^(salarios?|freelas?|freelances?|reembolsos?|estornos?|cashback|dividendos?|rendimentos?|aposentadoria|vendas?|restituic(ao|oes)|lucros?|proventos|ordenado|soldo|remuneracao|ressarcimentos?|recebimentos?|faturamento|renda|abono|bpc|holerite|contracheque)$/;
const EITHER_WAY_NOUN =
  /^(entradas?|mesada|pensao|comiss(ao|oes)|depositos?|emprestimos?|transferencias?|bonus|premios?|plr|ppr|adiantamentos?|auxilio|fgts|pis|pasep|inss|indenizacao|rescisao|devoluc(ao|oes)|ferias|bicos?|clientes?|estagio|quinzenas?|diarias?|cache|jcp|acertos?|premiac(ao|oes)|repasses?|plant(ao|oes)|trampos?|apurado|participacao|honorarios|ganhos|resgates?|retiradas?|saques?|pro-?labore|gratificac(ao|oes)|gorjetas|heranca|consignado|vr|va)$/;
/** These come in whatever is written before them: "shein estorno 89,90". */
const TELLING_NOUN =
  /^(salarios?|reembolsos?|estornos?|estornad[oa]s?|restituic(ao|oes)|aposentadoria|holerite|dividendos?|13[oº°])$/;
/** Two words that may go either way. */
const EITHER_WAY =
  /^(pro labore|ajuda de custo|dinheiro extra|ticket alimentacao|caixa do dia|extra (d[eo]|no) (bar|restaurante|buffet|evento|trabalho)|venda d[oa] (ze|seu|dona|tio|tia|esquina|bairro|rua)|bolsa (d[aeo] )?(estagio|estudos?|capes|cnpq|fapesp|mestrado|doutorado|pesquisa|monitoria|faculdade|permanencia)|vale (alimentacao|refeicao)|renda fixa|juros (d[aeo] )?(poupanca|cdb|tesouro|investimentos?|aplicac(ao|oes)))\b/;
/** "entrada do show" is a ticket; "entrada do carro", its down payment. */
const ENTRANCE =
  /^(shows?|cinema|teatro|jogo|estadio|festa|balada|parque|museu|zoologico|circo|festival|evento|boate|clube|carro|moto|casa|ap|apto|apartamento|terreno|imovel)$/;
/** Money that only comes in: next to "paguei" it says two things. */
const ONLY_INCOME = wordSet(
  'recebimento recebimentos faturamento vendas lucro rendimento rendimentos dividendo dividendos',
);
const SPENDING_NOUNS = wordSet(
  'pagamento pagamentos gasto gastos despesa despesas compra compras',
);
/** Names of benefits: "seguro" and "bolsa" alone are bought. */
const BENEFIT = /^(seguro desemprego|bolsa familia)$/;
/** "pagamento da empresa": the one who pays is not me. */
const PAYER = /^(client\w*|empresa|firma|quinzena|trabalho|patrao)$/;
const TENANT = /^(inquilin[oa]s?|alugo)$/;
/** A night somewhere or a day of cleaning is what I pay. */
const HIRED =
  /^(hotel|pousada|hostel|airbnb|resort|carro|faxina|faxineira|diarista|baba)$/;
/** What is left of "me deu um ...", "ganhei uma ..." that is money. */
const MONEY =
  /^(pix|dinheiro|grana|aluguel|vale|notas?|parte|metade|valor|diferenca|resto|troco|divida|parcela|pagamento|servico|trabalho|extra|bolao|aposta|rifa|bingo|sorteio|loteria|raspadinha|mega|jogo|causa|processo|acao|bolsa|13\S?)$/;
const TO_SOMEONE = wordSet('pra pro para pras pros');
const FROM_SOMEONE = wordSet('da do das dos');
/** "salário do mês" is mine, "salário da diarista" is what I pay her. */
const MY_WORK = wordSet(
  'mes trabalho emprego empresa servico liquido bruto integral mensal semanal familia minimo caiu pix conta todo toda todos primeiro quinto ultimo fim final comeco inicio ref referente',
);

function isAmount(tokens: Token[], index: number) {
  const word = wordAt(tokens, index);
  return (
    /^(r\$)?[\d.,]*\d(reais)?$/.test(word) ||
    /^(r\$|reais|real|mil)$/.test(word)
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

/** Past "hoje", "todo dia 5" and "800 reais do", which say nothing of it. */
function headAt(tokens: Token[], start: number) {
  let index = start;
  while (
    DETERMINERS.has(wordAt(tokens, index)) ||
    isDateWord(wordAt(tokens, index)) ||
    (isAmount(tokens, index) &&
      !/^13 salario$/.test(phraseAt(tokens, index, 2))) ||
    /^(d[aeo]|n[ao]|em|tod[ao]s?|manha|tarde|noite|ant(e|es|i))$/.test(
      wordAt(tokens, index),
    )
  ) {
    index += 1;
  }
  return index < tokens.length ? index : start;
}

/** "salário da diarista", "13º empregada": what I pay to somebody. */
function isPaidToSomeone(tokens: Token[], index: number) {
  const next = wordAt(tokens, index);
  const who = FROM_SOMEONE.has(next) ? wordAt(tokens, index + 1) : next;
  return (
    /^[a-z]{3,}$/.test(who) &&
    !/^(com|pra|para|pelo|pela)$/.test(who) &&
    !MY_WORK.has(who) &&
    !isDateWord(who) &&
    !isBank(who)
  );
}

function kindOfNoun(tokens: Token[]): Direction['kind'] | null {
  // "fiz um freela" is work done; "contratei um freela" is not.
  const did = wordAt(tokens, 0) === 'fiz';
  let index = headAt(tokens, did ? 1 : 0);
  const noun = wordAt(tokens, index);
  const extraHours = /^horas? extras?$/.test(phraseAt(tokens, index, 2));
  if (did) {
    // "fiz um bico 150" is income, "fiz a unha 50" is not: the verb goes away.
    consume(tokens, 0);
    if (/^(freela|bico$|extra$)/.test(noun) || extraHours) return 'income';
    if (!INCOME_NOUN.test(noun) && !EITHER_WAY_NOUN.test(noun)) {
      return 'expense';
    }
  }
  if (extraHours) return null;
  if (tokens.some((_, at) => BENEFIT.test(phraseAt(tokens, at, 2)))) {
    return 'income';
  }
  const says = (pattern: RegExp) =>
    tokens.some(({ norm }) => pattern.test(norm));
  // "pagamento do freela 500": mine or what I paid for one?
  if (
    (SPENDING_NOUNS.has(noun) &&
      (says(PAYER) ||
        says(INCOME_NOUN) ||
        wordAt(tokens, index - 1) === 'meu')) ||
    // Nobody buys a handbag every month.
    (noun === 'bolsa' && says(/^(tod[oa]s?|mensal)$/)) ||
    (noun === 'gorjeta' && says(/^client/)) ||
    says(TENANT) ||
    // "bicicleta venda 500", unlike "frete da venda 40"
    tokens.some(
      ({ norm }, at) =>
        at > index &&
        norm === 'venda' &&
        !/^(d[aeo]|n[ao]|pra|para)$/.test(wordAt(tokens, at - 1)),
    ) ||
    EITHER_WAY.test(phraseAt(tokens, index, 3))
  ) {
    return null;
  }

  // "13º salário", "décimo terceiro", "13 salário", "décimo 2250"
  const thirteenth = /^(13[oº°]?|decimo)$/.test(noun);
  while (thirteenth && /^(terceiro|salario)$/.test(wordAt(tokens, index + 1))) {
    index += 1;
  }
  const after = wordPastAmount(tokens, index);
  const next = wordAt(tokens, after);
  // "vale 500" may be the advance; "vale transporte 200" is bought.
  if (noun === 'vale' && (next === '' || isDateWord(next))) return null;
  if (thirteenth || INCOME_NOUN.test(noun)) {
    if (noun.startsWith('freela')) return 'income';
    if (TO_SOMEONE.has(next)) return null;
    const wage = thirteenth || noun === 'salario';
    return wage && isPaidToSomeone(tokens, after) ? null : 'income';
  }
  // "parte do salário", "shein estorno", but "descontaram 200 do salário"
  if (
    tokens.some(({ norm }) => TELLING_NOUN.test(norm)) &&
    !/^(descont|cobr)aram$/.test(noun)
  ) {
    return null;
  }
  // "férias na praia 3000" is a trip, "férias 3000" may be the pay.
  const trip = /^(em|n[oa]s?|com)$/.test(wordAt(tokens, index + 1));
  if (noun === 'ferias' && trip) return 'expense';
  if (EITHER_WAY_NOUN.test(noun)) {
    const of = FROM_SOMEONE.has(next) || next === 'de' ? after + 1 : after;
    const bought =
      (noun.startsWith('entrada') && ENTRANCE.test(wordAt(tokens, of))) ||
      (noun.startsWith('diaria') && says(HIRED));
    return bought || TO_SOMEONE.has(next) ? 'expense' : null;
  }
  // "pix da Maria 50" came from her; "pix do mercado 50" went to them.
  if (/^(pix|dinheiro)$/.test(noun) && FROM_SOMEONE.has(next)) return null;
  return 'expense';
}

// ---------------------------------------------------------------------- reader

function isMoneyNoun(word: string) {
  return (
    MONEY.test(word) || INCOME_NOUN.test(word) || EITHER_WAY_NOUN.test(word)
  );
}

/** "recebi a conta de luz 200" is a bill; "ganhei 10 de desconto", nothing. */
function oddIncome(tokens: Token[], verb: Verb): string | null {
  if (isThingMoving(tokens, verb)) return ASK_DIRECTION;
  let next = verb.end;
  while (DETERMINERS.has(wordAt(tokens, next))) next += 1;
  const thing = wordAt(tokens, next);
  // "me deu um celular de 900", "ganhei uma camisa 80": no money came in.
  const got = tokens[verb.end - 1]!.norm;
  const won = /^ganh/.test(got);
  const named = next > verb.end;
  if (
    (won ||
      (named && tokens[verb.end - 2]?.norm === 'me') ||
      (/^receb/.test(got) && /^uma?$/.test(wordAt(tokens, next - 1)))) &&
    ((/^[a-z]{3,}$/.test(thing) &&
      !/^(mais|quase|uns|que|com|por|pra|para|pel[oa]|d[ao]s)$/.test(thing) &&
      // "um dinheiro", "meu primeiro salário"
      !isMoneyNoun(thing) &&
      !isMoneyNoun(wordAt(tokens, next + 1)) &&
      !isDateWord(thing)) ||
      phraseAt(tokens, next, 2) === 'de presente')
  ) {
    return ASK_GIFT;
  }
  const odd =
    /^(contas?|boletos?|faturas?|multas?|cobranca|encomendas?|pacotes?|visitas?|compras?|pedidos?|mercadorias?|produtos?|entregas?)$/.test(
      thing,
    ) ||
    isAfterthought(tokens, verb, thing) ||
    tokens.some(({ norm }) => norm === 'desconto');
  return odd ? ASK_DIRECTION : null;
}

/** "pizza 60 ganhei refri", "ifood 60 recebi frio": the 60 went out. */
function isAfterthought(tokens: Token[], verb: Verb, thing: string) {
  if (!/^(receb|ganh)/.test(wordAt(tokens, verb.end - 1))) return false;
  const words = tokens
    .slice(0, verb.start)
    .filter(({ norm, used }) => !used && !isDateWord(norm));
  const before = words.length > 0;
  const named = words.some(({ norm }) => /^[a-z]{3,}$/.test(norm));
  const place = /^(em|no|na)$/.test(thing) && wordAt(tokens, verb.end + 1);
  if (place) {
    return (
      before &&
      !/^(pix|conta)$/.test(place) &&
      !isBank(place) &&
      !isDateWord(place)
    );
  }
  return (
    before &&
    /^[a-z]{3,}$/.test(thing) &&
    !/^(pix|pelo|pela|dos|das|tod[oa]s?|por)$/.test(thing) &&
    !isDateWord(thing) &&
    (named || (!INCOME_NOUN.test(thing) && !EITHER_WAY_NOUN.test(thing)))
  );
}

/** "caiu 50 da Ana", "o aluguel caiu 900", but not "celular caiu 300". */
function isThingMoving(tokens: Token[], verb: Verb) {
  if (!MOVED.has(wordAt(tokens, verb.end - 1))) return false;
  if (tokens.some(({ norm }) => REPAIRS.has(norm))) return true;
  const named = tokens.some(
    ({ norm }) =>
      INCOME_NOUN.test(norm) ||
      EITHER_WAY_NOUN.test(norm) ||
      /^(pix|dinheiro|grana|aluguel|vale|pagamento|13[oº°]?)$/.test(norm),
  );
  const before = tokens
    .slice(0, verb.start)
    .every(({ norm }) => /^(n?[oa]|\d.*)$/.test(norm) || isDateWord(norm));
  const account = /^na conta$/.test(phraseAt(tokens, verb.end, 2));
  return !named && !(before && (account || isAmount(tokens, verb.end)));
}

const MY_ACCOUNT =
  /^(poupanca|cofrinho|caixinha|reserva|conta|corretora|carteira|cdb|tesouro|investimentos?)$/;

/** "devolvi 50 pro João" went out; "devolvi a camisa 80" may have come in. */
function oddReturn(tokens: Token[], verb: Verb): string | null {
  const next = wordAt(tokens, verb.end);
  const word = wordAt(tokens, verb.end - 1);
  const from = wordPastAmount(tokens, verb.end - 1);
  if (FROM_SOMEONE.has(wordAt(tokens, from))) {
    // "emprestei 45 do Lucas" says who lent it.
    if (word.startsWith('emprest')) return ASK_DIRECTION;
    const mine = (at: number) =>
      MY_ACCOUNT.test(wordAt(tokens, at)) ||
      isBank(wordAt(tokens, at)) ||
      wordAt(tokens, at) === 'minha';
    const to = tokens.findIndex((_, at) => TO_SOMEONE.has(wordAt(tokens, at)));
    const away = to >= 0 && !mine(to + 1);
    if (mine(from + 1) && !away && /^(transferi|mandei|passei)$/.test(word)) {
      return ASK_MOVED;
    }
  }
  const thing =
    word === 'devolvi' &&
    next !== '' &&
    !/^(r\$|\d|ao$)/.test(next) &&
    !TO_SOMEONE.has(next);
  return thing ? ASK_DIRECTION : null;
}

/** "de volta", "os 150 que devia", "do freela na conta do inter" */
function dropTails(tokens: Token[]) {
  for (const index of tokens.keys()) {
    const words = phraseAt(tokens, index, 4);
    const tail =
      /^(de volta|(o )?que (me )?deviam?|na conta d[oa] \S+)(?= |$)/.exec(
        words,
      )?.[0];
    if (!tail) continue;
    const bank = !tail.startsWith('na') || isBank(tail.split(' ')[3]!);
    const named = tokens
      .slice(0, index)
      .some(({ norm, used }) => !used && /^[a-z]{3}/.test(norm));
    if (bank && (named || !tail.startsWith('na'))) {
      consume(tokens, index, tail.split(' ').length);
    }
  }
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
  const said = verbs.filter(
    ({ kind, aside, upcoming, start }) =>
      kind &&
      !aside &&
      !(happened && upcoming && /^(pra|para)$/.test(wordAt(tokens, start))),
  );
  // "paguei 300 do celular, caiu no chão": what fell is not money.
  const money = said.filter((verb) => !isThingMoving(tokens, verb));
  const known = money.length > 0 ? money : said;
  if (known.some(({ denied }) => denied)) return ask(ASK_SETTLED);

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
    // "João me deve 50", "peguei 100 emprestado"
    if (
      tokens.some(({ norm }) =>
        /^(devo|deve|devem|devendo|cobrar|cobrei|pendentes?|ia)$/.test(norm),
      ) ||
      tokens.some((_, at) => phraseAt(tokens, at, 2) === 'em aberto')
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
  const odd =
    verb.kind === 'income' ? oddIncome(tokens, verb) : oddReturn(tokens, verb);
  if (odd) return ask(odd);
  // "paguei 300 de recebimento", unlike "paguei o frete das vendas 40".
  let object = wordPastAmount(tokens, verb.end - 1);
  while (/^(d?[oae]s?|d?um|uma)$/.test(wordAt(tokens, object))) object += 1;
  if (verb.kind === 'expense' && ONLY_INCOME.has(wordAt(tokens, object))) {
    return ask(ASK_ONE);
  }

  const word = wordAt(tokens, verb.end - 1);
  const start = verb.aside ? verb.start - 1 : verb.start;
  consume(tokens, start, verb.end - start);
  // "comprei e paguei 90 de pizza"
  for (const same of known) consume(tokens, same.start, same.end - same.start);
  if (verb.kind === 'income') {
    dropTails(tokens);
    // "me pagou o aluguel" is "aluguel"
    const owned =
      /^(meu|minha)$/.test(wordAt(tokens, verb.end)) &&
      INCOME_NOUN.test(wordAt(tokens, verb.end + 1));
    if (
      owned ||
      (verb.start > 0 && DETERMINERS.has(wordAt(tokens, verb.end)))
    ) {
      consume(tokens, verb.end);
    }
  }
  return {
    kind: verb.kind!,
    ahead: verb.ahead,
    upcoming: verb.upcoming,
    split: word.startsWith('parcel')
      ? 'parcelei'
      : word.startsWith('rach')
        ? 'rachei'
        : word.startsWith('dividi')
          ? 'dividi'
          : null,
    issue: null,
  };
}
