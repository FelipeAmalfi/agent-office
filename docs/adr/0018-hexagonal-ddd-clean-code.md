# ADR-0018 — Arquitetura hexagonal, DDD e Clean Code

**Status:** decisão obrigatória do mantenedor para desenvolvimento; formalização AO-018 sujeita à revisão e merge humano. Não declara retroativamente conformidade integral do código existente.

## Contexto e decisão

Backend modular Python/FastAPI e frontend React/TypeScript/Vite permanecem
independentes ([ADR-0001](0001-separate-applications.md)). Hexagonal Architecture,
Domain-Driven Design (DDD) e Clean Code são **obrigatórios**, com aplicação
proporcional à responsabilidade e complexidade, critérios BDD/TDD e revisão por
SHA. Não implica outro framework, ORM, microsserviço ou refactor massivo.

### Hexagonal — portas e adaptadores

- Domínio puro: entidades, value objects, regras e invariantes usam tipos do domínio
  e stdlib; não importam aplicação, HTTP, ORM, banco, relógio concreto,
  provider/LLM/MCP, configuração, composition root ou adapters.
- Aplicação expõe portas de entrada/casos de uso (interface quando agrega valor),
  consome domínio e possui contratos de saída necessários. Orquestra autorização
  por objeto/operação, efeitos e fronteira de transação; não importa adapters
  concretos. Não criar repositório CRUD genérico por padrão.
- Adapters de entrada (HTTP/CLI/worker) traduzem contexto confiável e DTO validado;
  adapters de saída implementam portas, mapeiam registro/DTO externo a modelo
  interno, encapsulam I/O/SQL. Composition root liga implementações, sem regra de
  negócio. Dependência estática aponta para dentro; chamada para fora somente por
  porta explícita e autorizada. DTO, persistência e entidade não são sinônimos.
- Transação definida pelo caso de uso/invariante (ex.: autorização, revisão,
  lease/fence, mudança de Run e receipt atômicos); adapter executa atomicidade
  e falha segura. Sem retry cego, efeito implícito ou promessa de exactly-once externo.

```mermaid
flowchart LR
  IN["Entrada HTTP/worker"] --> APP["Porta de entrada / caso de uso"]
  APP --> DOM["Domínio puro"]
  APP --> PORT["Portas de saída da aplicação"]
  ADAPT["Adapters DB/HTTP/provider"] --> PORT
  ADAPT --> DOM
  ROOT["Composition root"] --> IN
  ROOT --> ADAPT
  ROOT --> APP
```

Setas representam dependências de código, não chamadas em runtime. Aplicação
invoca uma porta implementada pelo adapter sem conhecer seu concreto.

### DDD — estratégico e tático

Product + Guardian definem linguagem ubíqua, contexto delimitado e ownership
antes de código. Identity, Spaces/Budget preference, Run/Task/Evidence e
Policy/grants são limites conceituais iniciais ([mapa](../architecture.md#mapa-inicial-de-contextos)),
não bounded contexts integralmente validados, tabelas ou serviços separados.
Integração cruza fronteiras por contrato explícito e mapeamento anti-corrupção,
sem importar modelo externo ou acessar schema alheio por atalho.

Entidade quando identidade/ciclo de vida são relevantes; value object para
valor e invariantes; aggregate root protege alterações consistentes (Run controla
transições/evidência/lease/fence). Serviços de domínio, invariantes e aplicação
são responsabilidades distintas. Validar ao criar, hidratar e transicionar, não
só em HTTP/DB. Identificadores e snapshots não provam autorização. Consulta/CRUD
simples pode ter caso de uso/projeção simples: sem aggregate, modelo duplicado,
repository/evento abstrato ou camadas fictícias quando regra não exige.

### Frontend

Separar features, estado/projeção, componentes, validação/mapeamento DTO,
casos de uso/ports quando o fluxo exige, adapters HTTP/browser e composição.
Fluxo de sessão com I/O depende de porta da feature e responde a
cancelamento/revogação; composição fornece adapter concreto. UI/read-model não
autoriza efeito ou acessa DB/provider; backend mantém autoridade/invariantes.
Não reimplementar React/Vite, forçar aggregate em componente/formulário/CRUD,
nem inventar endpoint/contrato. Manter builds e HTTP/OpenAPI/SSE apartados.

### Clean Code

Nomes expressivos na linguagem do domínio, responsabilidades coesas, tipos e
contratos claros, fluxo simples, efeitos explícitos, erros específicos seguros,
testes legíveis por comportamento. Evitar duplicação quando conceito comum
justifica extração, não abstração prematura. Sem métricas arbitrárias de
tamanho/cobertura, mass rename ou refactor cosmético. Em Python seguir PEPs e
config local conforme skill; em TypeScript strict e convenções aprovadas.
Simplicidade não dispensa autorização, invariantes, transação, evidência, nem
permite segredos/dados privados/causas brutas em logs/erros.

### SOLID — revisão obrigatória, proporcional à responsabilidade

- **SRP (Single Responsibility Principle):** separar responsabilidades coesas e
  razões de mudança distintas (regra, I/O, apresentação, transação). Não dividir
  funções/classes apenas por tamanho.
- **OCP (Open/Closed Principle):** extensão real por portas e composição
  aprovadas, preservando comportamento contratado; não inventar pontos de
  extensão antecipadamente.
- **LSP (Liskov Substitution Principle):** implementações substituíveis
  preservam contrato, precondições, resultados/nullability, erros,
  cancelamento e invariantes. Testar substituição nos contratos relevantes,
  inclusive fake vs adapter, sem tratar fake como prova de integração real.
- **ISP (Interface Segregation Principle):** contratos focados no consumidor;
  não obrigar um caso de uso a depender de operações que não usa.
- **DIP (Dependency Inversion Principle):** abstrações de domínio/aplicação
  pertencem ao núcleo consumidor; implementações externas dependem delas e
  são ligadas na composição. Sem interfaces artificiais para código trivial.

Guardian e Judge apontam violações relevantes por path/linha, cenário,
contrato e teste; REWORK se violação objetiva, conforme regra de exceção
abaixo. SOLID não significa arquitetura cerimonial, não substitui DDD,
segurança ou qualidade, e não é certificado por linter ou nomes de pastas.

### Verificação e exceções

Product/QA preparam BDD positivos/negativos, transições/invariantes e limites;
Dev TDD. Guardian inspeciona imports/call graph, ports/adapters/mapeamento e
efeitos antes de código e no diff final; QA/AppSec validam provas e riscos;
Judge aplica [rubrica](../quality-judge.md). Violação comprovada ou aceite
faltante implica REWORK/BLOCKED independentemente de score, não por preferência
de estilo. N/A realmente inaplicável exige motivo. Exceção localizada somente
por ADR antes de código com rationale, alternativa, escopo/owner, risco,
mitigação/teste e decisão explícita do mantenedor, nunca pelo autor sozinho.

## Consequências

[Auditoria inicial](../architecture-conformance.md) e refactors separados
rastreiam gaps. Por decisão do mantenedor, **todas as novas features ficam
pausadas**, mesmo sem dependência direta, até auditoria/refactors de arquitetura
aprovados e integrados em develop. QA/Guardian definem regressões, preservam
contrato/segurança e verificam a resolução no head integrado; somente após
confirmação humana e merge comprovado, o coordenador retoma a fila de features. Este ADR não altera app, workflow, dependência,
instalação, permissão, deploy ou efeito externo.
