# Frontend — Agent Office

Fundação executável independente (React + TypeScript + Vite). O primeiro slice traz a navegação responsiva do escritório, o dashboard vazio, estados de preparação e um indicador de liveness. Não há autenticação, dados reais, execução de agentes nem integrações de domínio.

## Executar isoladamente

Requer Node.js 24 (`.nvmrc` fixa a versão de desenvolvimento) e npm 11+. A partir de `frontend/`:

```sh
npm ci --ignore-scripts --no-fund
npm run dev
```

Abra `http://localhost:5173`. O roteador usa hash (`/#/agentes`, por exemplo), então o build estático pode recarregar uma rota sem reescrita de servidor. A interface funciona sem backend em **Modo local**, sem afirmar que existe conexão ou atividade real.

Para verificar o backend local, copie `.env.example` para `.env.local` e configure `VITE_API_BASE_URL` com a origem HTTP(S) do backend (ex.: `http://localhost:8000`), **sem** o prefixo `/api/v1`. A única chamada desta fundação é `GET /health`; o cliente exige HTTP 200 e valida o JSON exato `{"status":"ok"}`, não envia cookies ou credenciais, cancela chamadas ao desmontar a tela e diferencia timeout, resposta inválida, configuração inválida e indisponibilidade. O serviço precisa permitir o origin do frontend por CORS. O rótulo "API respondeu" indica apenas liveness; não comprova prontidão, autorização, disponibilidade de banco ou dos futuros domínios.

Não coloque segredos em `VITE_*`, pois o processo de build incorpora essas variáveis no JavaScript público. Nenhuma chamada direta a LLM, banco ou MCP é feita pelo navegador.

## Verificações

```sh
npm run lint
npm run typecheck
npm run test
npm run build
# Para um teste real do build em desktop e mobile:
npx playwright install chromium
npm run test:e2e
```

Quando um Chromium compatível já está instalado, é possível usar `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/caminho/chromium npm run test:e2e`; CI usa o browser gerenciado pelo Playwright. Não há dependência do backend nos testes. `npm run preview` serve o build, não é servidor de produção.

## Estrutura

- `src/app/`: composição, catálogo de rotas, shell de navegação.
- `src/features/home/`: primeira fatia, dashboard/mesa sem dados de domínio.
- `src/components/`: controles compartilhados, ícones e estados vazios.
- `src/api/`: cliente tipado de liveness; futuros clientes seguirão OpenAPI/SSE.
- `src/test/`, testes próximos ao código e `e2e/`: fixtures sintéticas e navegação real.
- `package.json` e `package-lock.json`: dependências exatas independentes.

O design segue a paleta azul aprovada, não constitui implementação das 53 telas. Áreas novas são explicitamente marcadas como em preparação. O roadmap posterior acrescentará sessão/Space, chamadas autorizadas do backend e estados de domínio a partir do contrato versionado, mantendo build e CI independentes do backend.
