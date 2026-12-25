# Whiteboard e Spec-Driven Development

## Interação bidirecional

O whiteboard é uma projeção editável de um modelo semântico canônico: atores, etapas, decisões, requisitos, regras, entidades, componentes, contratos, vínculos, critérios de aceite e evidências com IDs estáveis. A geometria (posição, zoom, cor e tamanho) fica fora do modelo, separada da semântica. Layout não requer inferência LLM.

UI: canvas estruturado, nós/arestas, seleção, zoom e painel lateral com descrição, conversa, histórico e pendências. Alteração humana ou agente é identificada. Rascunho, mudança pendente, estado aprovado e divergência são distinguíveis.

```mermaid
flowchart TD
  U["Usuário altera nó ou descrição"] --> M["Rascunho"]
  A["Agente interpreta contexto"] --> M
  M --> P["Patch semântico tipado"]
  P --> V["Validar schema, versão, invariantes"]
  V --> C{"Ambiguidade ou conflito?"}
  C -->|sim| Q["Pergunta ou diff"]
  Q --> M
  C -->|não| H["Revisar impacto"]
  H --> Y{"Aplicar?"}
  Y -->|não| R["Descartar ou ajustar"]
  Y -->|sim| S["Modelo semântico versionado"]
  S --> D["Diagramas"]
  S --> E["Descrição"]
  S --> F["Specs, ADRs e backlog"]
  S --> I["Checagens cruzadas"]
```

Patches contêm versão-base, origem, autor, operações tipadas, entidades afetadas e justificativas/evidências. Backend valida invariantes e autorização; alterações semânticas passam por confirmação; conflitos de versão geram diff atualizado e não sobrescrita. Desfazer cria novo evento. Projeções rederivam do modelo e não se reescrevem mutuamente em loop.

## Vistas e entrevistas

| Vista | Questões e entregas |
|---|---|
| Contexto de negócio | problema, usuário, objetivos, métricas |
| Casos de uso | atores, objetivos, requisitos |
| Fluxograma | etapas, exceções, decisões |
| Domínio | entidades, invariantes e relações |
| Sequência | responsabilidades, interações, erros |
| C4 | containers, componentes, interfaces |
| Camadas | frontend, backend, infra, mobile, offline |

Entrevistadores reutilizam respostas existentes; lacunas viram pendências, sem inventar. Vistas com critérios de pronto, progresso, diff e histórico. Produzir requisitos identificados, critérios de aceite, contratos OpenAPI, ADRs, spec por camada, diagrama exportável e matriz requisito-tarefa-teste.

## Do planejamento à engenharia

```mermaid
flowchart TD
  I["Ideia"] --> B["Entrevistas"]
  B --> W["Modelo, whiteboard e requisitos"]
  W --> A["Propostas e ADR"]
  A --> S["Spec versionada e contrato"]
  S --> H{"Humano aprova escopo?"}
  H -->|não| W
  H -->|sim| T["Backlog e aceite"]
  T --> C["Tarefas independentes"]
  C --> P["PRs"]
  P --> R["Guardian, QA, AppSec e CI"]
  R --> V{"Aceite e revisão aprovados?"}
  V -->|não| C
  V -->|sim| E["Merge humano e evidências"]
  E --> L["Aprendizado e novo backlog"]
```

MVP: uma vista estruturada de fluxo; descrição bidirecional com patch e diff; exportar primeira spec; detectar vínculo inválido e conflito. Avaliar React Flow para nós/arestas, Excalidraw para desenho livre e Yjs se colaboração simultânea justificar; nenhuma integração de biblioteca ou licença foi aprovada neste PR. Editor de workflows executáveis é outra semântica: diagramar não executa.

## Testes de aceite

1. Alterar texto gera patch proposto; aprovar atualiza modelo, projeção e spec; rejeitar preserva versão.
2. Alterar nó/aresta atualiza descrição após revisão; dúvida vira pergunta.
3. Mover um nó altera layout, sem gastar chamada LLM.
4. Patch com versão velha é bloqueado; nenhum dado é perdido.
5. Reverter cria novo histórico consistente; não apaga auditoria.
6. Spec gerada referencia IDs existentes e declara lacunas.
