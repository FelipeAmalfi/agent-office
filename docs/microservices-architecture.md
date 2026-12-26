# Agent Office — Arquitetura evolutiva de serviços e mensageria

**AO-025 · plano para revisão técnica, não arquitetura implantada.**
Decisão: [ADR-0025](adr/0025-microservices-and-messaging.md).
Base observada: `ddfe143bbbe32565d4250f867acbfca4669459c9`.
A meta é separar responsabilidades e escalar execução sem romper
autorização, recuperação durável e controle de custo. O MVP continua
local até aprovação de infraestrutura. Não começar novas features durante
a pausa acordada para alinhamento arquitetural e design system.

## 1. Ponto de partida comprovado

| Capacidade | Estado observado nesta base | O que NÃO está pronto |
|---|---|---|
| Frontend | SPA React/Vite, telas e demo sintético; backend separado por OpenAPI | Login real, execução ou feed de fontes reais; design system standalone integrado, migração das telas pendente |
| Identity | Contexto em `backend/app/contexts/identity`: validação JWT e binding ativo; domínio recebe somente Principal; [AO-022](../backend/docs/evidence/AO-022.md) | IdP real, serviço independente, credencial própria ou rede privada |
| Workspace | Space, membership, preferência de orçamento; leitura com escopo; autoridade por objeto | CRUD/exposição de escrita, medição de consumo, aprovação externa |
| Execution | Run agregado, escopo (principal, Space, Run), transação de autorização/estado/recibos, lease/fence/revisão, leitura HTTP escopada; [AO-109](../backend/docs/evidence/AO-109.md), [ADR-0019](adr/0019-scoped-run-read-snapshot.md) | API HTTP de comandos, scheduler, worker remoto, fila ou execução real de agentes |
| Runtime | `RunOnce` via portas, avanço sintético limitado, recuperação e concorrência PG descartável; [AO-115](../backend/docs/evidence/AO-115.md). Provas comparativas e checkpointer [ADR-0005](adr/0005-runtime-proof.md) | Adoção de LangGraph no produto, LLM real, distribuição ou efeito externo exactly-once |
| Infra | CI, testes reais PostgreSQL TLS descartáveis; frontend/backend separados | Supabase/Vercel contratados, rede, HA, provisionamento, monitoramento de produção |

O guardião de arquitetura valida contexto, aggregate, port, DTO e boundary.
Código do contexto Identity só expõe símbolos públicos definidos; a futura
fronteira de rede os substitui por contratos versionados e mapeamento
anti-corrupção, não por imports privados entre serviços.

## 2. Evolução topológica

### Hoje: monólito modular, um ciclo backend

```mermaid
flowchart LR
  UI["Frontend SPA"] -->|"HTTP/OpenAPI"| API["FastAPI"]
  subgraph Mono["Backend modular, mesmo processo"]
    API --> I["Identity"]
    API --> W["Space / membership / grants"]
    API --> R["Run / receipts"]
    X["RunOnce sintético"] --> R
  end
  I --> DB[("PostgreSQL TLS de teste")]
  W --> DB
  R --> DB
```

### Alvo incremental: serviços com autoridade explícita

```mermaid
flowchart LR
  H["Pessoa"] --> UI["Frontend SPA"]
  UI -->|"HTTPS + JWT de acesso"| G["Gateway/API lógica"]
  G -->|"Privado, mTLS ou credencial de serviço"| I["Identity privado"]
  I -->|"Prova de usuário assinada para Authority"| G
  I --> Idb[("Identity binding / role limitada")]
  G -->|"Identidade de workload + prova de usuário"| A["Workspace / Execution Authority"]
  A --> T[("Workspace, grants, Run, receipts, outbox")]
  D["Dispatcher privado"] -->|"Porta de outbox autorizada"| A
  D -->|"MessageBus publish"| Q[("PGMQ candidata")]
  B["Worker A / B / N"] -->|"MessageBus receive / ack"| Q
  B -->|"API privada de comando, escopo + lease/fence"| A
  A -->|"Leitura escopada"| G
```

