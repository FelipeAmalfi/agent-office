# AO-205 / EO-04: Mission Control somente leitura (frontend)

- Base: `origin/develop` em `935ff614f6815d23b5f31da2252c99b3802418e6`. Branch: `feat/AO-205-claude-mission-control`. Destino: `develop` (Squash and merge, por Felipe, após revisão independente).
- O head SHA fica no handoff e no PR, pois um commit não pode conter o próprio SHA.
- Escopo: somente `frontend/`. Sem dependência, endpoint, contrato, workflow ou mudança em `src/main.tsx`.

## Cenários

Os testes foram escritos e falharam antes do código de produto. **O formato Given/When/Then veio depois do GREEN**, a pedido do coordenador: a tabela traduz cenários que já existiam e não faz parte da evidência de RED.

`U` é `src/features/mission-control/mission-control.test.tsx`; `E` é `e2e/mission-control.spec.ts`, em desktop e mobile. Todos os testes listados falharam no RED válido e passam no GREEN.

| Given | When | Then | Testes |
|---|---|---|---|
| App real, sem adapter de sessão | abre ou recarrega `/execucoes` | "Sessão ainda indisponível"; nenhuma fixture na tela ou no JavaScript do build | U `keeps the real app…`; E `production build…` |
| Space autorizado sem fonte de execuções | abre a página | "Execuções indisponíveis", nunca lista vazia | U `reports runs as unavailable…`; E `runs state unavailable` |
| Space autorizado | a lista está vazia ou a leitura falha | cada caso tem mensagem própria e nenhuma execução | U `shows … as its own state…`; E `runs state empty`, `error` |
| Sessão indisponível, não autenticada, pendente, negada ou com erro | recebe execuções prontas | mostra só o aviso de sessão | U `denies supplied runs…`; E `switching Space or losing access…` |
| Space A autorizado | recebe lista, vazio ou erro de outro escopo | "Execuções indisponíveis" | U `treats runs … from another scope…`; E `runs state mismatch` |
| Lista com os cinco status | abre a página | status em texto, contagem só do que está listado, nada selecionado | U `lists every status…` |
| Lista pronta | seleciona uma execução | etapas em ordem, "Sem evidência registrada" no que falta, estado final em texto, tempo e custo não medidos | U `shows ordered evidence…`, `shows partial progress…` |
| Lista com dado inválido | abre a página | erro para a lista toda, sem esconder uma linha | U `rejects the whole list…`, `rejects a list with repeated run keys` |
| Foco em uma linha | pressiona Enter ou Espaço | seleciona, mantém o foco e não altera URL, storage ou cookies | E `runs are selected by keyboard…` |
| Execução selecionada no Space A | troca para B, com mesmo nome e `runKey` | nada de A aparece; voltar a A não restaura a seleção | U `never carries a selection…`; E `switching Space…` |
| Execução selecionada | ocorre logout, pendência, negação, erro, indisponibilidade ou a linha some | a evidência some e não volta selecionada | U `clears the selection on…`; E `switching Space…` |
| Execução selecionada | a página recarrega | começa sem seleção | U `starts without a selection…`; E `runs are selected by keyboard…` |
| Execução selecionada | o mesmo Space entrega dados novos | mantém a seleção e mostra a evidência atual | U `keeps the selection in the same scope…` |
| Lista pronta | usa a página | só há botões de seleção; sem fetch, EventSource ou escrita em storage | U `offers only native selection buttons…` e verificação após cada teste |

A página não tem rascunho editável: o único estado local é a seleção. O isolamento do rascunho de orçamento segue coberto pelos testes da AO-203.

## RED e GREEN

Estado do RED: base acima, com apenas os testes e `src/demo/run-fixtures.ts` adicionados. Falhas por requisito ausente: a rota ainda mostrava "Mission Control em preparação".

| Etapa | Comando | Resultado |
|---|---|---|
| Base | `npm test` | 186 passaram |
| RED unitário | `npx vitest run src/features/mission-control/mission-control.test.tsx` | 43 falharam, 1 passou (parser da própria fixture) |
| RED E2E | `npx playwright test e2e/mission-control.spec.ts` | 14 falharam; 12 válidas |
| RED descartado | idem, `production build…` (2 das 14) | falha do harness ao ler o corpo de uma resposta 304; não conta como RED |
| RED refeito | idem, com `-g 'production build'`, ainda sem código de produto | 2 falharam por falta do aviso de sessão na rota |
| GREEN unitário | `npm test` | 230 passaram |
| GREEN E2E | `npx playwright test e2e/mission-control.spec.ts` | 14 passaram |

Ajustes nos testes após o RED, sem afrouxar asserção:

- a coleta dos scripts do build, antes da implementação (caso 304);
- `?.` e um cast redundantes, apontados pelo lint;
- um locator ambíguo do seletor "Execuções", que causou 2 timeouts na primeira rodada E2E após a implementação;
- dois títulos: `distinguishes …` virou `shows … as its own state…`, e `treats a … state from another scope…` virou `treats runs … from another scope…`;
- `test.step` e volta ao topo antes de cada captura.

Quatro defeitos inseridos temporariamente, um por vez, fizeram o Vitest falhar: seleção sem escopo (1 teste), seleção que volta com a linha (1), escopo não conferido (4) e execução inválida aceita (8).

## Verificação local

