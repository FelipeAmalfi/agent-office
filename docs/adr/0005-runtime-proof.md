# ADR-0005 — Escolha incremental do runtime de workflows (AO-106)

**Status:** proposta após prova comparativa local (EO-02 / Sprint 2), para
revisão do Guardian, QA, AppSec e Judge. Não altera app, contrato, frontend,
lock de produto, deploy, modelo/provedor, orçamento ou permissões. Não
autoriza implementação completa do runtime nem contratação. Complementa
ADR-0001 e ADR-0015 (conhecimento/memória não concedem autoridade).

## Decisão proposta

Manter **LangGraph como candidato preferencial para o adapter WorkflowEngine**,
com Graph API de baixo nível, estado explícito e checkpoints duráveis. A prova
mostrou recuperação de uma interrupção real entre efeito sintético e
checkpoint seguinte, sem repetir a pesquisa. CrewAI Flow também pausou e
retomou aprovação entre processos, mas, após o crash, o contexto pending já
estava consumido; a recuperação precisou de replay governado pela aplicação,
reexecutando a pesquisa. Python puro foi muito mais leve nesta pequena
máquina de estados, mas a responsabilidade por grafo/checkpoint/HITL torna-se
da equipe conforme a complexidade cresce.

**Ainda não adicionar LangGraph ao backend.** Próxima fatia candidata: prova
do checkpointer PostgreSQL real com segredo/TLS/role, serialização restrita,
versão de workflow e isolamento, mais worker persistente mínimo com
port substituível. Se a medição warm e a prova distribuída não justificarem
dependências/custo ou falharem no isolamento, usar máquina de estados
explícita Python/PostgreSQL para o primeiro EO-02. CrewAI fica candidato
secundário para experiências de alto nível de equipes/roles, não runtime
decidido ou novo serviço. Não juntar dois frameworks no piloto.

## Prova executada: mesmo cenário, três amostras por opção

[Laboratório reproduzível](../../tools/evals/runtime/README.md),
[medidas brutas numéricas](../../tools/evals/runtime/results.json).
25/12/2026, CPython 3.12.16 Linux x86_64 no cloud executor, execução
sequencial, cada amostra banco SQLite temporário e três processos novos
(start, crash depois do commit, recuperação). O namespace de rede
`unshare -Urn` foi usado e o harness verificou somente interface loopback;
env limpo e HOME temporário, sem credenciais e telemetria desabilitada.
O rework acrescentou validação de HOME canônico real, vazio no início,
uid atual e modo 0700, flags ambientais exatas e metadata HTTPS allowlist
sem redirecionamentos. Cinco regressões sintéticas de uso indevido passaram.
Nova prova n=1 por runtime com os guards endurecidos reproduziu resultados
funcionais: baseline 165,10 ms, LangGraph 6.140,31 ms, CrewAI 11.035,75 ms,
registrada separadamente em results.json. As medianas seguintes permanecem
da rodada original n=3, sem combinar amostras.
Nenhuma invocação de provedor/modelo configurada, download de modelo,
tool real ou pagamento. Duas funções determinísticas simulam especialistas
(pesquisa e síntese); não é comparação de qualidade de LLM ou Crew real.

| Medida observada (mediana, n=3) | Python puro | LangGraph 1.3.6 + SQLite 3.2.0 | CrewAI 1.15.54 Flow |
|---|---:|---:|---:|
| Tempo total cold três subprocessos (ms) | 125,74 | 6.552,43 | 10.764,92 |
| Pico RSS dos processos que reportaram (KiB) | 17.024 | 79.556 | 239.220 |
| Checkpoint ao final (bytes; sem ledger comum) | 12.288 | 28.672 | 28.672 |
| Pacotes do lock opcional | 0 | 41 | 89 |
| Wheels compactados selecionados (bytes) | 0 | 14.830.216 | 217.020.824 |
| Pesquisa executada por amostra | 1 | 1 | 2 |
| Tentativas físicas da função de efeito | 2 | 2 | 2 |
| Efeitos **lógicos** no ledger | 1 | 1 | 1 |
| Retomada após crash | checkpoint próprio | checkpoint nativo | replay próprio após pending consumido |

