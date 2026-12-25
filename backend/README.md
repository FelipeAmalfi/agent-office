# Backend

Aplicação Python independente, prevista em FastAPI + Pydantic + PostgreSQL. Não existe código, ambiente ou manifesto ativo ainda.

Estrutura planejada (pode ser revisada após ADR):
- `pyproject.toml` + arquivo lock escolhido no ADR técnico: único manifesto e dependências Python.
- `app/domain/`: entidades, regras e invariantes, sem frameworks.
- `app/application/`: casos de uso e ports.
- `app/adapters/`: banco, LLM, MCP, fila, scheduler e armazenamento.
- `app/api/`: transporte FastAPI, autenticação, validação e OpenAPI.
- `app/workflows/`: adapters de runtime de agentes e coordenação.
- `tests/`, `migrations/`, configuração local e Dockerfile próprio se aprovado.

O pipeline futuro `.github/workflows/backend.yml` será acionado por mudanças em `backend/**` ou `contracts/**`, com lint (Ruff), type checking, unitários, integração, migrações, contrato, fronteiras, scanner de dependências e cobertura de invariantes. A definição do runtime e do mecanismo de lock é posterior à avaliação. Não importa arquivos TypeScript ou diretórios do frontend; não serve assets do frontend como acoplamento obrigatório.

Contrato público proposto: [../contracts/openapi.yaml](../contracts/openapi.yaml). O runtime implementará apenas os endpoints aprovados da fatia corrente.
