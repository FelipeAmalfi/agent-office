# AO-204 / EO-01: leitura de Space no frontend

- Base: `origin/develop` em `8161032`. Branch: `feat/AO-204-claude-space-api`. Destino: `develop` (Squash and merge, por Felipe, após revisão independente).
- O head SHA fica no handoff e no PR, pois um commit não pode conter o próprio SHA.
- Escopo: somente `frontend/`. Sem dependência, endpoint, contrato ou workflow novo.

## Aceite

| Critério | Evidência |
|---|---|
| DTO fechado, UUIDv4 canônico, BRL/USD, inteiro 0..2147483647 | `src/api/space.test.ts` |
| Origem fixa, HTTPS, loopback HTTP só com opção explícita | idem |
| Sem destino, id ou token válido, nenhuma requisição sai | idem |
| Corpo de sucesso limitado a 16 KiB contados de fato, com ou sem `Content-Length` correto | idem, `e2e/space-api.spec.ts` |
| Corpo de erro ou ignorado é cancelado sem leitura | `src/api/space.test.ts` |
| Headers do contrato conferidos em 200, 401 e 404; 400, 503 e demais são sempre erro genérico | idem |
| Token ausente, inválido ou que lança erro limpa tela e rascunho e aborta a leitura, mesmo com as mesmas chaves | `space-session.test.tsx`, `e2e/space-api.spec.ts` |
| 401 bloqueia principal e sessão em qualquer Space, após rotação de token e remount; 404 não bloqueia | idem |
| Logout e troca de principal, sessão ou Space limpam os dados na hora e abortam a leitura anterior | idem |
| Resposta atrasada, de outro Space ou 401 de contexto anterior é descartada | `space-session.test.tsx` |
| Callbacks do adapter que falham não expõem dados nem disparam leitura | idem |
| Corpo de erro, causa e token não chegam à tela, URL, storage, cookie ou console | idem, `e2e/space-api.spec.ts` |
| Redirect não é seguido | `e2e/space-api.spec.ts` |
| App de produção segue em "Sessão ainda indisponível" | `e2e/session.spec.ts`; busca no `dist` |

## Rework (Judge 84/100 sobre `0ce198f`)

| Achado | Correção |
|---|---|
| Mesmas chaves com token ausente mantinham `authorized` | O port é consultado de novo a cada aviso e ao fim de cada leitura; sem token utilizável, tudo é limpo |
| 401 não bloqueava outro Space da mesma sessão | Registro por principal e sessão, preso à instância do port (`rejected-sessions.ts`), sem token |
| Corpo de sucesso sem limite; id lido após `await` | Leitor com contador de bytes; id capturado no início |
| Headers de erro não conferidos | Ver aceite. Um 401 fora do contrato ainda bloqueia a sessão, mas aparece como erro genérico |

## Verificação local

Node 24.16.0 (o `.nvmrc` fixa 24.24.0), macOS arm64: lint, typecheck, Vitest (186 testes), build, Playwright (38 testes, desktop e mobile), `npm audit` (0 vulnerabilidades) e `tools/ci/check-ts-boundaries.cjs` passaram. O Playwright usou o Chromium 148 já instalado via `PLAYWRIGHT_CHROMIUM_EXECUTABLE`, não a versão gerenciada pelo Playwright 1.66.1; o CI precisa confirmar com ela.

Quatorze defeitos inseridos temporariamente no código do rework, um por vez, fizeram o Vitest falhar. Na primeira entrega foram sete, incluindo seguir redirect, detectado pelo Playwright.

Não executados: guardrails Python (exigem 3.11+, ausente na máquina), Gitleaks, OSV, smoke de integração com backend e leitor de tela.

**O que é mock:** o Vitest intercepta `fetch`. O Playwright usa navegador, CORS e HTTP reais, mas contra um servidor sintético em loopback, com port de sessão e token sintéticos injetados pelo teste. Não houve integração com o FastAPI, PostgreSQL ou um token assinado.

## Pendência para o Guardian: `WWW-Authenticate` e CORS

O contrato exige `WWW-Authenticate: Bearer` no 401, mas o CORS atual do backend (`backend/app/main.py`) não envia `Access-Control-Expose-Headers`. Em cross-origin o navegador esconde esse header, e o cliente não distingue "ausente" de "escondido". Enquanto isso não mudar, **todo 401 cross-origin aparece como erro genérico**, não como "Você não está autenticado". Os dados são limpos e a sessão é bloqueada nos dois casos. O E2E cobre o header exposto e o escondido.

Saídas possíveis, fora desta fatia: o backend expor o header, ou servir frontend e API na mesma origem.

## Decisões para revisão

- `ConnectedApp` não é usado por `main.tsx`: sem adapter de sessão, ligá-lo só poderia simular autenticação.
- O bloqueio por 401 vale enquanto a instância do port existir. O adapter deve manter uma instância por página e nunca reutilizar `sessionKey`; recriar o port ou recarregar a página apaga o registro.
- O registro guarda até 64 sessões rejeitadas. Ao encher, bloqueia todas até recarregar, em vez de esquecer alguma.
- Rotação para outro token válido com as mesmas chaves mantém os dados e a leitura em voo; o token novo vale na próxima leitura. Se o token anterior receber 401, a sessão é bloqueada.
- Um token que some e volta com as mesmas chaves, sem 401, permite nova leitura.
- `Content-Length` malformado é ignorado, pois o contador de bytes decide.
- A base da leitura de Space aceita apenas a origem. O cliente de liveness ainda aceita prefixo de caminho.
- A leitura inteira, corpo incluído, expira em 5 segundos.
- Os limites de moeda e valor vêm de `src/api/space.ts`, transcritos do contrato; não há geração automática de cliente.

## Limites

- Faltam o adapter real de sessão, login, refresh, descoberta de Spaces e gravação do orçamento.
- Uma revogação só aparece na próxima leitura; não há revalidação periódica.
- Com dois `ConnectedApp` no mesmo port, um 401 visto por um só chega ao outro no próximo aviso do port.
- Limpar o estado remove as referências do app, mas não garante apagar o token da memória do navegador.
