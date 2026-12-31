# plans.md — Roadmap deManage

## Correção de valores e exclusões contábeis — 02/11/2026

- [x] Permitir corrigir valor e/ou data de uma despesa PIX avulsa com recibo automático único, atualizando o mesmo recibo atomicamente, sem duplicação ou alteração do cartão.
- [x] Distinguir despesa apagada/invalidada (`voidedAt`) de despesa apenas arquivada; preservar recibos auditáveis e retirar os lançamentos anulados do saldo e patrimônio.
- [x] Criar migration aditiva e testes PostgreSQL para edição, exclusão, histórico antigo e fluxo patrimonial.
- [ ] Validar todos os gates, promover e fazer deploy protegido com backup; após migration, anular somente as duas despesas já excluídas e verificadas de R$ 85,00 e R$ 95,00, sem alterar recibos ou outras contas.

## Incidente de 02/11/2026 — login bloqueado, edição de data e latência

- [x] Isolar o rate limit de navegação da cota de operações de escrita, manter proteção independente para autenticação; permitir health e restauração de sessão mesmo com cota esgotada.
- [x] Liberar correção atômica da data de despesa avulsa PIX com recibo automático único e sem alterações de valor ou forma de pagamento; preservar faturas consolidadas.
- [x] Desacoplar o tempo de confirmação do cadastro do refetch de múltiplos painéis; atualizar a lista localmente após resposta de criação e revalidar em segundo plano.
- [ ] Validar via CI (incluindo testes integrados e segurança) e medir impacto real no navegador; o erro visual exato após criar entrada ainda precisa ser reproduzido caso persista após corrigir o 429.

Checklist vivo das features. Agents devem **sempre** ler este arquivo e seguir a etapa que o usuário pedir.

## Como usar (agents)

1. Ler este arquivo no início da conversa / tarefa.
2. Confirmar com o usuário **qual etapa** ele quer fazer agora (não pular prioridades sem combinar).
3. Prefixo **`[HUMAN]`**: a IA **não implementa** — só orienta o usuário.
4. Ao concluir uma feature (implementada ou confirmada pelo humano):
   - Marcar `- [x]` (não apagar o item).
   - Pode riscar o título se ajudar a leitura: `~~texto~~`.
5. Não implementar backlog P2+ sem o usuário pedir explicitamente.

### Status

| Marcação | Significado |
|----------|-------------|
| `- [ ]` | Pendente |
| `- [x]` | Concluída |
| `[HUMAN]` | Só orientação; humano executa |

---

### Regressão financeira após deploy — 24/10/2026

- [x] **Implementação em branch de correção** — Confirmação explícita de entradas avulsas com data efetiva histórica, recibo imutável para valor/data, isolamento por usuário, versão otimista contra concorrência/replay e interface autenticada "Já recebi". Previsões sem confirmação continuam fora do saldo.
- [ ] **Publicação e recuperação da conta** — Aguardar CI PostgreSQL/CodeQL e revisão formal do PR; implantar somente após gates protegidos e backup verificado. O titular deve registrar individualmente os recebimentos de 09/10/2026 (R$ 700,00 e R$ 234,87) na própria sessão autenticada; conferir então o saldo, sem SQL administrativo nem conversão automática de previsões.

### Saldo acumulado na virada do mês — 02/11/2026

- [x] **Correção do cálculo do dashboard em branch isolada** — Preservar o resultado acumulado de todos os meses com movimentações registradas, sem limitar ao gráfico de seis meses; somar as movimentações do mês corrente pelas regras existentes. Incluir eventos de cofres e ativos uma única vez, preservar a distinção entre saldo acumulado e KPIs mensais, e testar a virada outubro → novembro sem alterar os dados armazenados.

## P0 — Dados (maior prioridade)

### Schema e banco

- [x] **Prisma schema** — Criar `backend/prisma/schema.prisma` com models `User`, `Card`, `Expense`, `Entry` + `DATABASE_URL` no `backend/.env.example`. PostgreSQL; IDs `cuid()`; timestamps; relações com `userId`.

  Detalhe dos models:
  - **User**: `id`, `name`, `email` (unique), `passwordHash`, `salary`, `notes?`, relations
  - **Card**: `id`, `userId`, `name`, `limit?`, `closingDay?`, `dueDay?`
  - **Expense**: `id`, `userId`, `cardId?`, `name`, `amount`, `category` (assinatura\|parcela\|divida\|outro), `frequency` (mensal), `dueDay?`, `notes?`
  - **Entry**: `id`, `userId`, `name`, `amount`, `type` (salario\|freelance\|outro), `frequency` (mensal\|unica), `date?`

