# ADR-0006 — Ensaio real de leitura de Space pelo browser

**Status:** AO-107, QA PRE-CODE e Guardian GO condicionado. Testes exclusivamente
sintéticos; não provisiona login, credenciais reais, banco remoto ou deploy.

## Red → Green

Base: `e985e75d7b2d6b553f2d5eb063583b372afb7c1a` (develop).
Suite reproduzível: `cd backend && uv run --locked python scripts/test_postgres.py --browser`
(após instalar dependências frontend com npm ci --ignore-scripts --no-audit --no-fund,
Chromium Playwright lock via runner e PLAYWRIGHT_BROWSERS_PATH apontando à
instalação gerenciada). Exige Docker local efêmero e dependências locked dev.
Mantém a suíte PostgreSQL normal e liveness do bundle separadas.

Primeiro commit de testes `fa608ac2a0b044a5f3197f7736ab73b82079d88d`
falhou no startup de dois servidores Vite, não constitui RED válido.
Segundo commit de testes, sem modificar app,
`9181c1325eb3f02a0190a09f2a96a1d4ca9024d2` usa um Vite locked e um servidor HTTP
mínimo efêmero para a origem não aprovada. [Integration CI RED
51859604436](https://github.com/FelipeAmalfi/agent-office/actions/runs/51859604436)
(job 160331243005): PostgreSQL 170012/libpq 190000, TLS verificado; liveness
passou. Dois dos quatro cenários browser passaram (leitura autorizada,
isolamento e 404; origem não aprovada). No cenário token RSA assinado expirado,
status 401, corpo Problem exato e no-store passaram; a assertiva do header
exposto ao Fetch falhou: Expected "Bearer", Received null, linha 95. O cenário
de sessão expirada também falhou na assertiva de aviso de não autenticado,
linha 150. Nenhum endpoint ou configuração de produção foi alterado antes
de observar esse resultado. Os outros três workflows passaram nesse SHA.

Correção mínima: permitir que JavaScript leia somente o header de resposta
`WWW-Authenticate` pela configuração CORS existente. Origens permanecem
explicitamente permitidas, sem credenciais, GET e Authorization; nenhuma
permissão a outra origem, sem wildcard. Não é mudança de identidade, schema,
roles, domínio ou contrato. Header já constava no contrato e resposta HTTP;
o caso de header oculto continua como regressão adversarial no frontend.

## Cenários da suíte real

Fixture JWT RSA efêmera, Space A BRL150,00 e Space B USD275,50, sujeitos
distintos no mesmo issuer e binding inativo. Migração e seed por role admin;
aplicação leitor PostgreSQL com TLS verify-full e SCRAM, sem credencial real.
Uvicorn em socket loopback próprio, logs de acesso desativados. Browser
Chromium carrega ConnectedApp pelo harness test-only real (não route mock),
sem integrar SessionPort ao bundle. Sem token nenhum GET protegido; assinatura
expirada, ausência e binding inativo produzem 401 e challenge visível com
Problem/no-store; 401 purga rascunho e bloqueia a sessão em mudanças de
Space/token/remount, nova sessão recupera. Alice/Bob leem seus próprios Spaces,
Alice não distingue Space B de ID inexistente; 404 não bloqueia sessão válida;
Bob não lê A. CORS preflight permitido e negado e browser de outra origem
não lê resposta; não se afirma contagem de GET de origem não aprovada.
Perda do token com mesmas chaves purga rascunho sem novo GET.
Verificação de ausência de token em DOM, URL, storage e cookies, sem echo de
credenciais nos assertions; fixtures 0700/0600, ambiente mínimo e nenhum
segredo de DB para browser, trace/screenshot/video desligados; limpeza de
artefatos privados e processos próprios com timeouts.

O teste não autentica por provider externo, não comprova login/refresh,
revogação de sessão em produção nem deploy. Os limites do ADR-0004
continuam. CI real obrigatório (sem skip). Evidência GREEN e review
independente por SHA ficam no PR.