Setas são tráfego durante execução, não dependências de código. Gateway é
porta pública lógica; pode inicialmente compartilhar o processo Authority
ou infraestrutura de roteamento gerenciada. Identity, dispatcher e workers
não recebem tráfego público. PostgreSQL físico pode inicialmente ser um
cluster compartilhado por schemas e roles distintos. Idb/T/Q no diagrama
significam ownership lógico, não três instâncias provisionadas.

### Inventário de serviços, autonomia e limites

| Serviço/função | Dono e contrato de saída | Persistência / privilégios | Escala |
|---|---|---|---|
| SPA | Apresentação e gateways tipados; API pública OpenAPI | Sem segredo, DB ou LLM direto | CDN/distribuição estática; independente backend |
| Edge Gateway / BFF | Roteamento HTTP v1, validação de ingresso, limite de requisição, correlação, tradução de erro; sem decidir grants | Sem writer/credencial ampla; serviço autenticado para rotas privadas | Réplicas stateless ou roteamento gerenciado |
| Identity privado | Verificação de access token e binding ativo, contrato fechado de Principal | Somente reader de bindings e config de verificação confiável; writer/admin separado se futuramente necessário | Réplicas sem cache decisório; indisponibilidade nega |
| Workspace/Execution Authority | Casos de uso membership/grant/Run/receipt; leitura e comando interno escopados; invariantes / transação | Roles separadas: leitores de Space/Run, writer de Run sem alteração de grants/receipts existentes, migrator próprio, autoridade de grants distinta | Réplicas de API, autoridade persiste no DB (locks/revisão/fence), não em memória |
| Outbox dispatcher | Entrega eventos duráveis confirmados, lease de lote; `MessageBus.publish` | Somente porta/role de outbox e fila publish daquele namespace; sem acesso geral a dados/authority tables | Réplicas limitadas por lease/lote |
| Runtime worker | Consume/resume job, WorkflowEngine adapter, comandos privados por escopo e operação | Sem writer geral ou chave admin; somente capacidade de receive/ack própria e comando interno autorizado; estado autoritativo fora do processo | Escala por backlog, orçamento e claims; zero/baixo idle onde compatível |
| Mensageria | Adapter PGMQ candidato atrás da porta; visibilidade e ACK | Schema/role própria, nomes de filas allowlist, durable/logged; sem exposição a browser ou SQL arbitrário | Backpressure/limite pelo DB; não cluster dedicado ainda |
| Observabilidade | Métricas de saúde, latência, fila, uso e eventos sanitizados | Telemetria mínima; nunca JWT, prompt/conteúdo privado, credencial, URL sensível ou raciocínio interno | Colheita limitada pelo custo |

Approvals, Knowledge/RAG, Integrations/MCP, Agents/Skills, Usage e
Projects/Specs: contextos candidatos, não serviços vazios. Uma nova
separação só se justifica por invariantes próprias, carga independente,
segurança/ownership ou ciclo de release, com prova de compatibilidade.
A autoridade de execução fica coesa até que qualquer eventual divisão
consiga preservar suas garantias com novo ADR e testes reais.

## 3. Autoridade, identidade e chamadas entre serviços

### Publicação e leitura

- API pública atual mantém `GET /api/v1/spaces/{spaceId}` e
  `GET /api/v1/spaces/{spaceId}/runs/{runId}` e contratos fechados
  ([ADR-0019](adr/0019-scoped-run-read-snapshot.md)). Não há nova operação
  aprovada por este documento. Mudanças em criação, cancelamento, SSE,
  endereços de serviços ou estados exigem contrato e ADR próprios.
- Gateway aceita apenas JWT de acesso no header autorizado. Validação
  conforme [ADR-0002](adr/0002-authentication-boundary.md): assinatura,
  issuer, audience, client, exp/nbf/iat e subject; binding ativo consulta
  autoridade. Não usar `actor_id`, Space/role de claims, token de ID,
  chave/URL fornecida pelo cliente, nem autoprovisionamento.
- Serviço Identity privado autentica a chamada de serviço *e* a identidade
  do usuário; comunicação TLS verificada, idealmente mTLS ou identidade
  de workload com credencial assinada curta, audience exata, rotação,
  replay controlado e allowlist de operação. São duas credenciais e
  decisões distintas: a identidade autenticada do workload identifica
  o emissor da chamada, não o ator final e não autoriza escolher um
  Principal arbitrário. Não aceitar header `X-Principal` ou ID declarado
  pelo navegador ou mesmo por gateway com credencial de serviço válida.
