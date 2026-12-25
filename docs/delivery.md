# Squads, colaboração entre ambientes e processo Scrum

## Organização

| Squad | Responsabilidade | Executor preferencial |
|---|---|---|
| Produto/SDD | Escopo, jornadas, wireframes, critérios, entrevistas | Coordenação e revisão humana |
| Plataforma backend/IA | Domínios, API, persistência, orquestração, MCP, eventos | Codex na nuvem |
| Experiência frontend/SDD | SPA, design system, cliente API, canvas e testes UI | Claude Code local |
| Arquitetura e AppSec | ADR, contratos, fronteiras, threat model, custos, segurança | Revisor independente, sem autoaprovação |
| QA/Integração | Contract tests, E2E, recuperação, policy gates, evidências | Executor/revisor independente |

A distribuição é proposta, flexível por tarefa. Usar o modelo mais capaz para decisões arquiteturais, recuperação de sistemas e revisão de risco, e modelo econômico para tarefas pequenas previsíveis, docs, triagem e testes repetitivos. Seleção de LLM fica por configuração/limite do plano e disponibilidade; não compartilhar chave ou sessão de assinatura. Modelo e custo de cada execução são registráveis; nenhuma modalidade paga sem aprovação.

## Colaboração Git

- Um repositório de planejamento e código, com duas aplicações completamente separadas e `contracts/` versionado.
- Branch/worktree distinta para cada tarefa. Cloud usa checkout próprio, local usa checkout/worktree próprio. Não utilizar mesma branch para mudanças concorrentes.
- Convenção `feat/EO-xx-backend-...`, `feat/EO-xx-frontend-...`, `docs/EO-xx-...`; PR pequeno, draft até evidências.
- O contrato e ADR coordenam dependências. Mudança transversal é tarefa bloqueante coordenada pelo Guardian. Ambos podem trabalhar com fixtures/mock contract-first.
- PR registra escopo, issue/requisito, revisão base, arquivos, testes executados (com resultados), riscos, limites, screenshots de UI, checklist, dependência e handoff.
- Não force push, não faça merge automático, não altere a main. Revisão humana decide aprovar, replanejar ou rejeitar.

```mermaid
flowchart TD
  S["Spec e ADR aprovados"] --> B["Base Git estável"]
  B --> C["Codex Cloud em branch backend"]
  B --> L["Claude local em branch frontend"]
  C --> PC["PR backend"]
  L --> PL["PR frontend"]
  PC --> T["CI separado + contratos"]
  PL --> T
  T --> G["Architecture Guardian + QA"]
  G --> H{"Humano aprova?"}
  H -->|não| C
  H -->|não| L
  H -->|sim| M["Merge coordenado"]
  M --> D["Demo integrada / dogfood"]
  D --> N["Feedback e backlog"]
```

## Scrum leve

Backlog versionado, sprints em fatias testáveis; capacidade aprendida após sprint inicial, sem estimar prazo arbitrário. Planning: objetivo, escopo/aceite, risco e dependências. Daily assíncrono: feito, próximo, impedimento, link de PR. Refinement: Product e Guardian revisam o contrato. Review: demo com dados sintéticos e evidências; Felipe valida. Retrospective: defeitos, custo, divergências de specs e handoff; atualizar processo/skill por revisão. Cada sprint termina em entrega demonstrável, não necessariamente release.

## Definition of Ready

Requisito ID, objetivo/valor, escopo e não objetivos, critérios de aceite verificáveis, spec/ADR/contrato versionados, owner de branch, dependências, política de dados, risco e orçamento conhecidos, mocks quando necessários.

## Definition of Done

Critérios aceitos, testes passando nos pipelines relevantes, arquitetura e política verificadas, reviewer distinto do autor, docs/contrato atualizados, fixture sintética, resultados reproducíveis e riscos explícitos. PR revisado; humano decide merge. Sem alegar rodagem, deploy ou integração que não ocorreu.

## Handoff mínimo entre ambientes

ID/título da tarefa, base SHA, branch, paths permitidos, links da spec/ADR/contrato, critérios e exemplos, escolhas efetuadas, teste/comandos+resultados, riscos, dependências e próximo passo. Contexto canônico no Git; conversa não é contrato. Mudanças de estado recomeçam da spec/PR, não de memória implícita.