Tempos incluem inicialização/import de cada processo frio, I/O SQLite e
replay; excluem instalação e testes comuns de policy. RSS é pico de
processos não-crash que conseguiram reportar, não pico agregado nem
consumo de container; volumes compactados não são footprint de produção.
Não extrapolar custo, SLO, throughput ou estatística de pequeno n para
produção. Não se mediu worker warm, PostgreSQL, distribuição, LLM, GPU,
latência de rede ou custo de hospedagem. Nesta fixture não houve chamadas
de modelo pagas, o processamento local consome recursos.

### Evidências funcionais e limites

- LangGraph: `StateGraph` com pesquisa, `interrupt` de aprovação e síntese;
  SQLite saver e `durability="sync"`; `Command(resume=...)` em novo
  processo; saída intencional exit 79 após efeito commitado; terceiro
  processo `invoke(None,...)` recupera o checkpoint. Pesquisa uma vez,
  síntese tenta novamente.
- CrewAI: Flow `@persist`, local HumanFeedbackProvider sem comunicação,
  `learn=False`, memória automática desabilitada no experimento. Pausa
  `HumanFeedbackPending` salva, `from_pending(...).resume(...)` em novo
  processo. Depois do crash no efeito, `from_pending` retornou erro
  **No pending feedback found** em todas as amostras. A prova usa
  `kickoff(inputs={"id":...})` para replay explícito fornecendo novamente
  a mesma aprovação sintética persistida, recupera o novo pending e resume;
  pesquisa é reexecutada. Isso **não** é recuperação nativa do checkpoint
  após crash, nem nova autorização humana implícita. Em exploração inicial,
  tentar resume diretamente na instância pós-kickoff falhou com
  **No pending feedback context**, antes de ajustar a reconstrução do pending.
- Python puro: checkpoint de estado explícito commitado no SQLite,
  restaura fase paused e reexecuta síntese após crash. Não implementa
  orquestrador de grafos dinâmicos, branching, SSE ou agendamento.
- Os três casos geraram **duas tentativas** e **um registro lógico**
  com unicidade de scope/run/versão no ledger do experimento. É efeito
  dentro de uma única transação SQLite, não exatamente-once de uma
  integração. Um serviço externo pode ter realizado ação antes da queda;
  se não suportar chave idempotente, bloquear/registrar resultado incerto
  e reconciliar, nunca retry cego.
- Ledger comum testado: duas threads/conexões SQLite tentam lease
  concorrente, somente uma ganha; lease lógico vencido permite novo
  fence; geração velha não emite efeito; scope incorreto não consulta nem
  adquire; aprovação diferente/ausente e cancelamento antes do efeito
  negam. Timeout genérico de subprocesso próprio é verificado. Isso é
  **garantia do código da aplicação de prova**, não do framework. Sem
  teste de cancelamento intranode/LLM, corrida distribuída, lease real
  PostgreSQL, RLS, entrega de ações externas ou recuperação de todos os
  pontos de falha. Framework thread_id, Flow id ou score de modelo não são
  ACL e jamais devem vir de um input não autorizado.

## Alternativas e documentação de origem

