# Backend

Aplicação Python independente do frontend (Python 3.12, FastAPI e uvicorn). Esta
fatia executável oferece a liveness pública `GET /health` com
`{"status":"ok"}`. O endpoint operacional informa que o processo respondeu;
não confirma banco, runtime de IA, autenticação ou prontidão de dependências.
A leitura protegida de um Space está disponível apenas com configuração confiável
completa. O [OpenAPI proposto](../contracts/openapi.yaml) contém ainda operações
futuras. Nenhuma credencial ou banco é exigido para liveness.

## Desenvolvimento local

Instale Python 3.12 e [uv](https://docs.astral.sh/uv/). O manifesto está em
`pyproject.toml` e todas as dependências diretas e transitivas, inclusive de
desenvolvimento, são resolvidas no `uv.lock` versionado.

```sh
cd backend
uv sync --locked
uv run --locked uvicorn app.main:create_app --factory --host 127.0.0.1 --port 8000 --no-access-log --no-proxy-headers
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
uv run --locked pytest -m 'not postgres'
uv run --locked python scripts/test_postgres.py
uv run --locked openapi-spec-validator ../contracts/openapi.yaml
```

- `app/main.py`: composition root e factory FastAPI; `app/config.py`:
  configuração comum validada; `app/space_composition.py`: composição protegida
  a partir de configuração explícita do operador.
- `app/domain/`: entidades e regras puras, sem frameworks.
- `app/application/`: casos de uso e ports; `application/ports/` declara
  protocolos somente quando surge uma necessidade concreta.
- `app/adapters/`: infraestrutura (banco, LLM, MCP, fila e storage quando
  aprovados); a persistência abre conexões PostgreSQL sob demanda.
- `app/api/`: transporte FastAPI e schemas.
- `app/workflows/`: adapters de runtime, aguardando ADR.
- `tests/`: configuração, liveness HTTP, limites de CORS, documentação e
  dependências entre camadas.

O pipeline independente `backend-gate` executa os mesmos checks para PRs em
`develop` ou `main`, sem depender de arquivos TypeScript. O check fica
explicitamente disponível em todos os PRs das branches de integração/release;
a proteção obrigatória do host permanece configuração externa ao código.

Sem provedor, sessão de login, runtime de agentes, integração de ferramentas,
migração automática ou deploy nesta fatia. Não use este servidor como ambiente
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

AO-102 originalmente não expunha domínio diretamente. AO-105 integra a
fronteira autenticada e autorizada, descrita abaixo.

## Fronteira de autenticação (AO-103; EO-01 / EO-11)

Primeira implementação offline de verificação de JWT de acesso e associação
confiável (issuer, subject) → PrincipalId, descrita em
[ADR-0002](../docs/adr/0002-authentication-boundary.md). RS256, chave pública
RSA e configuração explícita; PyJWT/cryptography pinados e lock atualizado.
Mensagens de erro genéricas e nenhuma associação automática. O case
`Authenticate` recebe o token, não um actor ID vindo do cliente. Testes usam
somente chaves efêmeras e fixtures sintéticas. O adapter não faz login/JWKS
remoto nem provisiona identidade; prevenção de replay, rotação e sessão real
permanecem pendentes. A integração HTTP/DB da AO-105 é descrita abaixo.

### AO-104: fronteira PostgreSQL

`app/adapters/postgres_read.py` implementa os dois ports de leitura com
Psycopg puro e PostgreSQL 17. AO-105 instancia o adapter no app somente com
configuração completa. Exige libpq de sistema 17+ mantida e atualizada. O ambiente de teste isolado usa
`uv run --locked python scripts/test_postgres.py` em Linux/amd64 com Docker
disponível; executa PostgreSQL oficial fixado por digest, dados sintéticos,
conexão de loopback, role leitora separada, cleanup e migrations up/down em
banco descartável. Não aponte testes a banco real. Para o restante da suíte:
`uv run --locked pytest -m 'not postgres'`. O backend CI exige os dois.

O DDL incremental em `migrations/0001_identity_space.up.sql` é aplicado
explicitamente pelo futuro operador de migração; nada ocorre no startup.
`down.sql` é destrutivo, exclusivamente para testes descartáveis, não um
procedimento de rollback de produção. Sem provisioning, escrita pública,
cadastro ou provider de identidade. Ver
[ADR-0003](../docs/adr/0003-postgres-read-boundary.md).


### AO-105: leitura autenticada de um Space

Contrato OpenAPI 0.2.0, caminho `GET /api/v1/spaces/{spaceId}`. Somente um Space
previamente conhecido, sem descoberta/lista, login, refresh ou escrita. O app
exige configuração completa abaixo, proveniente do operador confiável; não
coloque valores secretos em arquivos versionados, browser, argumentos de CLI
ou logs. Não use credenciais reais neste projeto ainda.

- `AGENT_OFFICE_AUTH_ISSUER`, `AUTH_AUDIENCE`, `AUTH_CLIENT_ID`, `AUTH_KEY_ID`
  (todos com prefixo AGENT_OFFICE_): escopo RS256 exato; `AUTH_PUBLIC_KEY_FILE`
  é caminho absoluto para um único PEM público RSA confiável.
- `AGENT_OFFICE_DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_READER`, `DB_PASSWORD`,
  `DB_CA_FILE` (todos com prefixo AGENT_OFFICE_): host único, porta, banco,
  leitor dedicado e credencial fornecida externamente, CA absoluta confiável.
  TLS verify-full e SCRAM obrigatórios, GSS e fallback de cert/passfile
  desabilitados. Variáveis PG* ambientais são rejeitadas. Não há fallback
  de interface de rede, credencial, CA ou provedor.
- Configuração ausente ou inválida mantém /health público e produz 503 para
  bearer sintaticamente válido; header ausente/malformado produz 401 primeiro.
- Respostas restritas e sem cache; 401 genérico com challenge Bearer; 404 igual
  para UUID inválido ou recurso indisponível ao principal; 400 para query ou
  corpo inesperado depois de autenticar e validar UUID; 503 operacional.
- Use o comando local acima com `--no-access-log` para não registrar IDs no
  request target. Debug desativado; não copie headers, corpo, query ou logs
  brutos de proxy. A configuração real de deployment seguro ainda é bloqueada.

A suíte PostgreSQL CI agora usa CA/certificado efêmeros em loopback, Docker
local explícito, hostname/CA negativos e Uvicorn HTTP real com JWT assinado
efêmero, sem credenciais reais. Harness só em runner/máquina descartável e
com Docker local, sem mounts de código/repositório. Veja
[ADR-0004](../docs/adr/0004-authenticated-space-read.md).
