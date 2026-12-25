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

## Domínio e acesso a Space (AO-102; EO-01 / EO-11)

- IDs opacos UUID v4 canônicos, `PrincipalId` e `SpaceId` são tipos distintos.
  IDs não são credenciais nem autorizam acesso.
- `Principal` representa identidade já autenticada por uma fronteira confiável.
  Criá-lo ou receber um UUID de um caller não é autenticação. Nenhuma credencial,
  sessão, mock de autenticação ou bypass foi criado.
- `GetSpace` aceita apenas o principal e o ID de um Space. A porta
  `SpaceReadRepository.find_access_snapshot` exige os dois IDs e uma leitura
  consistente de Space + membership, sem listar outros objetos. A policy
  revalida membership ativo, papel reconhecido (owner/member, ambos sem
  privilégio extra de leitura), identidade e Space requisitado a cada leitura;
  revogação, ausência, objeto inexistente ou snapshot fora do escopo retornam
  o mesmo erro `SpaceUnavailable`. Falhas operacionais não expõem detalhes. A fronteira
  reconstrói o snapshot e IDs/payload aninhados por constructors validados,
  retornando uma cópia independente; slots ausentes ou registros inválidos
  também resultam na mesma indisponibilidade. Não compara valores aninhados
  inválidos por igualdade. Isso protege contra dados de adapter malformados;
  código Python arbitrário executado em processo continua parte da fronteira
  de confiança, e adapter/DB reais precisam ser confiáveis.
  O futuro adapter real deve garantir consistência da leitura (uma consulta
  com join ou transação equivalente), sem reusar grants após revogação.
- `BudgetPreference` armazena limite inteiro em unidades menores de uma moeda
  explícita (`BRL` ou `USD`, ambas em centavos); de zero ao máximo técnico
  de int32. Zero significa nenhum gasto permitido, não ilimitado. Sem float,
  arredondamento, conversão cambial, inferência de custos, saldo ou cobrança. Os
  valores de moeda, papel e status devem ser membros canônicos de seus enums;
  valores não reconhecidos ou pseudo-membros fabricados não são aceitos.
  Este valor não é autorização para efetuar gastos; futuras chamadas devem
  passar por política de custo e aprovação própria.
- Dados de teste são sintéticos; a implementação em memória fica exclusivamente
  nos testes. As entidades não exibem IDs, nome ou budget de Space no repr
  padrão. Nenhum logging de PII é introduzido.

Neste slice, a única rota HTTP continua `/health` pública. Autenticação real,
endpoints protegidos e persistência consistente seguem para próximas fatias
após definição de ADR e validação de fronteiras. Não exponha o caso de uso
diretamente enquanto não houver autenticação e autorização verificadas.

## Fronteira de autenticação (AO-103; EO-01 / EO-11)

Primeira implementação offline de verificação de JWT de acesso e associação
confiável (issuer, subject) → PrincipalId, descrita em
[ADR-0002](../docs/adr/0002-authentication-boundary.md). RS256, chave pública
RSA e configuração explícita; PyJWT/cryptography pinados e lock atualizado.
Mensagens de erro genéricas e nenhuma associação automática. O case
`Authenticate` recebe o token, não um actor ID vindo do cliente. Testes usam
somente chaves efêmeras e fixtures sintéticas. O adapter não faz login/JWKS
remoto nem provisiona identidade; replay prevention, rotação, TLS, integração
HTTP e storage real são pendentes. A única rota HTTP permanece `/health`;
nenhum endpoint protegido é exposto.

### AO-104: implantação da fronteira PostgreSQL (ainda offline)

`app/adapters/postgres_read.py` implementa os dois ports de leitura com
Psycopg puro e PostgreSQL 17. Não é instanciado pelo app HTTP. A instalação
exige libpq de sistema mantida e atualizada. O ambiente de teste isolado usa
`uv run --locked python scripts/test_postgres.py` em Linux/amd64 com Docker
disponível; executa PostgreSQL oficial fixado por digest, dados sintéticos,
conexão de loopback, role leitora separada, cleanup e migrations up/down em
banco descartável. Não aponte testes a banco real. Para o restante da suíte:
`uv run --locked pytest -m 'not postgres'`. O backend CI exige os dois.

O DDL incremental em `migrations/0001_identity_space.up.sql` é aplicado
explicitamente pelo futuro operador de migração; nada ocorre no startup.
`down.sql` é destrutivo, exclusivamente para testes descartáveis, não um
procedimento de rollback de produção. Sem provisioning, escrita pública,
cadastro, provider de identidade ou endpoints protegidos. Ver
[ADR-0003](../docs/adr/0003-postgres-read-boundary.md).