- [x] **`[HUMAN]` Docker / DB** — Subir PostgreSQL (Docker Compose ou outro), configurar `DATABASE_URL`, rodar `prisma migrate` / `generate` quando quiser. **IA só orienta**; não sobe o DB sozinha.

---

## Infraestrutura — CI/CD

- [x] **Pipeline de imagens e promoção** — Publicação de imagens imutáveis GHCR após CI da `master`, aprovação manual via ambiente GitHub `production`, agente outbound-only com backup, rollout seletivo e rollback da aplicação.
- [x] **Paridade de contrato Express ↔ Go no CI hospedado** — Comparar `/health`, `/ready` e `GET /custom-tags`, incluindo cabeçalhos estáveis, com migrations Prisma e fixtures sintéticas em PostgreSQL descartável isolado; manter smoke de 100 requisições e qualificar carga sintética hospedada de 10 mil por implementação com limite p95 Go ≤ 1,10× Express, sem alegações sobre produção.
- [x] **Paridade incremental de leituras financeiras Express ↔ Go (implementação local)** — Conectar `GET /expenses`, `GET /entries`, `GET /cards` e `GET /piggy-banks` no Go loopback usando o cookie JWT e a versão de sessão compartilhados; cobrir listas vazias/preenchidas, isolamento por proprietário, decimais BRL, relações aninhadas, compromissos de cartão, opção de arquivados e virada mensal de São Paulo com fixtures sintéticas descartáveis. Sem writes, cutover ou mudança do roteamento público; a execução hospedada permanece pendente.
- [x] **Projeções financeiras e histórico de cofrinho no Go loopback (implementação local)** — Montar `GET /financial-history`, `GET /piggy-banks/cash-movements` e `GET /piggy-banks/:id/transactions` somente com seus próprios repositórios, preservando autenticação JWT, versão de sessão e isolamento por proprietário. Comparar snapshots UTC, cursores independentes, movimentos vinculados e consultas PostgreSQL limitadas com fixtures descartáveis; sem writes, cutover ou alegação de produção. A validação hospedada permanece pendente.
- [ ] **`GET /patrimony/settings` no Go loopback (paridade local, validação pendente)** — Montar somente leitura com sessão JWT compartilhada e comparar respostas vazias/preenchidas, data, decimal BRL e isolamento por proprietário no harness hospedado sobre migrations Prisma completas e fixtures descartáveis. Sem writes, mudança do roteamento público ou alegação de produção; validação ainda depende do CI hospedado.
- [ ] **Base #151 — `GET /assets/:asset/transactions` no Go loopback (paridade local, validação pendente)** — Montar somente leitura e comparar consultas BTC/USD com enums Prisma, respostas vazias/preenchidas, ordenação, decimais, datas, nulos, enum inválido, autenticação/sessão e isolamento por proprietário no harness hospedado. Sem writes, mudança do roteamento público ou alegação de produção; validação ainda depende do CI hospedado.
- [ ] **`[HUMAN]` Ativação da produção** — Configurar no GitHub o ambiente protegido com required reviewer e variável `PRODUCTION_GATE_CONFIGURED=true`; autorizar GHCR; inventariar Compose efetivo do Debian e instalar o serviço systemd do agente. Sem esses passos, não há deploy automático.

## P1 — Segurança

- [x] **Issue #84 — uso único atômico do código de recuperação (PR draft)** — Evitar corridas entre redefinições simultâneas com atualização condicional pelo hash do código original; rotação e revogação de sessões preservadas, com regressão concorrente e teste PostgreSQL. Implementação para revisão, sem merge ou deploy.

## P1 — Frontend

- [x] ~~**Renovar o frontend**~~ — Polish visual (pedido explícito): hero/panels, dashboard, despesas, entradas, perfil, layout e auth. Cores de cartão estáveis (`lib/card-tone.ts`) compartilhadas entre perfil e gráfico radial.
- [x] **Cofrinho: erros e carregamento por página** — Corrigir falso saldo zero em falhas de API, exibir estado recuperável com nova tentativa, limitar retries e evitar consultas/manutenções financeiras duplicadas no layout.

---

## P2+ — Backlog (não fazer sem pedido explícito)

