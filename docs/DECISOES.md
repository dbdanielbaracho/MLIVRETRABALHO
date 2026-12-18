# Registro de decisões

Uma linha por decisão, mais recente no topo. Formato: data — decisão — motivo.

- 2026-12-18 — O console web segue o layout do app (documento mestre, Figura 1), adaptado ao computador: as mesmas 4 áreas da empresa (Início, Trabalhos, Equipe, Conta) num menu lateral, mesma identidade visual e textos; cards lado a lado e tabelas onde ajudam. Feito por etapas: navegação, Pagamentos, Início, Trabalhos, Equipe. — Decisão do responsável pelo produto.
- 2026-12-18 — Duas formas de pagamento, separadas e à escolha da empresa no "PAGAR AGORA": (1) Pix pela plataforma — fatura única cobrada pelo Asaas em nome da HSIT e repasse automático por Pix à chave de cada profissional; (2) Pix direto ao profissional (fase 1). Cada trabalho é pago por um único método (o banco impede os dois). Sem taxa da plataforma por enquanto: a fatura é a soma dos trabalhos e as tarifas do Asaas ficam com a HSIT. — Decisão do responsável pelo produto.
- 2026-12-18 — Telas seguem o layout acordado no documento mestre (`docs/referencias/baseline-mobile-original.png`); nada de layout inventado. — Decisão do responsável pelo produto.
- 2026-12-18 — Pix fase 1: a empresa paga o profissional direto (BR Code estático com a chave Pix do profissional); empresa declara "pago" e o profissional confirma o recebimento; a plataforma não custodia valores e não escreve earnings_ledger/payment_events. Taxa da plataforma automática fica para a fase 2 com um PSP (Asaas). — Sem contrato de PSP nem exigência regulatória de custódia; pronto para produção já.
- 2026-12-18 — Pagamentos somente por Pix, por enquanto; nenhum outro meio. — Decisão do responsável pelo produto.
- 2026-12-18 — Processo enxuto: testes automáticos do CI são o critério de aceite; decisões neste arquivo; Documento da Verdade e evidências viram histórico. — 47 MB de documentação contra 1,2 MB de código travavam a entrega.
- 2026-12-18 — Console web e API no mesmo domínio (mlivretrabalho.predibeacon.com); o web repassa `/v1/*` à API pela rede privada do Railway. — Endereço único; o app mobile continua usando `/v1` sem mudança. A API limita tentativas por conta, não por IP, então o repasse não afeta o rate limit.
- 2026-12-18 — App de produção gerado pelo Expo EAS: Android como APK em GitHub Release (e AAB para a Play Store), iPhone via TestFlight. Identificador `com.predibeacon.mlivretrabalho`; o APK "Pilot" do CI continua só como teste. — EAS guarda as chaves de assinatura e funciona a partir do GitHub Actions.
- 2026-12-18 — Preferências do profissional reordenam o feed de vagas (função +2, cidade +1), sem ocultar vagas e sem padrões inventados. — Efeito funcional exigido em PREFERENCES-CONTRACT-001.
- 2026-12-18 — Console web publicado no Railway (serviço `@mlivretrabalho/web`) com cadastro de empresa. — O web existia no código mas não estava no ar, e não tinha cadastro.
- 2026-12-18 — Emuladores Android do CI rodam com aceleração KVM. — Emulação por software (TCG) saturava a CPU e travava o SystemUI; isso bloqueou o PR #632 por dois meses.
- 2026-12-18 — Produção restaurada: Postgres religado no volume existente (dados preservados) e domínios apontados para a porta 8080. — O banco estava parado desde 14/10/2026, derrubando a API.
- 2026-12-17 — Desenvolvimento assumido pelo Claude (antes: ChatGPT).