Node 24.16.0 (o `.nvmrc` fixa 24.24.0), npm 11.13.0, macOS arm64: `npm ci --ignore-scripts`, lint, typecheck, Vitest 5.1.2 (230 testes), build, Playwright 1.66.1 (52 testes), `npm audit` (0 vulnerabilidades) e `tools/ci/check-ts-boundaries.cjs` passaram. O Playwright usou o Chromium 148 já instalado via `PLAYWRIGHT_CHROMIUM_EXECUTABLE`, não a versão gerenciada; o CI precisa confirmar com ela.

Não executados: guardrails Python (exigem versão mais nova que a 3.9 da máquina), Gitleaks, OSV, smokes de integração com backend e leitor de tela.

## Decisões e limites

- `RunsState` é modelo de apresentação, não contrato. `scopeKey` só é comparado com o `spaceKey` autorizado; não concede acesso.
- As regras de status e evidência repetem o domínio da AO-108 e devem vir do contrato quando existir uma operação de execuções.
- `App` assume execuções indisponíveis. `ConnectedApp` não as fornece, então um Space lido da API também mostra "Execuções indisponíveis".
- Em telas estreitas o detalhe fica abaixo da lista. Ele é uma região `aria-live`, mas a página não rola até ele.
- Se a linha focada some da lista, o foco volta ao documento.
- Fora desta fatia: API, SSE, retomada por evento, cancelamento e custo, também previstos na EO-04.

## Telas (dados sintéticos)

| Estado | Desktop | Mobile |
|---|---|---|
| Lista sem seleção | [ver](list-desktop.png) | [ver](list-mobile.png) |
| Detalhe | [ver](detail-desktop.png) | [ver](detail-mobile.png) |


## Rework independente — boundary de apresentação (Codex Cloud)

Head original do Claude `7f4a93249cd17f51b336b8f8bb62c3ca61195b7f`.
Parecer AppSec reproduziu shapes inválidos que escapavam de `resolveRuns`
ou provocavam exceção. Claude Desktop indisponível; Codex Cloud aplicou
correção mínima na mesma branch, preservando o commit original. Sem mudança
de layout, screenshots, dependência, transporte, contrato ou efeito.

| Given | When | Then | Prova (U) |
|---|---|---|---|
| Space autorizado, escopo igual, lista/linha/etapa nula, não objeto, array inválido ou esparso, discriminação desconhecida ou string inválida | resolver lista | erro genérico, rejeitar lista inteira, sem passar dados brutos à UI | `given matched scope and %s, when resolving, then reject the entire list` (19 variantes) |
| lista pronta e execução selecionada | lista do mesmo escopo torna-se inválida | limpa lista/detalhe, exibe erro e não restaura seleção ao voltar a válida | `given a selected run…` |
| fonte ausente, escopo inválido ou diferente | resolver | indisponível, sem ler linhas do outro escopo | `given invalid or mismatched scope…` |
| valores válidos no limite ou lista vazia | resolver | mesmo comportamento de ready/empty | `given valid bounded data or empty rows…` |
| linha com getter ou dados herdados; dados válidos com campos extras | resolver | rejeitar getter/herdado sem invocá-lo; retornar apenas campos da projeção conhecida | `given matching scope with an accessor or inherited row…`, `given valid data carrying extra fields…` (cobertura adicional GREEN) |

**RED significativo:** checkout isolado no head original, `npm ci --ignore-scripts
--no-audit --no-fund` com lock existente, Node 24.24.0 / npm 11.21.3.
Antes de editar `runs.ts`, executar `npm test -- --run
src/features/mission-control/mission-control.test.tsx --reporter=dot`: exit 1,
20 falharam / 46 passaram (66). Reexecutado após ajustar fixture para buracos
reais no array, ainda antes de código: mesmos 20/46. Falhas de comportamento
observadas: exceções por null e objeto React child, objeto inválido considerado
vazio, discriminante desconhecido ou dados inválidos aceitos. Não são falhas
de setup. Positivo válido/vazio passou antes e depois. O RED histórico do
Claude continua relato original acima, não reexecutado aqui.

**GREEN + refactor + rerun:** guarda de entrada desconhecida valida objetos
e arrays densos, campos próprios de dados, os limites locais de apresentação
de 128/120/1024 unidades UTF-16 para chave/nome/evidência, respectivamente,
não vazios, status/workflow conhecidos, ordem/prefixo e chaves únicas; retorna
apenas snapshot da projeção validada. Escopo diferente ou ausente retorna
indisponível; não lê linhas de outro escopo. Escopo igual e dado inválido vira
erro genérico sem raw exception. Primeiro focused GREEN 66/66; typecheck
passou, lint indicou casts/condição redundantes. Ajustados sem mudar aceites,
acrescidas duas verificações de getter/campo extra como cobertura GREEN
(sem inventar RED).
`npm run typecheck`, `npm run lint`, `npm test -- --reporter=dot`
(254/254, 7 arquivos), `npm run build`, `git diff --check`: PASS.
Nenhum marcador sintético de fixture de Run no build de produção. O ambiente
temporário desconectou após a execução; o checkout foi recriado do head
original e a mesma alteração restaurada para rerun final antes da publicação.
Sem Chromium gerenciado instalado no ambiente de rework, então Playwright
não foi executado localmente; exigir o runner CI no novo head, sem reutilizar
evidência anterior. Limites locais não equivalem a um contrato futuro,
autenticação ou sandbox contra código arbitrário de adapter; a sessão ainda
é não conectada em produção. Nenhuma chamada paga, request ou storage.
