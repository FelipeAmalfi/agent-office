# AO-204 / EO-01: leitura de Space no frontend

- Base: `origin/develop` em `8161032`. Branch: `feat/AO-204-claude-space-api`. Destino: `develop` (Squash and merge, por Felipe, após revisão independente).
- O head SHA fica no handoff e no PR, pois um commit não pode conter o próprio SHA.
- Escopo: somente `frontend/`. Sem dependência, endpoint, contrato ou workflow novo.

## Aceite

| Critério | Evidência |
|---|---|
| DTO fechado, UUIDv4 canônico, BRL/USD, inteiro 0..2147483647, `no-store`, JSON | `src/api/space.test.ts` |
| Origem fixa, HTTPS, loopback HTTP só com opção explícita | idem |
| Sem destino, id ou token válido, nenhuma requisição sai | idem |
| 401 limpa o estado; 404 vira acesso negado sem motivo; o resto vira erro genérico; sem retry | idem, `space-session.test.tsx`, `e2e/space-api.spec.ts` |
| Corpo de erro, causa e token não chegam à tela, URL, storage, cookie ou console | idem |
| Logout e troca de principal, sessão ou Space limpam os dados na hora e abortam a leitura anterior | `space-session.test.tsx`, `e2e/space-api.spec.ts` |
| Resposta atrasada ou de outro Space é descartada | `space-session.test.tsx` |
| Rascunho isolado também entre principais no mesmo Space | idem |
| Redirect não é seguido | `e2e/space-api.spec.ts` |
| App de produção segue em "Sessão ainda indisponível" | `e2e/session.spec.ts`; busca no `dist` |

## Verificação local

Node 24.16.0 (o `.nvmrc` fixa 24.24.0), macOS arm64: lint, typecheck, Vitest (138 testes), build, Playwright (30 testes, desktop e mobile) e `npm audit` (0 vulnerabilidades) passaram. O Playwright usou o Chromium 148 já instalado via `PLAYWRIGHT_CHROMIUM_EXECUTABLE`, não a versão gerenciada pelo Playwright 1.66.1; o CI precisa confirmar com ela.

Sete defeitos inseridos temporariamente (id divergente, sem checagem de `no-store`, resposta atrasada, troca sem aviso, chave de rascunho, HTTP em loopback, seguir redirect) fizeram os testes falhar, como esperado.

O check de fronteiras TypeScript (`tools/ci/check-ts-boundaries.cjs`) passou. Não executados: guardrails Python (exigem 3.11+, ausente na máquina), Gitleaks, OSV, smoke de integração com backend e leitor de tela.

**O que é mock:** o Vitest intercepta `fetch`. O Playwright usa navegador, CORS e HTTP reais, mas contra um servidor sintético em loopback, com port de sessão e token sintéticos injetados pelo teste. Não houve integração com o FastAPI, PostgreSQL ou um token assinado.

## Decisões para revisão

- `ConnectedApp` não é usado por `main.tsx`: sem adapter de sessão, ligá-lo só poderia simular autenticação.
- A base da leitura de Space aceita apenas a origem. O cliente de liveness ainda aceita prefixo de caminho.
- 401 e 404 são decididos só pelo status; o corpo e o `no-store` dessas respostas não são conferidos, pois ambas já resultam em nenhum dado.
- A leitura expira em 5 segundos, como a de liveness.
- Trocar apenas o token, com o mesmo `sessionKey`, não refaz a leitura. Após um 401, o adapter precisa abrir uma sessão nova.
- Os limites de moeda e valor passaram a vir de `src/api/space.ts`, transcritos do contrato; não há geração automática de cliente.

## Limites

- Faltam o adapter real de sessão, login, refresh, descoberta de Spaces e gravação do orçamento.
- Uma revogação só aparece na próxima leitura; não há revalidação periódica.
- Limpar o estado remove as referências do app, mas não garante apagar o token da memória do navegador.
