# Arquitetura proposta

## Padrão obrigatório de desenvolvimento

Hexagonal Architecture (ports/adapters), Domain-Driven Design (DDD) e Clean Code são obrigatórios por decisão do mantenedor, com aplicação proporcional à responsabilidade. Ver [ADR-0018](adr/0018-hexagonal-ddd-clean-code.md) e [auditoria inicial](architecture-conformance.md). Diagramas abaixo são visão de arquitetura, não certificam implementação completa ou deploy.

## Decisões, fronteiras e contratos

Monólito modular backend Python/FastAPI; SPA React/TypeScript/Vite separada. Portas/adaptadores para não acoplar o domínio ao runtime, ORM, framework web ou provedor de IA. Persistência proposta PostgreSQL; API versionada REST/OpenAPI + SSE para eventos. Ia e tool calls somente no backend. Workflow durável sob adapter `WorkflowEngine` (LangGraph preferido inicialmente, CrewAI candidato; ADR após teste real de checkpoints, recuperação, HITL, concorrência e custo). Sem provisionar agora.

Domínios: `identity`, `spaces/projects`, `agents/skills`, `chat`, `runs/tasks`, `workflows/routines`, `events/priorities`, `specs/diagrams`, `approvals/policy`, `integrations`, `artifacts/memory`, `usage`. Entidades puras; casos de uso orquestram; adapters implementam ports. Dependências fluem para o domínio, não para o transporte. Modelo e interface de UI nunca autorizam ações diretamente.

## Mapa inicial de contextos

| Contexto conceitual | Ownership e linguagem | Estado/integração |
|---|---|---|
| Identity | Principal, issuer/subject verificados, binding | Fronteira JWT e binding em fixture/DB descartável; não login real. Entrega PrincipalId confiável, não autoridade por claim arbitrário. |
| Spaces / Budget preference | Space, membership, preferência monetária (currency/minor units) | Domínio/porta/leitura PG TLS existentes; budget é preferência read-only/rascunho, não usage/metering. |
| Run | Run agregado de estado, Task/Evidence, lease, fence/revision, deadline, receipt/idempotência | Domínio/caso de uso/UoW/adapter PG duráveis sintéticos presentes; não execução de especialista, scheduler ou HTTP/SSE. |
| Policy/grants | Decisão por ação/escopo (membership + grant) | Grant de Run separado; approvals por payload/destino, cotas e política de efeito externo futuras. |

Mapa de ownership para refinamento estratégico DDD, não declaração de
bounded contexts totalmente validados ou serviços distintos. Identity fornece
contexto confiável; Spaces fornece membership/escopo; Policy decide operação;
Run preserva invariantes sob UoW. Exigir contratos e mapeamento nas travessias.
Knowledge/memory, integrations, usage, specs, agents/workflows e approvals
são contextos candidatos/fatias futuras; sem módulos vazios por nomenclatura.
Frontend mantém apresentação, fluxo/estado e portas/gateways proporcionais,
mapeamento DTO e composição separados. Read-model não é domínio autoritativo.

## Contexto e containers

```mermaid
flowchart LR
  U["Pessoa"] --> UI["React/TypeScript/Vite"]
  UI -->|REST, SSE| API["FastAPI"]
  API --> D["Domínios e casos de uso"]
  D --> O["Supervisor"]
  D --> S["Projetos, modelo semântico e specs"]
  D --> P["Política e aprovações"]
  O --> Q["Fila e scheduler"]
  Q --> A["Agentes e workers"]
  A --> P
  P --> G["Gateway MCP/API"]
  G --> MCP["Fontes autorizadas"]
  A --> L["Provedores LLM"]
  D --> DB[("Banco de dados")]
  Q --> DB
  S --> DB
  D --> M["Logs, métricas e custo"]
```

## Ingestão e mesa