- Antes de separar Identity/Authority (R1), o contrato obrigatório de
  proveniência autenticada do usuário deve ser definido e provado.
  Proposta: Identity após verificar JWT e binding ativo emite asserção
  curta assinada por chave confiável distinta, que Authority verifica
  independentemente: tipo/issuer/algoritmo/chave allowlist, PrincipalId,
  destinatário/audience Authority exato, workload delegado vinculado ao
  canal autenticado, operação/ação, escopo canônico (Space/Run quando
  aplicável), intent/fingerprint, prazo/expiração e nonce/controle de
  replay. Reuso de nonce ou divergência de caller, intent, ação, escopo,
  audience ou validade nega antes de consultar dados/mutar; retry de
  comando exige nova autenticação e novo nonce ou protocolo de replay
  explicitamente provado, sem dispensar grant/receipt da Authority.
  Alternativa só com canal de confiança equivalente, documentando quem
  pode atestar o usuário e como Authority valida independentemente essa
  proveniência, incluindo spoof/replay/audience negativos. Não copiar JWT
  de usuário a toda a rede ou fila; a asserção não é grant. Sem contrato
  provado, manter Identity junto à Authority. Indisponibilidade do Identity
  é falha fechada, sem cache de grant ou fallback.
- Authority verifica membership ativa, grant específico e namespace
  exato em cada operação/receipt/lease; nenhum evento, credencial
  de serviço ou ID prova acesso a um Run. Leitura usa projeção escopada;
  snapshot READ ONLY mantém limite de concorrência documentado no ADR-0019
  (revogação comprometida antes do statement nega; posterior pode coexistir
  com snapshot autorizado). A binding é verificada em transação separada:
  não existe garantia de revogação atômica entre serviços/consultas.
  Se exigida revogação de binding linearizável com mutação, manter/verificar
  a autoridade necessária na mesma fronteira transacional até projeto
  formal dessa garantia; não prometer solução por evento, TTL ou cache.
- Writer retém locks membership/grant/receipt/run em ordem conhecida,
  usa clock de DB após lock, revision/CAS, lease/fence, limite/deadline,
  efeito persistido e receipt atomizados quando aplicável. Revogadores
  usam a mesma ordenação. Não fazer HTTP, LLM ou broker enquanto lock aberto.

### Execução privada

Worker autenticado recebe envelope sem JWT ou dado de domínio bruto.
Contexto de trabalho emitido/armazenado pela Authority após validar proveniência do usuário e autenticar o workload vincula job a
principal, Space, Run, version, operação, prazo e capacidade de worker;
IDs do envelope só são referências, nunca parâmetros que autorizem
impersonação arbitrária. Authority revalida ator/escopo e grants atuais
antes de claim, advance, cancel ou replay; owner/fence/revision/deadline
são validados por comando. Grant de READ não equivale a CLAIM/CREATE/CANCEL.
A API interna para esses comandos é futura, não o endpoint de leitura
público; contrato privado e mínimo, autenticação de serviço, limites e
negação/erros sanitizados devem ser provados antes de expor.

A perda de resposta após mutação não autoriza repetir cegamente a ação:
ler snapshot/receipt permitido, reconciliar intent, retomar só etapa
faltante com novo claim/fence após expiração quando aplicável. Recibos
existentes cobrem operações determinadas; não presumir recibo ou retry
seguro para todo advance/claim. O worker antigo não pode avançar após
perda de lease, revogação de acesso, cancelamento ou término.

### Banco, rede e credenciais

- TLS hostname/CA verificados, timeouts explícitos, credenciais por workload
  e ambiente, rotacionadas fora do repo. Proibir credencial compartilhada
  de administração, login de banco no browser, fallback inseguro,
  token em fila/env frontend/URL/log. Roles com privilégio mínimo,
  grants auditados, migrations por role própria não-superuser; reader
  não chama helper do writer, runtime writer não muda authority ou recibo.