- [LangGraph overview](https://docs.langchain.com/oss/python/langgraph/overview),
  [persistence](https://docs.langchain.com/oss/python/langgraph/persistence),
  [interrupts](https://docs.langchain.com/oss/python/langgraph/interrupts),
  [durable execution](https://docs.langchain.com/oss/python/langgraph/durable-execution):
  grafo explícito, checkpoints, eventos e interrupções. Replay pode refazer
  trabalho; separar efeitos, usar tarefas idempotentes. Checkpointer
  PostgreSQL é candidato futuro, não testado aqui. Retry/timeout e
  paralelismo declarados no [Graph API](https://docs.langchain.com/oss/python/langgraph/use-graph-api)
  são recursos a testar posteriormente; não assumimos garantia operacional.
- [CrewAI Flows, v1.15.54](https://docs.crewai.com/v1.15.54/en/concepts/flows)
  documenta persistência por métodos e hidratação de state; ausência do
  estado indicado pode cair no comportamento default. [Human feedback,
  v1.15.53](https://docs.crewai.com/v1.15.53/en/learn/human-feedback-in-flows)
  descreve pending e idempotência da retomada; nossa versão instalada foi
  1.15.54. A abstração Crews/roles não foi usada nesta prova.
- Baseline stdlib tem dependências mínimas e é referência para custo e
  semantics verificável. Uma implementação de produção teria de reproduzir
  transações/leases, transições, programação durável, observabilidade,
  autorização e recuperação completa; não confundir o protótipo com isso.

## Dependências, licença e segurança

Dois conjuntos opcionais separados, wheel-only, PyPI e SHA256 cada artefato.
A auditoria de versões exatas, licença (MIT framework principal de ambas,
transitivas registradas) e consulta OSV retornou zero IDs em 25/12/2026;
`uv pip check` confirmou consistência dos ambientes instalados. Os
locks de produto permanecem intactos. Ver arquivos .audit.json e limitação
de provenance/licenças em [README do laboratório](../../tools/evals/runtime/README.md).
As releases dos frameworks não apresentavam provenance no PyPI;
não interpretar hash/OSV como certificação de fornecedor. Wheel possui
código nativo em dependências: revisão de distribuição e de imagem/base
continua necessária. O gate de dependências regular cobre apps, não
esses locks opcionais; execução e auditoria do laboratório são evidência
local, não gate CI adicional.

Revisaram-se [advisories LangGraph](https://github.com/langchain-ai/langgraph/security/advisories)
incluindo deserialize checkpoint [msgpack](https://github.com/langchain-ai/langgraph/security/advisories/GHSA-g48c-2wqr-h844),
[cache](https://github.com/langchain-ai/langgraph/security/advisories/GHSA-mhr3-j7m5-c7c9),
[JSON](https://github.com/advisories/GHSA-fjqc-hq36-qh5p) e
[namespace](https://github.com/langchain-ai/langgraph/security/advisories/GHSA-47pj-3jcm-6whg).
A prova usa checkpoint 4.4.2, SQLite 3.2.0, strict msgpack e não cache/Store
remoto; pins posteriores às correções reportadas, sem teste de exploit.
[Advisories CrewAI](https://github.com/crewAIInc/crewAI/security/advisories)
e [SSRF tooling](https://github.com/advisories/GHSA-mr4r-hcgx-8p4h) motivam
não liberar tool de URL, fetch, execução ou credenciais automaticamente.
Nenhuma alteração de política nem integração externa permitida.

## Consequências e próximo aceite proposto

- WorkflowEngine port recebe contexto autorizado e versão imutável do
  workflow; workers não dão autoridade à decisão do LLM. Run, task e
  eventos são estado canônico do app; checkpoint é mecanismo de recuperação,
  não memória de experiências, policy ou integração RAG (ADR-0015).
- PostgreSQL com chave server-derived e scope validado antes de procurar
  checkpoint; armazenamento restrito e segregado, serialização explicitamente
  allowlisted sem pickle/JSON arbitrário; migração e versionamento testados,
  sem dependência externa até revisão de pin/licença/OSV.
- Lease/fencing lógico no protótipo vira CAS transacional/clock do DB,
  revalidação de membership/policy/approval/version antes de executar,
  cancelamento cooperativo e timeout com isolamento de worker. Estado de efeito
  idempotente, outbox/reconciliação para resultados incertos. Não pressupor
  exatamente uma execução física, inclusive após retorno de efeitos.
- Checkpoint após cada fronteira, decisão versionada/human-in-loop,
  recovery após kill/timeout, negação de stale lease/approval e cross-space,
  dois workers concorrentes reais, teste PG e logs mínimos. Medir latência
  warm, RSS/disk e estimativa de custo/lote antes de fixar runtime de produto.
- Aprendizado do Office só propõe mudança com evidência, review e autorização;
  nada de autoalterar skills, policy, credenciais, regra, código ou ambiente.
  Controles determinísticos permanecem fora de memória e prompt.