- [x] ~~Auth / login real~~ — JWT em cookie httpOnly; `POST /auth/register|login|logout`, `GET /auth/me`; telas `/login` e `/register` (shadcn Field/Card); rotas do app protegidas.
- [x] ~~Recuperação de senha por código offline~~ — Código local de alta entropia exibido uma única vez, hash no banco, geração/rotação pelo Perfil, fluxo `Esqueci minha senha`, rotação após uso e invalidação de sessões antigas.
- [x] ~~Compatibilidade do código offline em navegador mobile~~ — Corrige resolução de API `localhost` para o host da LAN em development, CORS LAN somente em development, envio explícito do POST e fallback de clipboard fora de secure context.
- [x] ~~API CRUD Express + Prisma~~ — `Entry`, `Expense`, `Card` (GET/POST/PATCH/DELETE). Perfil via `PATCH /auth/me` (salva `salary` e sincroniza entrada mensal "Salário").
- [x] ~~Frontend: trocar Zustand/localStorage pela API~~ — Entradas, Despesas, Cartões e perfil na API; finance store sem persist.
- [x] ~~Inputs monetários BRL~~ — máscara `R$ 1.234,56` em perfil, despesas, entradas e cartões.
- [x] ~~Fatura de cartão + validade~~ — fechamento gera `Fatura do cartão {nome}`; validade MM/AA com renovar; botão Pago; aviso ao remover cartão.
- [x] ~~Tipos personalizados + frequência semanal~~ — Em Entradas/Despesas, "Outro…" abre modal para criar tag com cor; frequência inclui Semanal (mensal ≈ valor × 4).
- [x] ~~Quando recebe + data de término~~ — Entradas mensais/semanais com dia de recebimento e término; salário só com dia; saldo do mês conta após o dia.
- [x] ~~Despesa frequência Única~~ — ExpenseFrequency inclui `unica` (não entra no total mensal recorrente).
- [x] ~~Despesa: quando desconta + término~~ — Mensal/semanal com dia de desconto e data de término; saldo conta após o dia (como entradas).
- [x] ~~Despesa: mês do desconto~~ — “Quando será descontado” com dia + mês (startsAt); primeiro desconto naquele mês.
- [x] ~~Revisão agenda entradas/despesas~~ — Únicas contam no mês; entradas com dia+mês; validação término ≥ início; preview da 1ª data.
- [x] ~~Passagem pré-deploy~~ — Fatura respeita agenda + fuso SP; env/cookies prod; dashboard/copy honestos; empty states nos gráficos stub; confirmação Pago/Excluir; `closingDay` obrigatório; delete de cartão remove cobranças; validação API amount/enums/unica; polish forms/tabelas.

  Checklist de deploy:
  1. `prisma migrate deploy` (ou `migrate dev` local) + `generate`
  2. Backend prod: `DATABASE_URL`, `JWT_SECRET`, `APP_URL` (sem fallback fraco)
  3. Se FE e API em origens diferentes: cookie `sameSite=none` + `secure` (auto ou `COOKIE_SAME_SITE`)
  4. Frontend build: `VITE_API_URL` apontando para a API
  5. Docker/PaaS: `PORT` (ou `API_PORT`); entrypoint roda migrate + `node dist/server.js`

- [x] ~~Pente fino pré-deploy~~ — Docker/entrypoint/`PORT`; billing day-key SP; cookie TTL = JWT; rate limit auth; `closingDay` NOT NULL; confirm delete entradas; polish auth/dashboard/tabelas.

- [x] ~~**Cofrinho**~~ — Aba de metas de poupança com depósito/saque, impacto no saldo, histórico e dashboard.