- Primeiro cluster compartilhado reduz custo, mas não permite consultas
  cross-schema arbitrárias. Portas/contratos explicitam travessias;
  runtime worker chama Authority internamente, não lê/grava tabelas
  Run, membership ou receipt diretamente. Entry points do broker
  via role limitada ou RPC estrito, sem permissões públicas ou service
  role ampla. Avaliar pool de conexões e compatibilidade com locks,
  transações e TLS antes de produção.
- RLS e isolamento físico por tenant não são comprovados pelo uso de
  roles ou SQL com predicados; se exigidos, ADR + testes negativos
  dedicados. Logs, dumps, traces, backup/restauração e retenção precisam
  de autorização/escopo próprios. Não copiar dados reais para Compose ou CI.

## 4. Mensageria: porta, envelope e recuperação

### Porta substituível

Contrato conceitual de aplicação, ainda não implementado: `MessageBus`
com operações publish(evento), receive(limite, visibilidade), ack(handle),
retry/release(handle, atraso) e quarantine(handle, motivo tipado).
Sem tipos PGMQ/Supabase/Vercel no domínio; adaptação de receipt/visibility
e validação de envelope na infraestrutura. Configuração confiável define
namespace e operação; nenhuma fila escolhida por string de payload não
confiável. Preferir fila durable/logged. Não usar pop destrutivo para trabalho
que exige confirmação. Primeira prova utiliza PGMQ em PostgreSQL local
descartável antes de aprovar dependência/extension no produto.

**Envelope proposto**, JSON fechado e versionado, não schema/API implementado:

| Campo | Regra |
|---|---|
| eventId | Identificador canônico único e estável na publicação/retry (não msg_id do broker) |
| eventType / schemaVersion | Allowlist finita de tipos e versões; compatibilidade para rolling deploy, versão desconhecida em quarentena |
| correlationId / causationId | Vínculo opaco para tracing e evento pai; não identidade autenticada |
| occurredAt / expiresAt | Tempos autoritativos validados; expirado não executa |
| scopeRef / runId / workflowVersion | Referências mínimas e escopadas, checadas na Authority; sem credenciais ou autoridade |
| intentKey / expectedRevision | Intent lógico estável quando operação é idempotente; invariante validada pela Authority |
| payload | DTO fechado por tipo, limitado em tamanho/profundidade/contagem; sem JWT, prompt, credencial, PII, cadeia de raciocínio, SQL, URL arbitrária ou objeto de domínio bruto |

Eventos candidatos: `run.requested.v1`, `run.resume.requested.v1` e
`run.completed.v1` (notificação, não mudança de autorização). Nome,
campos obrigatórios, enum, formato de IDs/versões e limites finais ficam
em futuro contrato/schema; nenhum evento publicado hoje. Mensagens
forjadas/desconhecidas/fora de escopo são rejeitadas e não lidas em
logs. Mensagens de revogação poderiam invalidar projeções, nunca
substituir leitura transacional de autoridade.

### Fluxo confiável

```mermaid
sequenceDiagram
  participant G as Gateway
  participant A as Authority
  participant DB as DB transacional
  participant D as Dispatcher
  participant Q as MessageBus
  participant W as Worker
  G->>A: Comando escopado autorizado (futuro)
  A->>DB: Lock/grant + estado/receipt + outbox
  DB-->>A: Commit
  A-->>G: Resultado durável
  D->>A: Claim de lote outbox
  D->>Q: Publish eventId estável
  Q-->>D: Confirmação de enqueue
  D->>A: Marcar envio do outbox (pode repetir)
  W->>Q: Receive e handle de entrega com fence próprio
  W->>A: Validar job e claim esperado
  A-->>W: Fence/revision/deadline ou negação
  W->>W: Etapa limitada / resultado mínimo
  W->>A: Advance com escopo e fence
  A->>DB: Reautorizar e persistir resultado
  DB-->>A: Commit
  A-->>W: Resultado confirmado / reconciliação
  W->>Q: ACK protegido após disposição durável exata e fence/owner atual
```

- **Outbox:** inserir intent de publicação na mesma transação da mutação
  autoritativa (quando a operação futura exigir), não publicar antes do
  commit. Dispatcher separado recebe lease/lote de registros confirmados;
  publicação e marcação são operações recuperáveis. Se cair entre
  publish e mark, repetir o mesmo eventId (duplicata permitida), não
  perder trabalho. Com PGMQ no mesmo cluster poderia haver transação
  conjunta sob adapter; manter responsabilidade explícita e prova
  antes de quaisquer otimizações, sem acoplar domínio à extensão.
