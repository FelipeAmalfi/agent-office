# Backend

Aplicação Python independente do frontend (Python 3.12, FastAPI e uvicorn). Esta
primeira fatia executável oferece apenas a liveness pública `GET /health` com
`{"status":"ok"}`. O endpoint operacional informa que o processo respondeu;
não confirma banco, runtime de IA, autenticação ou prontidão de dependências.
Esses componentes e os endpoints de negócio de
[OpenAPI proposto](../contracts/openapi.yaml) permanecem para fatias posteriores.
Nenhum serviço externo ou credencial é exigido.

## Desenvolvimento local

Instale Python 3.12 e [uv](https://docs.astral.sh/uv/). O manifesto está em
`pyproject.toml` e todas as dependências diretas e transitivas, inclusive de
desenvolvimento, são resolvidas no `uv.lock` versionado.

```sh
cd backend
uv sync --locked
uv run --locked uvicorn app.main:create_app --factory --host 127.0.0.1 --port 8000
# Em outro terminal:
curl -fsS http://127.0.0.1:8000/health
```

## Configuração

- `AGENT_OFFICE_ALLOWED_ORIGINS`: origens HTTP(S) explícitas separadas por
  vírgula (por exemplo `http://localhost:5173`). Padrão: vazio, sem CORS;
  o proxy local do frontend dispensa esta configuração. Nunca aceita curingas,
  credenciais de URL ou credenciais CORS.
- `AGENT_OFFICE_EXPOSE_DOCS`: `true` habilita `/docs` e `/openapi.json`
  para desenvolvimento; padrão `false`. O OpenAPI da aplicação contém só rotas
  implementadas, distinto do contrato proposto do produto.

## Qualidade

```sh
uv run --locked ruff check .
uv run --locked ruff format --check .
uv run --locked ty check
uv run --locked pytest
uv run --locked openapi-spec-validator ../contracts/openapi.yaml
```

- `app/main.py`: composition root e factory FastAPI; `app/config.py`:
  configuração validada, sem carregamento de segredos.
- `app/domain/`: entidades e regras puras, sem frameworks.
- `app/application/`: casos de uso e ports; `application/ports/` declara
  protocolos somente quando surge uma necessidade concreta.
- `app/adapters/`: infraestrutura (banco, LLM, MCP, fila e storage quando
  aprovados); nenhuma conexão nesta fatia.
- `app/api/`: transporte FastAPI e schemas.
- `app/workflows/`: adapters de runtime, aguardando ADR.
- `tests/`: configuração, liveness HTTP, limites de CORS, documentação e
  dependências entre camadas.

O pipeline independente `backend-gate` executa os mesmos checks para PRs em
`develop` ou `main`, sem depender de arquivos TypeScript. O check fica
explicitamente disponível em todos os PRs das branches de integração/release;
a proteção obrigatória do host permanece configuração externa ao código.

Sem DB, auth, runtime de agentes, integração de ferramentas, migrações,
deploy ou CI de frontend nesta fatia. Não use este servidor como ambiente
de produção enquanto os ADRs e gates de segurança estiverem pendentes.