- [x] **Cofrinho: depósito sem descontar do saldo (opt-in)** — Ao guardar, o padrão segue sendo criar a despesa Cofrinho; a opção “Não descontar este valor do meu saldo” registra o depósito sem uma segunda despesa. Saques e débito automático mantêm o comportamento existente. Sem migração de banco.

  ### Regras de negócio
  - Vários cofres por usuário.
  - Campos: `name`, `goalAmount` (meta final), `targetDate`, `monthlyGoal` (calculada), `autoDebit`, `isEmergency`, `archivedAt?`.
  - **Meta mensal** = `goalAmount / meses` até `targetDate` (meses de calendário; mínimo 1). Recalcula ao mudar meta/data.
  - **Guardar** (só na aba Cofrinho): cria `PiggyTransaction` deposit + `Expense` `unica` categoria `cofrinho` → saldo do mês ↓.
  - **Sacar**: withdraw; valor volta ao saldo no dia/mês do saque como **Entry** `unica` tipo `outro` nome “Resgate · {cofre}” (visível). Se `isEmergency`, aviso extra no modal.
  - **Auto-débito** (opt-in): no **dia escolhido** de cada mês (`autoDebitDay`, 1–31; meses curtos usam o último dia), se ativo e cofre não arquivado/não concluído, debita `monthlyGoal` (ou o que falta pra meta) via mesmo fluxo de guardar. Idempotente por mês (`autoDebitMonth` ou unique deposit tag).
  - **Meta atingida** (depósito que faz balance ≥ goal): confetes + parabéns + libera **Arquivar** (`archivedAt`). Arquivar some da lista ativa (não hard-delete).
  - **Excluir** com saldo > 0: modal de confirmação (não bloqueia). Cascade apaga txs; despesas/entradas ligadas ficam ou são removidas junto — **default: soft orphan ok, apaga só txs + cofre**; despesa “Cofrinho” permanece no histórico financeiro.

  ### Schema
  - Enum `ExpenseCategory` += `cofrinho`
  - `PiggyBank` + `PiggyTransaction` (`deposit` | `withdraw`, `amount`, `date`, `expenseId?`, `entryId?`, `note?`)
  - Saldo do cofre = soma deposits − withdraws (derivado)

  ### API
  - `GET/POST /piggy-banks`, `PATCH/DELETE /piggy-banks/:id`
  - `POST /piggy-banks/:id/deposit`, `POST /piggy-banks/:id/withdraw`
  - `POST /piggy-banks/:id/archive`
  - `GET /piggy-banks/:id/transactions`
  - Hook de auto-débito: junto do bootstrap do app (como `process-billing`) ou endpoint dedicado chamado no load

  ### Frontend
  - Rota `/cofrinho`, sidebar (ícone PiggyBank), entre Despesas e Entradas
  - Página: lista de cofres, CRUD, guardar/sacar, histórico, toggle auto-débito / emergência
  - Dashboard hero: card **Total no cofre** entre “Saldo até hoje” e “Saídas/entradas”
  - Labels/cores: categoria Cofrinho (ex. `#A78BFA` ou verde poupança)
  - Confetti na conclusão (lib leve ou CSS/canvas simples)

  ### Ordem de implementação
  1. Prisma migrate (enum + models)
  2. Lib meta mensal + saldo derivado
  3. API CRUD + deposit/withdraw/archive (+ auto-debit no load)
  4. FE página Cofrinho + hooks
  5. Dashboard KPI + categoria nas despesas
  6. Confetti / arquivar / modais

- [x] ~~**Responsividade**~~ — Bottom nav no mobile; sidebar só em `md+`; Despesas/Entradas em cards no mobile (tabela no desktop); grids/padding notebook; scroll em form dialogs.

- [x] ~~**Split cartão / PIX**~~ — Despesa em 2 cartões ou cartão+PIX por %; valida limite disponível; parte PIX no saldo; billing/comprometimento por split.

- [x] ~~**Patrimônio, Moedas e rendimento CDI**~~ — Separa orçamento de patrimônio; adiciona `/patrimonio` e `/moedas`, posições BTC/USD com preço médio e P&L, transferências internas ligadas ao financeiro, histórico patrimonial com benchmarks 100% CDI/IPCA, cache/fallback de mercado e Cofrinhos com rendimento diário em `% do CDI` auditável e idempotente. Inclui migration, testes contábeis e CI com PostgreSQL.

- [x] ~~**Despesa fixa: pagamento antecipado + desconto automático**~~ — “Pagar agora” quita apenas o ciclo mensal atual sem apagar a recorrência; saldo entra imediatamente no pagamento antecipado; status mostra pago antecipadamente/descontado automaticamente; store reavalia o calendário na virada do dia sem exigir refresh manual.

- [x] ~~**Salário: crédito automático + confirmação de atraso**~~ — Salário mensal entra automaticamente no dia configurado; “Já recebi” permite confirmar antes do dia; “Aguardar confirmação”/“Ainda não recebi” segura apenas o ciclo do mês atual fora do saldo até confirmação manual, voltando ao automático no mês seguinte.

- [x] ~~**Patrimônio: saldo em reais sincronizado com o financeiro**~~ — Reconstrução patrimonial respeita pagamento antecipado de despesas e confirmação/atraso do salário, registra a data real dos eventos e invalida o cache patrimonial após alterações em entradas/despesas.