- **Inbox/receipts:** chave de deduplicação por consumidor/eventId e
  namespace autorizado, fingerprint do intent, retenção suficiente
  para replay. Estado próprio + inbox na mesma transação quando
  possível. Comando remoto à Authority não pode ser atômico com
  inbox local: utilizar operação idempotente/receipt comprovada,
  reconciliar resposta perdida em leitura permitida e só então marcar
  consumo. Se não houver operação repetível, parar/reconciliar, não
  inventar exactly-once. Um ACK nunca significa que o efeito externo
  foi autorizado ou concluído sem prova.
- **Disposição da entrega e proteção contra ACK/release tardio:**
  [PGMQ](https://supabase.com/docs/guides/queues/pgmq) oferece delete/archive
  por queue_name e msg_id; a mudança do visibility timeout com set_vt
  também usa esses IDs, não uma geração de entrega independente.
  Portanto, receber msg_id/read_ct não confere direito para ACK após
  perder visibilidade. Adapter/broker facade precisa de ticket/fence
  durável próprio por entrega, ligado a consumer/owner, evento, job,
  namespace, intent, lease e estado da entrega. ACK só após disposição
  durável confirmada desse exato evento/job (não apenas Run terminal),
  com lease/owner/fence atuais validados, ou reconciliação idempotente
  de prova terminal durável do mesmo evento/intent, sem trabalho
  pendente mais novo. Retry, release, renew/alterar visibilidade e
  archive/quarantine também exigem geração atual; nunca permitir
  set_vt/delete/archive tardio de entrega já substituída. A proteção
  deve ser atômica com a mutação da fila ou por mecanismo equivalente
  demonstrado contra corrida; não basta checar fence e depois chamar
  PGMQ sem proteção. Provar no mesmo PostgreSQL/facade com transação/
  lock condicional onde possível, worker sem funções PGMQ de mutação
  diretas. Caso não seja possível garantir a condição, não remover
  nem liberar mensagem não terminal: deixar expirar e reconciliar,
  ou rejeitar o adapter. Teste R3/M4: A recebe, expira, B recebe a
  mesma mensagem enquanto trabalho pendente; ACK/release de A não
  apaga, arquiva ou altera a visibilidade do trabalho de B. Só B
  com fence atual e disposição exata ou prova terminal idempotente
  pode finalizar; repetir também crash depois do commit antes do ACK.
- **Erro/redo:** erro operacional transitório -> retry limitado com
  backoff/jitter e deadline global, sem chamada paga repetida
  automaticamente; lock/lease perdido, grant revogado, cancelamento,
  conflito ou estado terminal -> parar/reconciliar, não insistir.
  Malformado, versão não suportada ou esgotado -> quarentena/DLQ
  com motivo tipado, mínimos metadados e retenção definida. Replay
  é ação explícita auditada, com nova verificação de autoridade/
  orçamento, não repostagem indiscriminada. Não armazenar conteúdo
  sensível em logs/DLQ.
- **Concorrência:** visibility timeout controla entrega, não autoridade.
  Lease durável do Run e fence da entrega da fila têm responsabilidades distintas.
  O fence do Run impede worker antigo de gravar após
  novo claim. Dois workers podem ver a mesma mensagem; estado final,
  revisão e receipts impedem replay lógico quando suportado. Não
  depender de ordem global/FIFO; versões/revisões e leitura de autoridade.
- **Efeitos externos/LLMs:** uma etapa sintética não comprova exatamente
  uma chamada remota. Futuro efeito exige autorização explícita de
  payload/destino, orçamento reservado, política e dedup do provedor
  quando real. Resposta ambígua -> estado de reconciliação, observação
  segura ou decisão humana; sem retry cego, sem garantia exactly-once
  fora da transação local. Checkpoint não é fonte de autorização.

## 5. Gateway, balanceamento e workers

### HTTP

- Gateway único ingresso público lógico; balanceamento horizontal de réplicas
  stateless por serviço (local proxy Compose explicitamente configurado;
  Vercel roteamento gerenciado avaliado, não LB dedicado provisionado).
  Rotas internas não públicas. TLS, limites de body/header/método, CORS
  específico, origem/redirect restritos, timeouts de conexão/statement/serviço.
- `/health` atual é **liveness**, não readiness. Em futura implantação,
  endpoint readiness separado só considera tráfego elegível quando
  configuração segura e dependências necessárias ao contrato verificadas.
  Não expor causa sensível/credential. Proxy remove réplica indisponível,
  timeout bounded, circuit breaker sem bypass de autenticação.
- Budget de timeout coordenado: ingress request deadline maior que
  chamada downstream e DB limitada, propagação de deadline/cancel;
  no cache decisório, sem retry de POST/comando ambíguo. Retry de GET
  somente com política limitada, escopo/autenticação de novo, sem
  reusar estado anterior. SSE permanece proposta; avaliar duração,
  reconexão, cursor/escopo e autorização a cada consulta.
- Duas réplicas são teste de failover, não promessa de HA ou SLO de
  produção. DB/fila continuam possível ponto único de falha; backup,
  restauração, região e RTO/RPO exigem avaliação e autorização.

### Workers

- Worker A/B/N escala pelo backlog, fila visível/mais antiga e leases
  ativos, limites de concorrência por Space e orçamento. Não distribuir
  via balanceador HTTP como se job fosse requisição. Cada worker recebe
  envelope/batch limitado, claim durável pelo serviço Authority e
  mantém apenas contexto temporário local. Estado autoritativo no
  DB/receipts; checkpoints versionados por escopo e adapter quando
  aprovados. Sem job permanente dentro de request.
- Poll com backoff quando ocioso, lease/visibility compatíveis com
  limite de etapa, heartbeat/renew somente via operação autorizada;
  parada graceful deixa job recuperável, não apaga mensagem sem prova.
  Circuit breaker por provedor, quota e cancelamento; não escalar além
  do teto de custo. Reconciliar efeitos antes de novo claim/execução.
- `WorkflowEngine` atual candidato LangGraph após prova comparativa
  sintética, não dependência adotada. Preferir Python simples e
  portas atuais no primeiro cenário distribuído sintético; depois
  avaliar checkpoints LangGraph, custo, isolamento, versionamento
  e compatibilidade com agendamento. CrewAI não vira segundo runtime
  por padrão.

## 6. Hospedagem inicial e custo

| Componente | Preferência em avaliação | Limite / alternativa |
|---|---|---|
| Frontend | Vercel estático | Separar build da Authority; sem chaves ou tokens em env pública |
| Gateway/API | Vercel Functions Python se compatível | HTTP bounded, timeouts/streaming, tamanho, conexões/TLS, cold start e plano; avaliar container/serviço privado se requisitos não couberem |
| DB | Supabase PostgreSQL | Verificar roles, TLS, pool, extensões, backups, região, capacidade e privacidade; não assumir RLS/alta disponibilidade por padrão |
| Fila | Supabase Queues/PGMQ | Postgres durable, janela de visibilidade, explicit ack/archive; aplicativo trata entrega pelo menos uma vez e duplicatas |
| Workers | Local Compose primeiro; Vercel em avaliação | Functions bounded, não loop infinito. Daemons descritos como beta/always-on, sem ingresso, limites/custo reais a verificar; alternativa servidor/container/workload dedicado sujeito à aprovação |
| Alternativa fila | Vercel Queues | Beta conforme documentação consultada, at-least-once e retries; comparar retenção, visibilidade, isolamento, custo, entrega e recuperação; não contratar nem usar duas filas no piloto |

Documentação oficial consultada em 26/12/2026:

- [Supabase Queues](https://supabase.com/docs/guides/queues) e
  [PGMQ extension](https://supabase.com/docs/guides/queues/pgmq): a fila
  persiste em PostgreSQL e usa exclusividade dentro da janela de
  visibilidade. Isso não garante uma única execução de efeitos. Mensagem
  não confirmada pode ser entregue novamente.
- [Vercel Functions limits](https://vercel.com/docs/functions/limitations):
  naquele momento Node/Bun/Python com Fluid Compute indicava 300 s
  máximo Hobby, 800 s máximo Pro/Enterprise e extensão em beta sujeita
  a requisitos. O limite inclui streaming de resposta. Não basear
  worker indefinido em Function; conferir plano/runtime/limites atuais
  antes de qualquer implantação.
- [Running background workers on Vercel](https://vercel.com/kb/guide/background-workers-on-vercel):
  opções de jobs curtos, filas, workflows e Daemons. Daemons são
  apresentados como opção contínua beta, com limites/configuração
  próprios e sem tráfego de ingresso. Avaliar custo, restrições,
  disponibilidade e suporte ao worker escolhido, não prometer gratuidade.
- [Vercel Queues](https://vercel.com/docs/queues): alternativa com entrega
  pelo menos uma vez e reprocessamento, beta na consulta.

**Custo aprovado neste plano: nenhuma contratação ou execução em nuvem.**
Prova local com dados sintéticos, sem LLM, sem serviços pagos. Antes de
pedir autorização: calcular requests/CPU/memória, duração de worker,
polls, mensagens/ACK/retry, tráfego, armazenamento DB/outbox/DLQ,
retenção/backup, telemetria e custo de chamadas de modelo (zero no
piloto sintético). Simular carga em local, medir unidades e comparar
com cotas oficiais atuais. Definir teto monetário/Space e concorrência,
limite por execução, rate limit, interrupção por teto, alertas e
aprovação humana de mudança de plano/provedor. Não assumir plano
gratuito suficiente, plano pessoal permitido para todo uso ou
custos publicados imutáveis. Nenhuma credencial ou billing criado.

## 7. Plano de entrega: pequenas fatias com gates

| Ordem | Fatia proposta | Gate antes de seguir |
|---|---|---|
| R0 | Concluir refactors dos contextos e design system/migração | Auditoria real, PRs humanos, paridade comportamental frontend/backend; retomada de features explícita |
| R1 | ADR/contrato interno de Identity + Authority, sem distribuição ainda | Tipos/DTO fechados, workload auth separado de proveniência autenticada do usuário verificada na Authority (audience/action/scope/expiry/nonce), revogação e fixtures negativas; não separar grants/Run |
| R2 | Compose local, gateway + Identity privado candidato, Authority um processo/DB | Rede privada, TLS/service identity, DB roles correspondentes, health/readiness, falha do Identity/replica, nenhuma autorização enfraquecida |
| R3 | Outbox + porta MessageBus e adapter PGMQ sintético | Prova PostgreSQL TLS/logged queue local, publicação após commit, crash publish/mark, duplicatas/visibilidade, ACK/release tardio após nova entrega não remove trabalho pendente, quarentena, autorização fora da fila |
| R4 | Worker sintético privado e API interna de comandos | Dois processos/contendores, claim/fence Run e entrega, stale ACK/release, prazo, grant/revoke, cancelamento, replay/receipt e efeito ambíguo tratado; sem credencial writer e sem LLM |
| R5 | Replicação/resiliência e observabilidade local | Gateway failover, perda de worker, atraso/quarentena/backpressure, métricas P95/P99 e custo simulado; sem promessa de SLO anterior à medição |
| R6 | Avaliação de runtime/hosting e orçamento | Medir Python/adapter, limites Vercel/Supabase e alternativa; aprovação explícita de custo/provedor/infra, ADR e checklist segurança/rollback antes de qualquer deploy |
| R7 | Nova separação só quando houver evidência | Boundary/ownership, contrato versionado, compatibilidade, transação/isolamento preservados, CI/deploy independente; rollback demonstrado |

R2 Compose será PR independente, imagens/revisões/digests e dependências
auditadas, redes privadas sem portas públicas além do gateway loopback,
fixtures efêmeras, segredos gerados em execução e volumes descartáveis
com limpeza dos próprios recursos. Não criar Compose/Dockerfiles neste
documento. Migrations controladas, versionadas, reversão ou plano forward
fix explícito; nunca executar automaticamente no deploy sem revisão.
Gateway, Authority, Identity, worker e frontend têm pipelines próprios
por módulo, testes de contrato entre eles e segurança/integração comuns;
versões compatíveis podem implantar independentemente. Monorepo/Git Flow:
branches por ticket, CI real, Guardian/AppSec/QA/Judge por SHA, aprovação
humana de PR/release e deploy separado. Nenhuma política de merge muda.

### BDD planejado (não testes executados)

| ID | Given / When / Then | Evidência exigida |
|---|---|---|
| M1 | JWT inválido, claims/Principal forjados com workload válido, asserção ausente, spoof de caller/recipient/audience/action/scope, nonce reutilizado ou vencido/Identity indisponível; gateway chama privado; negação/503 sanitizada antes de qualquer row/mutação | Contrato HTTP, TLS real local, serviço identity fixture, delegação validada e falha injetada |
| M2 | Token válido mas grant revogado antes da transação / concorrendo; worker tenta claim/advance/replay; nega/conflict conforme snapshot/lock e nenhuma mutação indevida | PG TLS real, duas transações, revogação ordenada, receipt e revisão |
| M3 | Outbox criada junto de comando; rollback/commit e crash após publish antes de mark; sem evento de rollback, retry eventId estável, duplicata tolerada | PG/PGMQ real, processos independentes, verificação banco/fila/inbox |
| M4 | A recebe, perde lease/visibility, B recebe a mesma mensagem com trabalho pendente; A tenta ACK, release e archive tardios; nega sem remover/alterar entrega de B; só disposição durável exata com fence atual ou prova terminal idempotente permite ACK | Duas redeliveries concorrentes em PG/PGMQ real, clock DB, stale fence de Run e fila; B conclui, ACK/reconciliação, crash pós-commit |
| M5 | Resposta perdida após commit ou efeito externo ambíguo; retry; leitura/reconciliação, recibo quando aplicável, sem retry cego | Crash injection antes/depois commit, prova de não duplicação interna e caso externo sintético que para |
| M6 | Envelope desconhecido, malformado, enorme, vencido, escopo errado; consume; nenhuma ação, motivo sanitizado e DLQ limitada | Parser/contrato, fila real, logs/retention e no PII/secret |
| M7 | Duas réplicas API e worker A/B; parada de uma e backlog; rota saudável, timeout bounded, autoridade persistente, parada graceful e retomada | Compose, process/health/readiness, duas conexões e métricas reais |
| M8 | Quota e deadline alcançados, retry repetido; execução; backpressure/interrupção, sem cobrança/efeito não aprovado | Contadores de custo sintético, limite concurrency/attempts, cancel |
| M9 | Dep versão N e N+1, evento desconhecido ou serviço desatualizado; rollout/rollback; compatibilidade conhecida preservada e desconhecido falha fechado | Contratos versionados, replay controlado, CI por serviço e integração |
| M10 | Worker/gateway com identidade de workload válida tenta apresentar outro Principal por header, asserção audience/action/scope divergente, nonce replay, tabela/role alheia ou cross-Space; falha antes de leitura/mutação | PG grants reais, rede privada, service auth separada da prova de ator e testes negativos por função |

Definir baseline e P95/P99 (latência gateway/identity/authority, tempo
de claim/step, fila/age, taxa de retry/lease expiry/DLQ, número de
conexões, saturação, custo por Run) a partir do Compose, comparar antes/
depois e decidir SLO/RTO/RPO só com medidas e orçamento aprovados.
Trace/correlationId opaco, contadores agregados, redigir PII/segredos,
nenhum chain-of-thought/prompt bruto. Falhas operacionais observáveis,
não classificadas como negação permanente.

## 8. Fora do escopo / decisões pendentes

- Nenhum runtime, contrato, dependência, migration, Docker/infra ou
  integração alterados neste AO-025. Não criar contas, modelos,
  pagamento, filas reais, roles ou serviços. Sem K8s/Kafka e sem
  dupla mensageria do piloto.
- Escolha final de hosting para Authority/worker, formato de credencial
  service-to-service, API interna de comandos, schema do envelope,
  mecanismo outbox/inbox e limites numéricos do piloto requerem ADR
  por fatia e prova local. Não afirmar exatamente uma execução de
  efeito externo, HA, isolamento RLS/físico, disponibilidade ou SLO
  antes de verificar.
- A autorização atual por objeto e locks não é negociável para obter
  mais microsserviços. Se uma divisão exigir eventual revogação ou
  transação distribuída que não preserve invariantes, manter a
  fronteira unida até alternativa comprovada.
