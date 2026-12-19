# MLIVRETRABALHO — instruções de trabalho

Plataforma de trabalho sob demanda (profissionais ↔ empresas). Responsável legal: HSIT – Hub Solution Information Technology Ltda.

## Produto
- Regras do produto: `docs/roadmap/PLANO_MESTRE_EXECUCAO.md`. O app mobile é o produto principal; o web é o console complementar da empresa.
- Cada capacidade é uma fatia vertical: jornada mobile → API → banco → testes → deploy.
- Decisões vigentes: `docs/DECISOES.md` (curto, uma linha por decisão). Registre ali toda decisão nova.
- Layout: toda tela segue a Figura 1 do documento mestre (`docs/referencias/baseline-mobile-original.png`). O web segue o mesmo layout, adaptado ao computador (menu lateral com Início, Trabalhos, Equipe, Conta). Nada de layout inventado.
- Verificação visual: os testes do CI tiram prints reais (`WEB_BROWSER_CAPTURE` no job foundation; `NATIVE_SCREENSHOT_CHUNK` no job native-support-fixture). Confira as telas por esses prints antes de dar algo por pronto.
- Pagamentos: só Pix, em duas formas à escolha da empresa — Pix pela plataforma (Asaas) e Pix direto ao profissional.

## Stack
- Monorepo pnpm + Turborepo. `apps/api` (NestJS + Fastify), `apps/mobile` (Expo/React Native), `apps/web` (Next.js), `packages/db/migrations` (SQL, PostgreSQL com RLS por tenant).
- Produção: Railway (projeto MLIVRETRABALHO): serviços `@mlivretrabalho/api`, `@mlivretrabalho/web`, `Postgres`. Deploy automático a cada merge na `main`.
- Endereço público: https://mlivretrabalho.predibeacon.com (API em `/v1`).

## Como mudar algo
1. Branch a partir da `main`, PR para a `main`. O CI do GitHub é o teste oficial (unitários, migrações, jornadas HTTP + PostgreSQL reais, APK Android em emulador com KVM).
2. Migrações só aditivas e transacionais; nunca editar uma migração já aplicada.
3. Se mudar um arquivo fixado no ledger: `node scripts/repin-acceptance-ledger.cjs` e commit do ledger.
4. Se mudar um `*.controller.ts`: revisar `docs/api/openapi.json` (contrato e `x-contract-source.controllerBlobs`).
5. Merge só com o CI verde e a branch atualizada com a `main`.

## Histórico
`docs/documento-da-verdade/`, `docs/evidencias/` e `docs/conversas/` são o histórico da fase anterior (desenvolvida com o ChatGPT). Consulte quando precisar do porquê de algo; não é necessário atualizá-los a cada mudança.
