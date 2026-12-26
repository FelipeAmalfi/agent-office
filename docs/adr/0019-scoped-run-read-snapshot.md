# ADR 0019 · Leitura HTTP de Run com escopo explícito

**Decisão proposta em AO-114; não autoriza deploy, provisionamento ou credenciais reais.**

## Contexto e decisão

O Run durável tem chave `(principal_id, space_id, run_id)`. A operação GET
global anteriormente planejada não identificava o Space e nunca foi publicada.
O contrato 0.3.0 substitui somente esse GET por
`GET /api/v1/spaces/{spaceId}/runs/{runId}`; o prefixo v1 e a operação Space
permanecem. As operações de criação, cancelamento e SSE continuam propostas,
não implementadas; seus escopos precisam ser decididos antes da execução.

A aplicação recebe Principal da autenticação JWT + binding ativo já existente.
Um port de projeção (`RunSnapshotReader`) verifica acesso por uma consulta
atômica e retorna o testemunho de escopo/estado. O caso de uso reconstrói os
IDs e a projeção fechada; valores inválidos falham sem detalhes. A resposta
contém apenas id, spaceId, status, workflowVersion e revision. Não há
`updatedAt` autoritativo no agregado atual. Não publicar lease, fence, deadline,
worker, receipts, evidência, prompt ou principal. A projeção verifica os mínimos
de revisão por estado, não as invariantes completas dos campos ocultos.

    HTTP → Authenticate → GetRunSnapshot → port RunSnapshotReader
            │                                │
            └→ binding reader                └→ dedicated Run SELECT adapter
                                                   [membership + grant + run]

## Autoridade e isolamento

- O adaptador consulta uma única vez, parametrizando os três IDs e juntando
  membership ativo, grant `allow_read IS TRUE` e Run pela tupla exata. O acesso
  não depende de escrita/admin; não usa `SELECT FOR UPDATE` nem a função de lock
  do writer. A transação é READ COMMITTED, READ ONLY, com os mesmos limites TLS,
  conexão, statement, lock e search_path do leitor existente.
- A linearização da leitura é o snapshot do statement. Revogação já comprometida
  antes dele nega; uma revogação concorrente depois do snapshot pode coexistir com
  retorno do estado anteriormente autorizado. Cada nova requisição lê de novo.
  O binding JWT é verificado em transação separada; não há garantia de revogação
  atômica entre binding e consulta de Run, nem a ordenação por lock do writer.
- Configuração opcional `AGENT_OFFICE_RUN_DB_READER` e
  `AGENT_OFFICE_RUN_DB_PASSWORD`, em conjunto, exige perfil Space válido e
  reaproveita somente parâmetros validados de host/porta/database/CA/TLS. Não
  há fallback de login Space nem writer. O login não pode coincidir com o
  configurado para Space ou com o nome de writer explicitamente conhecido
  (`AGENT_OFFICE_RUN_DB_WRITER`, se presente; não lê senha desse writer).
  Nome distinto não comprova privilégios efetivos. O operador precisará auditar
  um login SELECT-only separado antes de exposição real.
- Somente a fixture descartável cria o papel de leitura, NOINHERIT, sem superuser,
  criação/admin ou membership do writer, USAGE no schema e SELECT nas colunas:
  membership(principal_id,space_id,status), grant(principal_id,space_id,allow_read),
  Run(principal_id,space_id,run_id,workflow,status,revision). Nenhuma migration,
  concessão a leitor Space, provisionamento ou segredo real foi produzido.
  A autorização por linha está na consulta do adaptador, não é RLS nem
  isolamento físico de tenant para um cliente SQL com o login.
- 401 Bearer para credencial inválida, 503 para autenticação/config/operacional
  indisponível; após autenticação, 404 genérico para ID malformado, ausência,
  acesso negado ou tupla estrangeira válida; 400 para query/body inesperado;
  503 genérico para projeção/linha estruturalmente corrupta. Todas as respostas
  da família protegida têm no-store inclusive preflight/método não exposto.
  Não há log de dados privados, JWT, conexão ou causa do driver pelo adaptador.
  Logs de acesso do servidor/proxy em futuro deploy exigem política própria.

## Alternativas descartadas e futuros limites

Reutilizar o UoW transacional de escrita requer privilégios de mutation/lock;
isso não atende menor privilégio da API. Leitura em duas consultas para
autorização + projeção acrescentaria TOCTOU. Este endpoint não é executor,
scheduler, integração de frontend, IdP, SSE, controle de custos ou fluxo de
aprovação. Aplique os padrões existentes, sem ampliar credenciais ou alegar
uma garantia de segurança além dessas fronteiras.
