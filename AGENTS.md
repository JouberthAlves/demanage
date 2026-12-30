# AGENTS.md — deManage

Guia rápido para agents (e humanos) se situarem neste repositório.

## Obrigatório: planos (`plans.md`)

**Antes de qualquer implementação**, leia [`plans.md`](./plans.md).

1. Consulte o roadmap e as prioridades (P0 → P1 → P2+).
2. **Pergunte / confirme** qual etapa o usuário quer fazer agora — não avance sozinho para outra feature.
3. Se o item tiver prefixo **`[HUMAN]`**: **não implemente**; apenas oriente o usuário e pare.
4. Ao concluir a etapa pedida, atualize `plans.md`: marque `- [x]` (não apague o histórico).
5. Não implemente itens de backlog (P2+) sem pedido explícito do usuário.

## O que é

**deManage** é um app pessoal de gestão de despesas mensais (pt-BR, moeda BRL).

Fase atual: **app full-stack com autenticação e API de domínio**. O frontend React consome a API Express; Prisma persiste os dados em PostgreSQL. O roadmap vigente está em [`plans.md`](./plans.md).

## Estrutura

```
deManage/
  frontend/     # React 19 + Vite + TypeScript + Tailwind 4 + shadcn + Zustand
  backend/      # API Express + Prisma (auth, domínio, cofrinho, patrimônio, GET /health)
  ops/cd/       # agente de deploy de produção (pull-only)
  AGENTS.md     # este arquivo
  plans.md      # roadmap de features (consultar sempre)
  CODING_STYLE.md
  .cursor/rules/
```

Espelha o padrão `frontend/` + `backend/` usado em outros apps do autor (ex.: ranking), **sem** pacotes corporativos (`@crediari`, `accounts-client`, SSO, etc.).

## Stack (frontend)

| Camada | Escolha |
|--------|---------|
| UI | React 19 + TypeScript |
| Bundler | Vite 8 |
| Estilo | Tailwind 4 + shadcn/Radix |
| Rotas | React Router 8 |
| Estado local | Zustand (sessão e calendário); dados da API no React Query |
| Gráficos | Recharts (tema dark neon) |
| Toasts | sonner |
| Pacotes | pnpm |

## Stack (backend)

Express 5 + TypeScript, Prisma 7 e PostgreSQL. A API fornece autenticação, dados financeiros, cofrinhos, patrimônio e healthcheck.

## Rotas da UI

| Rota | Página | Função |
|------|--------|--------|
| `/` | Dashboard | Saldo, previsão até o salário, próximas contas e gráficos |
| `/perfil` | Perfil | Nome, salário, cartões |
| `/calendario` | Calendário | Entradas, vencimentos e faturas por dia; pagar e confirmar |
| `/despesas` | Despesas | Despesas por mês; filtros ficam no endereço |
| `/entradas` | Entradas | CRUD entradas |

## Onde mexer

```
frontend/src/
  pages/                 # páginas finas (*-page.tsx)
  pages/layout/          # AppLayout
  components/
    layout/              # sidebar, topbar, page-header
    dashboard/           # previsão até o salário (lib/runway.ts) + charts
    calendar/            # grade do mês + painel do dia
    quick-entry/         # lançamento por frase (leitor em lib/quick-entry*.ts)
    installments/        # progresso das parcelas
    expenses/ income/ profile/
    ui/                  # shadcn (gerado; evitar editar sem necessidade)
  hooks/use-*.ts         # dados da API (React Query)
  stores/                # sessão e calendário (Zustand)
  types/finance.ts
  data/labels.ts
  lib/format.ts
  router.tsx
  global.css             # tema dark preto + neon
```

## Dados (fase atual)

- Auth: `useAuthStore` — nome/salário/notas via `/auth/*` (sem localStorage)
- Domínio: Entradas/Despesas/Cartões via API; cache no React Query, um QueryClient por sessão (`App.tsx`)
- Labels: `data/labels.ts`
- Boas-vindas usam `user.name` da sessão

## Como rodar

```bash
# Frontend
cd frontend && pnpm install && pnpm dev
# http://localhost:5180

# Backend
cd backend && pnpm install && pnpm dev
# http://localhost:8888/health
```

## Convenções importantes

1. Leia e siga [`CODING_STYLE.md`](./CODING_STYLE.md).
2. Arquivos em **kebab-case**; componentes com **named exports** (`export function X`).
3. Alias `@/` → `frontend/src/`.
4. UI em **pt-BR**; valores em **BRL**.
5. Visual: dark `#0b0b0b`, CTA branco, gráficos neon âmbar (`#FFB800`) e verde (`#34D399`).
6. Preferir componentes **shadcn** já no projeto; deps alinhadas ao stack existente.
7. **Nunca** reintroduzir `@crediari`, `accounts-client`, SSO ou auth corporativa.

## Checklist antes de entregar

- [ ] `plans.md` consultado; etapa alinhada com o pedido do usuário
- [ ] Se a feature foi concluída, `plans.md` atualizado (`- [x]`)
- [ ] Código no estilo de `CODING_STYLE.md` (aspas simples + `;`)
- [ ] Tipagem TypeScript ok (`pnpm typecheck` no frontend e no backend)
- [ ] Sem segredos / pacotes corporativos
- [ ] Mudanças focadas; sem refatoração oportunista
