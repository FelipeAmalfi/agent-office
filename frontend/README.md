# Frontend

Aplicação React + TypeScript + Vite independente. Não existe código executável, ambiente ou manifesto ativo ainda.

Estrutura planejada:
- `package.json` + lockfile próprio: manifesto e dependências do frontend.
- `src/app/`: composição, rotas, shell, sessão.
- `src/features/`: slices de chat, mesa, agentes, execução, projetos, whiteboard, aprovações e configurações.
- `src/components/`: design system; componentes compartilhados.
- `src/api/`: cliente gerado a partir de OpenAPI + validação de limites externos.
- `src/test/` e/ou `e2e/`: fixtures sintéticas, testes e mocks contratuais.

TanStack Query, roteamento, estado local e componentes serão avaliados conforme necessidade. Sem chamadas diretas de LLM, banco ou MCP pelo navegador. Nenhuma chave nos arquivos ou variáveis públicas. O cliente conversa com o backend por URL HTTP configurável, usa SSE para atualizações e converte respostas conforme contrato. Estado da UI não é fonte canônica.

Pipeline futuro `.github/workflows/frontend.yml` acionado por `frontend/**` ou `contracts/**`, com TypeScript estrito, ESLint, unitários, build, E2E em mocks/fixture e verificação do cliente gerado. Deploy estático separado. Nenhum import de módulos Python; compartilhamento exclusivamente por contrato.
