# AO-203 / EO-01: sessão, Space e orçamento (frontend)

- Base: `origin/develop` em `63f13d5`. Branch: `feat/AO-203-claude-session-space`. Destino: `develop` (Squash and merge, por Felipe, após revisão independente).
- O head SHA fica no handoff e no PR, pois um commit não pode conter o próprio SHA.

## Aceite

| Critério | Evidência |
|---|---|
| App real só declara sessão indisponível, sem login nem rede | `session-experience.test.tsx`, `e2e/session.spec.ts` |
| Não autenticada, pendente, negada e erro são distintos e não expõem dados | idem, em `/sessao` e `/orcamento` |
| Negação não revela o motivo (ADR-0002) | idem |
| Dados do Space somem quando a autorização deixa de valer | idem |
| Limite em centavos exatos; zero bloqueia gastos | `money.test.ts` |
| Demo identificada e ausente do build | `e2e/session.spec.ts` |
| Sem rolagem horizontal em desktop e mobile; campos operáveis por teclado | `e2e/session.spec.ts` |

## Verificação local

Node 24.16.0 (o `.nvmrc` fixa 24.24.0), macOS arm64: lint, typecheck, Vitest (50 testes), build e Playwright (14 testes, desktop e mobile) passaram. O Playwright usou o Chromium 148 já instalado via `PLAYWRIGHT_CHROMIUM_EXECUTABLE`, não a versão gerenciada pelo Playwright 1.66.1; o CI precisa confirmar com ela.

Não executados: smoke de integração com backend, guardrails de `tools/ci`, leitor de tela e auditoria automática de acessibilidade.

## Arquitetura

- `SessionState` é uma união discriminada: dados de Space só existem em `authorized`. É modelo de apresentação, não contrato, e não concede acesso.
- Os componentes são puros; `App` recebe `session` e assume `unavailable`. Nenhuma dependência nova.
- `playwright.config.ts` sobe também o servidor de desenvolvimento (porta 4174) para testar a demo. O workflow de CI não mudou.

## Dependências e limites

- Faltam no contrato: leitura da sessão, leitura do Space, leitura e gravação do orçamento, e transporte de autenticação no navegador.
- O domínio só tem membership `active` e `revoked`. O significado de "autorização pendente" precisa ser definido pelo contrato; aqui é apenas apresentação.
- `MAX_BUDGET_MINOR` repete o limite do domínio backend e deve vir do contrato quando existir.
- O formulário é só rascunho local: não há gravação nem conversão de moeda.

## Telas (dados sintéticos)

| Estado | Desktop | Mobile |
|---|---|---|
| Space autorizado | [ver](space-desktop.png) | [ver](space-mobile.png) |
| Orçamento | [ver](budget-desktop.png) | [ver](budget-mobile.png) |
| Valor inválido | | [ver](budget-invalid-mobile.png) |
| Autorização pendente | [ver](pending-desktop.png) | |
| Autorização negada | [ver](denied-desktop.png) | [ver](denied-mobile.png) |