- [x] ~~**Self-host de produção + Cloudflare Tunnel**~~ — Compose de produção sem expor PostgreSQL/API, frontend publicado apenas em loopback, resolver Nginx compatível com Docker, env de exemplo, runbook de migração/cutover e helper de backup PostgreSQL.

- [x] ~~Histórico mensal do dashboard~~ — até seis meses de pagamentos e recebimentos registrados, agrupados pela data real do evento; previsões e recorrências apenas vencidas não entram. Pagamentos mensais e recebimentos de salário confirmados ficam em registros por ciclo, preservando valores após editar o cadastro. Despesas avulsas usam a data de ocorrência; entradas avulsas só entram depois da confirmação do recebimento. Recorrências semanais sem confirmação por ocorrência, outras entradas recorrentes sem registro de recebimento e faturas de cartão sem baixa continuam fora. A migration preserva o último mês confirmado pelo schema anterior, mas não o valor histórico: como não havia snapshot, usa o valor atual do cadastro. Ciclos anteriores sobrescritos não podem ser reconstruídos.

- [x] **Isolamento de contas ao trocar de sessão** — Corrigido vazamento visual de dados financeiros do usuário anterior (Cofrinho, cards, entradas, despesas e patrimônio) por reuso do cache TanStack Query, descartado estado Zustand e diálogos privados ao mudar sessão e protegidas respostas tardias de `/auth/me`. Testes de regressão adicionados.

- [x] **Servidor MCP financeiro para clientes compatíveis (implementação local)** — Endpoint MCP Streamable HTTP com OAuth/PCKE, prévia de operações, perguntas obrigatórias para ambiguidades, entrada recebida + depósito de cofrinho atômicos, tags automáticas, bloqueio de replay e revogação por usuário. Testado em PostgreSQL descartável com CI inteiramente local. **Feature flag desligada por padrão; não houve conexão real, merge nem deploy.** Ações de escrita no ChatGPT dependem da disponibilidade da conta/plano e da aprovação de integração.

- [x] **Cofrinho: saldo do Dashboard e correção contábil de depósitos incorretos (implementação local)** — Corrigir soma de depósitos com despesa vinculada e saques com entrada vinculada, incluindo históricos anteriores sem duplicar lançamentos. Saque normal credita o caixa. A ação distinta **Excluir saldo incorreto** exige informar se o depósito original descontou do saldo: quando não descontou, somente reduz o cofrinho; quando descontou, faz uma contrapartida auditável vinculada para anular a despesa anterior (efeito líquido de caixa zero), preservando o lançamento original. Bloqueia origem não comprovada, saldo insuficiente e correções sobre rendimento CDI ativo ou já registrado em vez de inventar contabilização. Falhas da consulta de movimentos suspendem os resumos afetados em Dashboard, Entradas, Despesas e Patrimônio. **Ainda não publicado em produção**, MCP desativado.

- [x] **Promo??o de produ??o por CI local (c?digo e testes)** ? Registra evid?ncia dos 24 gates por SHA e hash dos logs; exige imagem GHCR por digest, identidade de aprova??o do propriet?rio, ensaio de migra??o em c?pia isolada, confirma??o do backup e revis?o de SQL aditivo. Publica o mesmo manifesto audit?vel, preservando o deploy-agent com backup, rollback e o canal GitHub Actions original. **Ainda n?o promovido/implantado em produ??o; publica??o real exige CI local do SHA final e aprova??o expl?cita.**

- [x] **Excluir conta (implementação local)** — Seção “Excluir conta” no Perfil com senha atual + digitar EXCLUIR. `DELETE /auth/me` apaga, numa transação, o usuário e todos os dados dele (entradas, despesas, recibos, pagamentos, histórico de salário, cartões, cofrinhos, patrimônio, MCP/OAuth), removendo antes as linhas protegidas por `RESTRICT`/CHECK. Senha errada responde 403 (não derruba a sessão). Teste de integração PostgreSQL adicionado; **não rodado localmente (sem DB), depende do CI**. Não publicado em produção.

