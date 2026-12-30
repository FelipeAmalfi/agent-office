# Frontend — Agent Office

Fundação executável independente (React + TypeScript + Vite). O primeiro slice traz a navegação responsiva do escritório, o dashboard vazio, estados de preparação e um indicador de liveness. Não há autenticação, dados reais, execução de agentes nem integrações de domínio.

## Executar isoladamente

Requer Node.js 24 (`.nvmrc` fixa a versão de desenvolvimento) e npm 11+. O workspace JS possui lock único na raiz ([ADR-0020](../docs/adr/0020-design-system-workspace.md)); a partir da raiz:

```sh
npm ci --ignore-scripts --no-fund
npm run dev --workspace agent-office-frontend
```

Abra `http://localhost:5173`. O roteador usa hash (`/#/agentes`, por exemplo), então o build estático pode recarregar uma rota sem reescrita de servidor. A interface funciona sem backend em **Modo local**, sem afirmar que existe conexão ou atividade real.

Para verificar o backend local, copie `.env.example` para `.env.local` e configure `VITE_API_BASE_URL` com a origem HTTP(S) do backend (ex.: `http://localhost:8000`), **sem** o prefixo `/api/v1`. A única chamada desta fundação é `GET /health`; o cliente exige HTTP 200 e valida o JSON exato `{"status":"ok"}`, não envia cookies ou credenciais, cancela chamadas ao desmontar a tela e diferencia timeout, resposta inválida, configuração inválida e indisponibilidade. O serviço precisa permitir o origin do frontend por CORS. O rótulo "API respondeu" indica apenas liveness; não comprova prontidão, autorização, disponibilidade de banco ou dos futuros domínios.

Não coloque segredos em `VITE_*`, pois o processo de build incorpora essas variáveis no JavaScript público. Nenhuma chamada direta a LLM, banco ou MCP é feita pelo navegador.

## Verificações

A partir de frontend/, com o workspace já instalado na raiz. A [biblioteca visual](../design-system/README.md) é testada separadamente; ainda não foi aplicada às telas.

```sh
npm run lint
npm run typecheck
npm run test
npm run build
# Para um teste real do build em desktop e mobile:
npx playwright install chromium
npm run test:e2e
```

Quando um Chromium compatível já está instalado, é possível usar `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/caminho/chromium npm run test:e2e`; CI usa o browser gerenciado pelo Playwright. O teste local acima não depende do backend. A suíte de integração abaixo é separada. `npm run preview` serve o build, não é servidor de produção.

## Smoke de integração HTTP real (opcional localmente)

Em checkout isolado, com Node.js conforme `.nvmrc`, Python 3.12, uv, Chromium compatível e portas 4173/8000 livres:

```sh
(cd ../backend && uv sync --locked --no-dev)
npm ci --ignore-scripts --no-audit --no-fund
VITE_API_BASE_URL=http://127.0.0.1:8000 npm run build
npm run test:e2e:integration
```

O teste usa o build estático servido por Vite e Uvicorn/FastAPI reais, ambos presos ao loopback. A fixture inicia somente seu próprio subprocesso do backend e termina-o inclusive em falha. Verifica contrato HTTP de liveness, CORS restrito à origem 4173, indisponibilidade após parar o processo e recuperação por retry após reiniciá-lo. O workflow `integration-gate` executa esta suíte separadamente; ela não comprova readiness, autenticação, banco de dados ou deploy. Para voltar ao teste de modo local, refaça o build com `VITE_API_BASE_URL=''` e rode `npm run test:e2e`.

## Sessão, Space e orçamento (AO-203)

O contrato 0.2.0 define a leitura de um Space conhecido, mas não sessão de navegador nem descoberta de Spaces. Por isso o app real sempre informa **Sessão ainda indisponível** em `/#/sessao` e `/#/orcamento`: não há login, chamada de rede ou dado de Space. Os demais estados (não autenticada, autorização pendente ou negada, erro e Space autorizado) chegam a `App` pela prop `session`.

Para vê-los, rode `npm run dev` e abra `http://localhost:5173/demo.html`. Uma faixa fixa identifica o **Modo demonstração** e permite trocar o estado sintético. `demo.html` não é entrada do build. Evidências e limites em [docs/evidence/AO-203](docs/evidence/AO-203/README.md).

## Leitura de Space (AO-204)

`src/api/space.ts` lê `GET /api/v1/spaces/{spaceId}` e valida a resposta contra o contrato fechado. `ConnectedApp` liga essa leitura às telas de sessão e orçamento a partir de um `SessionPort` confiável. **Ainda não existe adapter real desse port**, então `main.tsx` usa `App` diretamente e o build não faz essa chamada.

- `VITE_API_BASE_URL` precisa ser só a origem, em HTTPS. HTTP só vale em loopback e com `allowLoopbackHttp` explícito, reservado a desenvolvimento.
- O token de acesso vem do port, fica em memória e só entra no header `Authorization`. Nunca o coloque em storage, cookie, URL, log ou `VITE_*`.
- O adapter deve manter uma única instância do port, notificar logout, troca de principal, sessão ou Space e perda do token, e usar um `sessionKey` novo a cada login. Um 401 bloqueia a sessão em todos os Spaces.
- Com o CORS atual do backend, um 401 cross-origin aparece como erro genérico; veja a pendência na evidência.

Evidências e limites em [docs/evidence/AO-204](docs/evidence/AO-204/README.md).

## Mission Control (AO-205)

`/#/execucoes` mostra lista e detalhe de execuções, somente leitura. **Não existe API de execuções**, então o app real informa indisponibilidade e nunca simula atividade. Para ver os estados sintéticos, use os seletores "Estado" e "Execuções" em `demo.html`.

Evidências e limites em [docs/evidence/AO-205](docs/evidence/AO-205/README.md).

## Estrutura

- `src/app/`: composição, catálogo de rotas, shell de navegação.
- `src/domain/`: valores puros usados por telas, sessão e clientes de API; não importa nada.
- `src/features/home/`: primeira fatia, dashboard/mesa sem dados de domínio.
- `src/features/session/`: estados de sessão/autorização e Space em uso.
- `src/features/budget/`: preferência de orçamento, com valores exatos em centavos.
- `src/features/mission-control/`: lista, detalhe e regras de exibição de execuções.
- `src/features/projects/`: catálogo e detalhe de projetos, somente leitura e por propriedades; ainda sem rota de produto.
- `src/demo/` e `demo.html`: estados sintéticos para testes e demonstração; fora do build de produção.
- `src/components/`: controles compartilhados, ícones e estados vazios.
- `src/api/`: clientes tipados de liveness e de leitura de Space; futuros clientes seguirão OpenAPI/SSE.
- `e2e/harness/`: página só de teste, servida pelo dev server, com port de sessão injetado pelo Playwright.
- `src/test/`, testes próximos ao código e `e2e/`: fixtures sintéticas e navegação real.
- `package.json` e `package-lock.json`: dependências exatas independentes.

O design segue a paleta azul aprovada, não constitui implementação das 53 telas. Áreas novas são explicitamente marcadas como em preparação. O roadmap posterior acrescentará sessão/Space, chamadas autorizadas do backend e estados de domínio a partir do contrato versionado, mantendo build e CI independentes do backend.
