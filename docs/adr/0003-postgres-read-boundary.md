# ADR-0003 — Persistência PostgreSQL de leitura

**Status:** proposta AO-104, EO-01/EO-11. Nenhum banco real, serviço remoto,
login ou endpoint é provisionado. Complementa ADR-0002; não o substitui.

## Decisão

PostgreSQL 17 com Psycopg 3 puro, SQL explícito/parametrizado, mantendo
ports existentes. Para duas consultas e primeira migration, ORM e Alembic
adicionariam superfície e dependências sem benefício imediato. Não é
descartada adoção futura; migrations incrementais e ferramenta/revisão
operacional serão tratadas antes de deploy.

DDL transacional versionado cria schema dedicado, sem acesso PUBLIC,
principals/Spaces UUIDv4, membership PK (principal_id, space_id) com FKs,
status/role enumerados, orçamento inteiro não negativo (32 bits) BRL/USD,
external binding PK (issuer, subject) na collation C, FK para principal,
flag active. Índices cobrem FKs reversas. Sem defaults de autoridade,
auto-provisionamento ou deleção em cascata. DDL verifica formato básico,
restrições e limites; validação de URL e categorias Unicode de nomes
continua no domínio na leitura, sem alegar equivalência exata entre
expressões regulares SQL e Python. `up` falha se schema existe; `down`
destrutivo não usa CASCADE e serve apenas à suíte em banco descartável.

Cada consulta abre conexão nova, transação de leitura READ COMMITTED com
statement/lock/connect timeouts, fecha/rollback por context manager.
Um único SELECT JOIN filtra principal+Space+membership ativo e obtém
snapshot na mesma instrução MVCC, sem cache de grants. Revogação commitada
antes da próxima consulta nega; concorrência não promete revogação
retroativa de leitura iniciada. Binding é par exato issuer/subject ativo,
sem fallback. SQL schema-qualified, fixed search_path, binds via driver.
Adapter reconstrói e valida domínio antes de devolver snapshot, app
continua revalidando. Erros de I/O sanitizados; sem dados de conexão/row
nos erros ou repr, sem logs PII. Conexão confiável é injetada na composição
futura; runtime não lê configuração automaticamente nem cria DB.

## Dependências revisadas

[Psycopg 3.3.11](https://pypi.org/project/psycopg/3.3.11/) de 23/12/2026;
[upstream](https://github.com/psycopg/psycopg),
[docs](https://www.psycopg.org/psycopg3/docs/basic/install.html),
[advisories](https://github.com/psycopg/psycopg/security/advisories).
Metadata SPDX LGPL-3.0-only, sem proveniência PyPI nesta release; pin e
hashes oficiais PyPI em uv.lock. Uso como dependência dinâmica, não
copiamos/modificamos/reempacotamos biblioteca; revisão da licença antes
de distribuição. Única transitive nova no lock: [tzdata 2026.6](https://pypi.org/project/tzdata/2026.6/) somente
Windows (Apache-2.0; proveniência PyPI confirmada); typing-extensions já existente.
Psycopg usa libpq do SO, não binários empacotados, nenhuma instalação
de sistema pelo CI, sem fallback para driver alternativo. Manter libpq
atualizada é responsabilidade operacional; OSV dos lockfiles não substitui
scan de imagem nem pacote do SO. Consulta a advisories limitada; CI OSV
obrigatório, não garantia de ausência de CVEs.

## Verificação e limites

A suíte real usa imagem oficial Docker Library postgres:17-bookworm,
linux/amd64 manifest
`sha256:c971265bf9c7e0a53d124a8d1d08ec8ced4d51476eba8ae119301a925f8b83f5`
(index
`sha256:b05ed042e6779f57c6a9b67eb475035c254a7ac8b6dfb1280491aa5bd83da3b8`),
confirmada pelo registry público 25/12/2026. Docker valida digest; harness
verifica plataforma e server major 17, divulga versões, aguarda readiness
limitada e remove container/volume ao final. Porta de host só loopback,
segredo efêmero por execução, admin só migration/seed e role leitora
sem DML/DDL, sem Docker mount do repositório. Sem segredos persistidos.
CI executa testes PostgreSQL obrigatoriamente, não SQLite/mock.

Leitora de integração tem SELECT nos quatro objetos, sem RLS: processo
e credenciais do adapter são confiáveis; isto não é isolamento de
SQL/arbitrary code em processo comprometido. Antes de produção:
least privilege por operação, TLS/mTLS e secrets manager, pool/limites
de conexões e rate-limit, schema owner/migrator separado (sem app
proprietário), backup/restore, failover, monitoramento sanitizado,
política de revogação e threat model/decisão RLS, migrations com
controle de versões/rollback operacional. Não implementar ainda
write path, projetos, autenticação HTTP, cobrança ou provedor externo.