- [x] **Issue #105 — Calendário de entradas e vencimentos (frontend)** — Página `/calendario` com a grade do mês, totais (entra, sai, falta pagar) e o painel do dia com “Pagar agora”, “Confirmar pagamento” e “Já recebi”, reutilizando as ações existentes. Junta salário, entradas, despesas, faturas de cartão, débito automático do cofrinho, movimentos de cofrinho e moedas, sem mudança de API nem migration. Regras: compra no cartão aparece no dia, mas só a fatura entra nos totais; semanal usa as datas reais (4 ou 5 no mês, como a fatura); mês passado soma só o que tem registro; fatura ainda aberta usa o `committed` da API e as seguintes somam as recorrências já cadastradas.
- [x] **Menu lateral: destaque da página atual** — O Slot do Tooltip transformava em texto a função de `className` do `NavLink`, e nenhuma página aparecia destacada no desktop. O estilo agora vem de `aria-current="page"`, com teste de regressão.
- [ ] **Issue #105 — Frequência anual** — Falta para fechar a issue: novo valor nos enums de despesa e entrada (migration aditiva), validação, agenda, fatura do cartão, MCP, leitura em Go e formulários.
- [x] **Semanal com regra única no Dashboard** — Despesas e entradas semanais entram no saldo a cada data real (4 ou 5 no mês), como a fatura, o MCP e o calendário já faziam. O saldo exibido muda para quem tem item semanal.
- [x] **Auditoria do frontend de 30/12/2026: consertos** — Patrimônio sugere o mesmo saldo do Dashboard e só abre o formulário com os dados carregados; rolagem volta ao topo ao trocar de página; telas próprias para endereço inexistente e erro inesperado; filtros com nome acessível; gráfico de comparação usa os valores do topo; páginas carregadas sob demanda e arquivos comprimidos no nginx (API fora, por causa de BREACH); Integrações no menu da conta; um só formato de botão e campo; logos e fonte corporativos e 7 dependências sem uso removidos.
- [x] **Dia de vencimento do cartão** — `Card.dueDay` opcional (1 a 31), migration aditiva `20261230210000_card_due_day`, API, leitura em Go, formulário do cartão. Com ele, calendário, Despesas e Dashboard põem a fatura no dia em que se paga; sem ele, continua no fechamento. **Ordem de deploy:** migration antes do backend e da fatia Go novos.
- [x] **Lançamento rápido por frase** — Botão “+” no celular e “Lançar” no computador: “mercado 45,90 ontem no nubank” vira despesa ou entrada, com o resultado na tela antes de salvar. Regras fixas, sem IA; passa pela mesma validação dos formulários; entende parcelas (“12x de 100”, “1200 em 12x”).
- [x] **Menu do celular com 5 posições** — Início, Calendário, “+”, Despesas e Mais (Entradas, Cofrinho, Moedas, Patrimônio, Perfil e Integrações).
- [x] **Despesas por mês** — Seletor de mês; mês, busca e categoria ficam no endereço e sobrevivem ao voltar (busca e tipo em Entradas também). No celular, lista enxuta em grupos e folha de detalhes.
- [x] **Dashboard “vou chegar até o salário?”** — Saldo de hoje, quanto sobra ou falta até o próximo salário, caminho do saldo com o dia mais apertado, próximas contas com pagamento, “Para onde foi” em uma barra só, no lugar da rosca e das maiores despesas.
- [x] **Fim das parcelas** — “3 de 12 pagas”, quanto falta, quando termina e quanto volta por mês, no Dashboard e em Despesas.
- [x] **Revisão final das telas novas (30/12/2026)** — 47 achados reproduzidos. O lançamento por frase pergunta quando a frase tem dois sentidos que mudam valor, número de parcelas, data ou direção ou quando sobra um pedaço que ele não entendeu; em duas listas de 500 frases comuns, 1% ou menos foi salvo errado sem perguntar (o resultado aparece na tela antes de salvar); mudar o dia ou o mês no formulário não muda mais o número de parcelas. Limite do cartão conta compra anterior ao cadastro; previsão do calendário igual à do backend. Listas continuam na tela quando a releitura falha, com um botão que recarrega tudo; o botão de pagamento tem só dois nomes (“Já paguei” e “Pagar agora”); tabelas não escondem mais as ações; sem internet, salvar avisa na hora; foco do teclado volta ao lugar; controles com 44 px no celular. Dependências com aviso de segurança atualizadas.
- [ ] **`[HUMAN]` Dependency Graph** — O check “Dependency Review” falha em todo PR com “Forbidden”. Causa provável: o Dependency Graph está desligado no repositório. Conferir em Settings > Advanced Security.
- [ ] **Salvar duas vezes por queda de conexão** — Se o servidor grava e a resposta se perde, tentar de novo cria um segundo lançamento. Já existia nos formulários. Pede uma chave de repetição no backend.