```mermaid
flowchart TD
  S["Fontes"] --> C["Conectores"]
  C --> N["Validar escopo + normalizar"]
  N --> D{"Deduplicado?"}
  D -->|sim| X["Ignorar duplicata"]
  D -->|não| Q["Fila"]
  Q --> T["Triagem leve"]
  T --> R{"Relevante?"}
  R -->|não| E["Registrar metadados mínimos"]
  R -->|sim| A["Especialista"]
  A --> F["Resultado com evidência"]
  F --> M["Mesa"]
  F --> V["Feed"]
  M --> U["Adiar, aceitar, descartar"]
  U --> H["Feedback versionado"]
```

## Execução e HITL

```mermaid
sequenceDiagram
  actor H as Pessoa
  participant O as Supervisor
  participant R as Runtime
  participant A as Especialista A
  participant B as Especialista B
  participant P as Política
  H->>O: Solicitação
  O->>R: Criar run + versão do fluxo
  par Pesquisa
    R->>A: Tarefa e contexto mínimo
    A-->>R: Evidências
  and Análise independente
    R->>B: Tarefa e contexto mínimo
    B-->>R: Resultado estruturado
  end
  R->>P: Validar ação proposta
  alt Efeito controlado
    P-->>H: Payload, destino, impacto
    H->>P: Aprovar ou rejeitar
    P-->>R: Decisão vinculada à versão
  else Ação interna permitida
    P-->>R: Autorização
  end
  R-->>H: Entrega consolidada
```

## Estados persistentes

```mermaid
stateDiagram-v2
  [*] --> Rascunho
  Rascunho --> NaFila: Solicitar
  NaFila --> Executando: Lease
  Executando --> AguardandoAprovacao
  AguardandoAprovacao --> Executando: Aprovar
  AguardandoAprovacao --> Cancelado: Rejeitar
  AguardandoAprovacao --> Pausado: Expirar
  Executando --> Pausado
  Pausado --> NaFila: Retomar
  Executando --> Falhou
  Falhou --> NaFila: Retry seguro
  Executando --> Concluido
  NaFila --> Cancelado
  Executando --> Cancelado
  Concluido --> [*]
  Cancelado --> [*]
```

## Modelo inicial de registros

| Registro | Campos mínimos conceituais |
|---|---|
| Space, Project | ID, owner, contexto autorizado, escopo, versão |
| Agent, Skill, Workflow | ID/versão, configuração, tools allowlist, políticas |
| Event | ID de origem, tipo, timestamp, scope, referência, chave de dedupe |
| Task, Run | IDs, dependências, status, versão, lease, tentativa, checkpoints, timeout |
| ToolCall | ferramenta, payload hash, scope, resultado sanitizado, idempotency key |
| Approval | ID, usuário, payload/destino/version hash, validade, decisão |
| SemanticModel, Patch | IDs estáveis, entidades e relações, versão-base, autor, diff |
| Artifact | formato, revisão, projeto, requisitos e proveniência |
| Usage | agente, run, modelo, custo previsto/real, período |

Fila admite apenas trabalho autorizado; checkpoints recuperam execução após falha. A escrita externa exige decisão persistida e validação imediatamente antes de executar. Use registros de efeito/idempotência e reconciliação do resultado externo para evitar duplicação. Se o provedor não suportar idempotência, falha incerta mantém operação bloqueada e solicita reconciliação, não retry cego.

## Qualidade operacional

Eventos SSE têm IDs ordenados por run, timestamps e versão; reconexão usa último cursor, snapshot se cursor expirar. Sem replay de segredos. Backend e frontend são versionados e implantados independentemente. Observabilidade: status, latência, contagem de tokens/ações, custo e erros com dados mínimos, sem raciocínio privado. Cotas, timeouts e limites de tool calls evitam loops e custo não previsto.

## Conhecimento e aprendizado governado (proposta AO-015)

O registro de conhecimento versionado, memória episódica curada e regras/políticas determinísticas são três responsabilidades separadas do backend. Índices lexical e, condicionalmente, vetorial são projeções derivadas; ACL por Space e documento antes do ranking e revalidação antes do uso/entrega. RAG fornece evidência citável, não autoridade. Propostas de regras exigem revisão independente e HITL, versão exata, auditoria e revogação. Ver [ADR-0015](adr/0015-knowledge-memory-rag.md) e [modelo/fluxos](knowledge-memory.md). Não muda Sprint 1, contrato ou runtime atual.
