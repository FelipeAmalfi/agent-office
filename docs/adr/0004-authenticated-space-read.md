# ADR-0004 — Leitura de Space autenticada

**Status:** proposta AO-105 (EO-01/EO-11 S1), Guardian GO condicionado. Adição
compatível ao contrato 0.2.0, API /api/v1; não autoriza deploy, login, DB real
nem credenciais reais. Complementa ADR-0002 e ADR-0003.

## Contrato

GET /api/v1/spaces/{spaceId}; UUIDv4 lowercase canônico. Apenas DTO fechado
(id, displayName, budget {currency BRL/USD, limitMinor int32 não negativo}).
Sem identidade externa/interna, papéis, lista/discovery, projetos, cobrança
ou sessão de navegador. O cliente precisa conhecer o Space; a UI/discovery
será outra fatia após política de sessão, sem guardar credencial no cliente.

Header Authorization único, bruto ASGI, case-insensitive para esquema
Bearer, um espaço e token compact ASCII até 8192 caracteres, sem padding,
tabs, coalescing por vírgula, CRLF/obs-fold, cookies ou query. Verificador
existente aplica assinatura/claims estritos; nenhum actor/role/Space do JWT,
header ou query confere autoridade. Não há I/O DB se header malformado ou
assinatura/claims inválidos (com config válida).

Precedência: header ausente/malformado → 401; sintaxe válida mas config
indisponível → 503; verificação/associação negadas → 401; falha operacional
→ 503; UUID inválido depois de autenticar → 404; query ou corpo inesperado
depois de UUID válido → 400 (stream interrompido após primeiro chunk não
vazio, espera máxima de 1s; sem echo); objeto sem membership ativo/inexistente
→ 404; falha operacional DB → 503. Falha inesperada antes dos headers de
resposta sob o prefixo protegido também retorna 503 genérico; registra apenas
categoria fixa de falha, sem exceção/trace/valores. Se resposta já começou,
no-store já foi enviado e a conexão é interrompida com erro sanitizado, sem
segunda resposta. Cancelamento não é capturado. 401 com WWW-Authenticate: Bearer. Erros
application/problem+json fechados, code/title/status genéricos, sem detalhe
ou request target; Cache-Control no-store em todas respostas de GET e
também preflight/métodos sob o prefixo. CORS origens explícitas, GET e
Authorization sem credenciais. Rotas não implementadas não passam a existir;
OpenAPI vivo mostra apenas health e Space; docs opt-in. /health permanece
liveness independente, não readiness nem garantia de acesso ao DB.

## Composição confiável

Configuração all-or-none do operador no ambiente do servidor, carregamento
bounded de arquivo regular público PEM RSA (não aceita chave privada/chaves
múltiplas) e CA pública. Sem fetch/JWKS remoto, geração de credencial no app,
provisionamento ou modo simulado de auth. Arquivos/config precisam ser
protegidos/imutáveis por operação futura. Config inválida/ausente deixa
rota protegida indisponível sem expor detalhes. Não oferece autenticação
por actor ID. O factory aceita fonte de configuração confiável para teste,
mas sempre aplica os mesmos requisitos, sem bypass.

Conninfo construída por Psycopg a partir de host único (não Unix socket ou
lista), porta, banco, role leitora, segredo externo não logado nem repr,
CA explícita. sslmode verify-full e SCRAM obrigatórios, gssencmode disable,
sslcertmode disable (sem cert cliente ambiente), passfile /dev/null; libpq
17+ requerida. Não permite DSN bruto via ambiente nem fallback PG*, inclusive
hostaddr/service/options/sslmode/passfile. Portas mantêm fixed search_path e
timeouts, transações de leitura em conexões novas. Rejeita ambient PG* também
no momento da consulta, sem mutar ambiente. Operador precisa role de leitura
com grants mínimos e sem privilégios administrativos, não owner/migrator.

Autenticação binding e autorização membership se dão em duas transações
fresh, sem caching de grants. Revogação commitada antes da respectiva
consulta é observada; revogação em trânsito não cancela leitura já
autenticada. Nenhuma claim de revogação retroativa, RLS, transação única
entre ambas, proteção a código arbitrário em processo ou segurança de
produção. Uma futura operação de escrita exigirá política/checagem no
momento do efeito.

## Evidências e bloqueios

Testes HTTP/contrato/header/config offline; CI PostgreSQL real com TLS
verify-full e CA/cert SAN IP de loopback gerados somente por execução
descartável, role leitora, migração admin, JWT RSA assinado efêmero e
Uvicorn loopback sem access logs, socket transferido ao processo filho e
cliente sem proxy ambiental. Startup/encerramento limitados; cleanup opera
somente no processo próprio. Negativos CA/hostname, scope, actor
claim, JWT assinado expirado antes de path/query/body inválidos, revogação,
erro operacional/inesperado e no-store; sem OAuth ou DB externo.
Harness rejeita PG*/DOCKER_* ambientais, força socket Docker Unix local,
config Docker isolado sem credencial e mount apenas diretório TLS
temporário read-only; imagem oficial fixada por digest como ADR-0003.
Cleanup/timeout fail closed, CI requer execução real, sem SQLite/mock.

**Antes de qualquer produção/acesso externo:** TLS HTTPS e proxy confiável,
rate-limit por origem/identidade, limites de header/request/conexões e
concorrência/backpressure, timeouts de servidor, logs de acesso desativados
(`--no-access-log`) ou sanitizados no proxy e observabilidade sem PII;
não confiar headers forwarding sem proxy aprovado. Segredos de servidor
gerenciados, isolamento de role/grants, rotação/revogação chave/token,
replay e sessão/refresh/PKCE, seleção de provider e política browser,
RLS/threat model, backup/migrator/retention e auditoria de dependências
de SO/imagem. Sem rate limiting distribuído ou deployment nesta fatia.
