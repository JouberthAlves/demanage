<p align="center">
  <img src="./frontend/src/assets/images/logos/logo.svg" alt="deManage" width="280" />
</p>

<p align="center"><em>Suas finanças, no controle.</em></p>

<p align="center">
  <a href="https://github.com/bielxdh3/demanage/actions/workflows/ci.yml"><img src="https://github.com/bielxdh3/demanage/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://github.com/bielxdh3/demanage/actions/workflows/codeql.yml"><img src="https://github.com/bielxdh3/demanage/actions/workflows/codeql.yml/badge.svg" alt="CodeQL" /></a>
</p>

# deManage

App pessoal de gestão financeira mensal em **pt-BR** e **BRL**. Dashboard com saldo do mês, despesas e entradas com agenda, cartões com fatura, cofrinho de metas e auth real — tudo no tema dark neon.

Não é um ERP nem um open banking. É o controle do mês: o que entra, o que sai, o que está no cartão e o que você está guardando.

## O que tem

| Área | Rota | O que faz |
| --- | --- | --- |
| Dashboard | `/` | Saldo de hoje, previsão até o próximo salário, próximas contas, gastos por categoria e parcelas |
| Calendário | `/calendario` | Mês com entradas, vencimentos e faturas por dia; pagar e confirmar ali mesmo |
| Despesas | `/despesas` | Despesas por mês, com frequência, cartão/PIX (split), categorias, término e parcelas |
| Cofrinho | `/cofrinho` | Metas de poupança, depósito/saque, auto-débito e arquivar |
| Entradas | `/entradas` | Salário, freela e outras; dia de recebimento e término |
| Perfil | `/perfil` | Nome, salário, cartões, código de recuperação |
| Auth | `/login` · `/register` · `/recuperar-senha` | JWT em cookie httpOnly |

Faturas de cartão fecham no dia configurado (fuso America/Sao_Paulo). Recuperação de senha usa código de alta entropia gerado no Perfil — sem e-mail.

**Dispositivos confiáveis (opt-in):** o login por navegador cadastrado continua exigindo senha e tem limites próprios; veja [como funciona e seus limites](./docs/trusted-device-login-security.md).

**Integração MCP:** oferece leitura e operações controladas a clientes compatíveis e permanece desligada por padrão; veja [configuração e limites](./docs/mcp-finance-setup.md).

## Como é feito

Monorepo `frontend/` + `backend/`, no mesmo espírito de outros apps do autor — **sem** pacotes corporativos (`@crediari`, SSO, etc.).

- **Frontend** — React 19, Vite 8, TypeScript 6, Tailwind 4, shadcn/Radix, React Router 8, Zustand (cache sem `persist`), TanStack Query, Recharts, sonner. Visual dark `#0b0b0b` com neon âmbar (`#FFB800`) e verde (`#34D399`).
- **Backend** — Express 5, Prisma 7, PostgreSQL, JWT em cookie httpOnly, rate limit em auth, Helmet/CORS.
- **Domínio** — `User`, `Card`, `Expense`, `Entry`, `PiggyBank` / `PiggyTransaction`, tags customizadas. Entradas e despesas respeitam dia/mês de início e data de término no saldo do mês.
- **Deploy** — Dockerfiles + `entrypoint` que roda `prisma migrate deploy` antes de subir a API. Frontend com `VITE_API_URL`.

```
frontend/   UI (Vite :5180)
backend/    API Express (:8888) + Prisma (schema e migrations em backend/prisma/)
ops/cd/     agente de deploy de produção (pull-only, ver docs/continuous-deployment.md)
docker-compose.yml   PostgreSQL 18.6 (+ pgAdmin opcional)
```

## Como rodar

Requer Node.js 24+, pnpm e Docker. Copie `backend/.env.example` para `backend/.env` e ajuste `DATABASE_URL` se usar outro banco local.

```bash
pnpm bootstrap
pnpm db:up
pnpm --dir backend exec prisma migrate dev
```

Em terminais separados, inicie `pnpm dev:backend` e `pnpm dev:frontend`. A API fica em `http://localhost:8888/health` e a interface em `http://localhost:5180`. O mapa do código, variáveis e CI local estão no [guia de desenvolvimento](./docs/desenvolvimento-local.md).

## Licenciamento e origem

Este fork deriva de [JouberthAlves/demanage](https://github.com/JouberthAlves/demanage). Como o upstream não publica uma licença, este repositório não declara uma licença ampla sobre o código herdado; veja [NOTICE](NOTICE) para atribuição e proveniência.

Confira os números antes de usá-los em decisões financeiras; o app pode não cobrir todas as situações da vida real.
