# ADR-0025 — Evolução para serviços independentes e mensageria

**Status:** plano arquitetural aprovado pelo mantenedor para detalhamento;
revisão técnica e merge humano pendentes. AO-025, base
`ddfe143bbbe32565d4250f867acbfca4669459c9`. Documento, não infraestrutura.
Complementa [ADR-0001](0001-separate-applications.md),
[ADR-0002](0002-authentication-boundary.md),
[ADR-0005](0005-runtime-proof.md),
[ADR-0018](0018-hexagonal-ddd-clean-code.md) e
[ADR-0019](0019-scoped-run-read-snapshot.md).

## Contexto

O Agent Office é um monólito modular Python/FastAPI, com frontend React
separado. Já existem contratos de leitura HTTP de Space e Run, autenticação
JWT com binding, regras de membership/grants, persistência de Run e recibos
transacionais com lease/fence. As provas de runtime são sintéticas e
descartáveis; não existe implantação, IdP real, fila, agentes em produção,
ou serviço autônomo. O contexto Identity foi separado em código
([AO-022](../../backend/docs/evidence/AO-022.md)), não em processo, banco ou
credencial física. A preferência do mantenedor é evolução para microsserviços,
mensageria, replicação e baixo custo, sem perder os controles já comprovados.

## Decisão

1. **Concluir fronteiras internas antes da distribuição.** Hexagonal, DDD,
   Clean Code e SOLID, ownership explícito, contratos e adapters substituíveis;
   uma responsabilidade de domínio não exige um serviço separado por entidade.
2. **Separar Identity** como primeira candidata a serviço privado, após provar
   autenticação entre serviços, comportamento de indisponibilidade e revogação.
   Autenticação da identidade de serviço não é delegação de usuário:
   Authority exige prova autenticada e verificável da identidade final,
   delimitada a destinatário/audience, ação, escopo, prazo e nonce/replay
   (ou canal de confiança equivalente definido e provado). Gateway não
   pode transformar claims, IDs ou cabeçalhos do cliente em autoridade.
3. **Preservar Workspace/Execution Authority como uma fronteira transacional.**
   Membership/grants, Run, lease/fence, revisão e receipts são verificados
   junto à mutação na autoridade local usando o UoW. Não separar suas
   transações em chamadas HTTP/eventos ou introduzir cache de autorização.
   Identidade federada permanece distinta da decisão de acesso.
4. **Separar workers de runtime**, escaláveis e sem estado autoritativo local,
   por comandos internos autenticados e escopados, nunca pelo login writer
   do banco. Filas enviam trabalho, não autorização. Jobs são limitados,
   retomáveis com leitura/reconciliação, claims duráveis e fencing.
5. **Mensageria por porta própria `MessageBus`** com adapter a ser provado.
   Primeira candidata: Supabase Queues (PGMQ/PostgreSQL), adequada ao banco
   previsto e à redução de componentes. Publicação durável via outbox,
   consumo idempotente/inbox/receipts, retry limitado e quarentena. PGMQ
   não oferece geração de entrega na assinatura de delete/archive/set_vt:
   o adapter deve impedir ACK/release tardio de trabalho pendente por
   fence/owner atual e disposição durável do job exato, protegendo a
   decisão e mutação da fila de corrida; somente prova terminal durável
   idempotente do mesmo evento permite reconciliar ACK perdido. Nada de
   promessa de efeitos externos exactly-once. Vercel Queues é alternativa,
   não uma dependência ou escolha simultânea.
6. **Infraestrutura inicial em avaliação**: Vercel para frontend e gateway/API
   quando o perfil de duração/conexões/privacidade comportar; Supabase para
   PostgreSQL e candidata a fila. Localmente, prova em Docker Compose com
   gateway, réplicas privadas, workers e banco descartável. Não assumir que
   Vercel Functions permite polling permanente. Workers duradouros e seu
   custo/limites dependem de nova avaliação. Não introduzir Kubernetes,
   Kafka, cluster de brokers ou contratação antecipadamente.

O [desenho técnico e roteiro](../microservices-architecture.md) define
serviços, relações, fluxos, ameaças, testes de aceitação e gates de promoção.
É proposta para implementação posterior, não mudança no contrato atual.

## Consequências e tradeoffs

- Menor complexidade inicial: um banco PostgreSQL, porém schemas, roles e
  acesso por serviço delimitados. Separação lógica não significa isolamento
  físico de tenant nem RLS automaticamente.
- Distribuição acrescenta latência, falhas e coordenação de releases. HTTP
  interno exige casos de indisponibilidade, timeouts e autenticação. Fila
  introduz duplicatas, atrasos e mensagens fora de ordem. Sem decisão
  distribuída de autoridade, sem lock do banco aberto durante efeitos remotos.
- Backpressure, orçamento, idempotência e observabilidade vêm antes da
  replicação. Preferir prova local real a novos componentes sem uso.
- A documentação oficial da [Supabase Queues](https://supabase.com/docs/guides/queues)
  descreve entrega dentro de uma janela de visibilidade; sua
  [extensão PGMQ](https://supabase.com/docs/guides/queues/pgmq) permite reexposição
  e remoção explícita da mensagem. Para a aplicação adotar entrega
  pelo menos uma vez e tratar duplicatas. Ver também os
  [limites de Functions](https://vercel.com/docs/functions/limitations),
  [opções para workers](https://vercel.com/kb/guide/background-workers-on-vercel)
  e [Vercel Queues](https://vercel.com/docs/queues). Fontes verificadas
  em 26/12/2026; preços, disponibilidade e limites exigem revalidação.

## Alternativas

- Manter monólito modular indefinidamente: menor custo, estratégia de fallback
  se o teste da distribuição não justificar a separação.
- Separar um serviço por contexto ou usar fila como fonte de autorização:
  rejeitado; rompe invariantes transacionais e aumenta superfície de ataque.
- Usar Kafka/Kubernetes agora: rejeitado por complexidade sem evidência de
  escala. Vercel Queues ou outros adapters somente mediante comparação de
  entrega, isolamento, custo, limites e recuperação.
- Liberar writer de banco para cada worker: rejeitado, mesmo se o serviço
  estiver na mesma rede ou na mesma conta.

## Aceite e limites

ADR/documento apenas: revisão de consistência, links, diagramas e cenários
BDD planejados. Não existe RED de implementação neste PR. Implementação
fica condicionada à integração dos refactors/DS/migração aprovados e
retomada explícita de novas features pelo mantenedor. Cada futura fatia
passa por Product/Guardian/QA antes de código, BDD/TDD, AppSec, Judge,
CI real e aprovação humana por SHA. Nenhuma autorização de conta, segredo,
infraestrutura, pagamento, deploy, migração, efeito externo ou merge.
