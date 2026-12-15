# Desenvolvimento local

Este guia reúne o mapa do código e os comandos de desenvolvimento e CI local.

## Estrutura do repositório

- `frontend/`: interface React e configuração do Vite.
- `backend/`: API Express, autenticação e domínio financeiro.
- `ops/cd/`: agente de deploy de produção, que busca as imagens publicadas.
- `scripts/`: utilitários e verificações locais.
- `docs/`: guias de operação, banco de dados, segurança e integrações.
- `docker-compose.yml`: serviços de desenvolvimento, incluindo PostgreSQL e pgAdmin opcional.

Em `frontend/src/`, páginas ficam em `pages/`; componentes são organizados por área em `components/`; estado, tipos, labels e formatação ficam em `stores/`, `types/`, `data/` e `lib/`. `router.tsx` declara as rotas e `global.css` reúne o tema.

Em `backend/src/`, `routes/` contém as rotas da API e `lib/` concentra serviços compartilhados. `backend/prisma/` contém `schema.prisma` e as migrations SQL versionadas.

### Referências para manutenção

| Arquivo | Conteúdo |
| --- | --- |
| [`../AGENTS.md`](../AGENTS.md) | Contexto e instruções do repositório |
| [`../plans.md`](../plans.md) | Roadmap e prioridades do produto |
| [`../CODING_STYLE.md`](../CODING_STYLE.md) | Convenções de JavaScript e TypeScript |
| [`../CONTRIBUTING.md`](../CONTRIBUTING.md) | Orientações para contribuições |
| [`../SECURITY.md`](../SECURITY.md) | Como reportar vulnerabilidades |
| [`../SUPPORT.md`](../SUPPORT.md) | Suporte e triagem |
| [`../GOVERNANCE.md`](../GOVERNANCE.md) | Governança do fork |

## Executar o app

Requer Node.js 24+, pnpm 10.17.1 e Docker. O Compose usa PostgreSQL 18. Copie `backend/.env.example` para `backend/.env` e ajuste as variáveis se necessário.

Na raiz do repositório:

```bash
pnpm bootstrap
pnpm db:up
pnpm --dir backend exec prisma migrate dev
```

Inicie a API e a interface em terminais separados:

```bash
pnpm dev:backend
pnpm dev:frontend
```

A API responde em `http://localhost:8888/health` e a interface em `http://localhost:5180`.

As variáveis principais estão em `backend/.env.example` e `frontend/.env.example`:

| Onde | Variável | Exemplo |
| --- | --- | --- |
| Backend | `DATABASE_URL` | `postgresql://demanage:demanage@localhost:5432/demanage?schema=public` |
| Backend | `JWT_SECRET` | obrigatório em produção |
| Backend | `APP_URL` | `http://localhost:5180` |
| Frontend | `VITE_API_URL` | `http://localhost:8888` |

Atalhos da raiz: `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm test:integration` e `pnpm build`. `prisma generate` e `prisma validate` funcionam sem `DATABASE_URL`; migrations e drift estão em [`database-migrations.md`](database-migrations.md).

## CI local

O runner exige Node.js 24+, Corepack resolvendo pnpm 10.17.1, Docker disponível e Python 3.14+. Execute da raiz:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File ./scripts/ci-local.ps1
```

Para compilar também as imagens Docker localmente, sem publicar:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File ./scripts/ci-local.ps1 -BuildImages
```

O runner cria um contêiner PostgreSQL 18 descartável, duas bases com nomes aleatórios e uma porta exclusiva em `127.0.0.1`; ao terminar, remove somente o contêiner criado por ele. Recusa `DATABASE_URL` ou `SHADOW_DATABASE_URL` herdadas no ambiente. Não inicia a stack de produção, publica imagens nem faz deploy.

As etapas incluem instalações congeladas, auditorias, validação e geração do Prisma, migrations e verificação de drift, typecheck, lint, testes unitários e de integração, builds, testes do agente de deploy e validação de sintaxe Compose. `-BuildImages` acrescenta duas compilações. Os logs ficam em `artifacts/ci-local/` (ignorado pelo Git). A execução concluída grava `local-ci-evidence.json` com SHA e hashes dos logs: 22 etapas no fluxo padrão e 24 com `-BuildImages`.

Testes do runner:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File ./scripts/tests/ci-local.tests.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File ./scripts/tests/ci-local-docker.tests.ps1
```

O procedimento de aprovação de produção está em [`local-ci-production-release.md`](local-ci-production-release.md). CI local não substitui os gates hospedados.
