# Projetos — proposta de catálogo e detalhe somente leitura

**Status:** proposta documental para refinamento, não implementada nem aprovada como contrato. Base `a91d00869064aa6be71de66858a186afd0e922fe`. Esta fatia não libera integração real ou produção; AO-032 é gate pendente obrigatório. Referências: [Produto](product.md), [Backlog](backlog.md), [Whiteboard/SDD](whiteboard-sdd.md), [OpenAPI v0.3.0](../contracts/openapi.yaml), [Design System](../design-system/README.md).

## Objetivo e recorte

Ajudar o usuário a identificar projetos de um contexto de trabalho e compreender o resumo, escopo e marcos de um projeto, sem executar ação. Não substitui a futura gestão de backlog, tarefas, custos, documentação ou whiteboard editável prevista no produto. A implementação independente seguinte poderá ser uma prévia visual em galeria de desenvolvimento, com fixtures inventadas e seleção local, sem rota de produto, chamadas, persistência, autenticação simulada ou credenciais. A prévia não prova acesso, disponibilidade de projeto, integração ou entrega de EO-06/07/08.

## Proposta de projeções (não schema)

| Visão | Informação proposta | Regra de interpretação |
|---|---|---|
| Catálogo | Identificador estável opaco, título, resumo curto, estado textual, marco seguinte quando conhecido | Identificador serve à seleção local; estado não indica execução de agente. Não usar título como identidade. |
| Detalhe | Identidade e campos do catálogo, objetivo, escopo textual, marcos com título, estado e data opcional | Ausência de informação recebe `Não informado`; não inventar prazo, percentual ou progresso. |
| Marco | Identificador opaco, título, estado textual, data civil opcional | Data presente é informativa, não é compromisso nem trigger. Estados rascunho, planejado e concluído são demonstrativos, sujeitos a refinamento antes de enum definitivo. |

Para futura API real, discutir com Product/Guardian projeções catálogo e detalhe restritas ao contexto, tamanho de página, ordenação estável, limites de texto, semântica de estados e consistência da leitura. A v0.3.0 contém operações planejadas de modelo semântico/patch de projeto, **não** uma operação de catálogo ou detalhe. Não se propõe URL, schema publicado, método de autenticação, nova permissão, persistência, acesso ao modelo semântico nem mudança no contrato. EO-01/EO-11 e decisões de autorização já existentes permanecem pré-requisitos da integração; autorização de leitura não implica autorização de edição. No recorte demonstrativo, nenhum dado vem de um usuário, Space ou projeto real.

## Cenários da prévia

Amostras fictícias separadas: `Projeto Horizonte (exemplo)` — catálogo de documentação de uma biblioteca inventada; marco `Revisar glossário`, planejado, data não informada. `Projeto Farol (exemplo)` — organizar catálogo de eventos fictícios; marco `Inventário de exemplo`, concluído, data opcional ausente. Esses textos são ilustrativos, sem relação com o projeto Agent Office real. Seleção muda apenas qual detalhe da fixture é apresentado. Testes também incluem catálogo sintético com atributos visíveis iguais mas IDs e detalhes distintos e um detalhe sem marcos.

| Estado | Catálogo | Detalhe |
|---|---|---|
| Preenchido | Dois itens distintos e selecionáveis | Apenas o item selecionado, campos e marcos fictícios |
| Carregando | Feedback status; sem conteúdo presumido | Não apresentar detalhe anterior |
| Vazio | EmptyState com explicação; sem botão que execute efeito | Nenhuma seleção ou detalhe |
| Indisponível | Feedback de erro genérico; não insinuar existência/causa | Nenhum identificador, conteúdo anterior ou seleção |
| Detalhe sem marcos/data | Item visível | Explicar ausência; não confundir vazio com falha |

Na prévia, estados são selecionáveis por controle local claramente rotulado como demonstração, não se originam de rede. Renderizar texto de estado junto a Badge; compor Panel, Button selection, Feedback, EmptyState, Facts e ItemList a partir da API pública do DS. Seleção não navega para outra rota; título/estado/detalhe possuem rótulo explícito. Em viewport estreita, catálogo e detalhe empilham; teclado e foco permanecem previsíveis; variantes claras/escuras e contraste dos componentes do DS preservados. Sem novo token/componente externo ou desenho de controles fora do DS; se faltar algo, requer alteração de DS independente e revisão prévia.

## Aceites planejados (Given / When / Then)

| ID | Given | When | Then | Camada proposta |
|---|---|---|---|---|
| P01 | Prévia com duas fixtures | Abrir o demonstrador | Mostrar aviso de amostra, lista e uma seleção inicial inequívoca; detalhe pertence ao ID selecionado | Unitário + browser |
| P02 | Dois projetos com atributos visíveis coincidentes | Selecionar segundo pelo controle acessível | Exibir apenas seu detalhe; não reutilizar conteúdo do anterior; primeiro perde estado de seleção | Unitário + browser |
| P03 | Item selecionado | Alternar carregando, vazio ou indisponível | Cada estado distinto e sem detalhe/metadado residual; voltar ao preenchido tem seleção inicial definida | Unitário + browser |
| P04 | Fixture com data ou marcos ausentes | Abrir detalhe | Exibir ausência sem inventar datas/progresso, conservar resumo | Unitário |
| P05 | Teclado e tema claro/escuro | Navegar, selecionar e ver a 390/1440px | Controles com nome, seleção perceptível sem cor exclusiva, feedback semântico e sem overflow horizontal | Browser |
| P06 | Demonstrador de desenvolvimento | Abrir e usar controles | Sem operações externas, storage ou rotas de produto; apenas leitura de conteúdo local. Demais vistas e bundle de produção não incorporam a prévia | Browser + build/guard |
| P08 | Referência de seleção que não pertence à fixture atual | Resolver o detalhe | Estado genérico indisponível, sem título ou metadados residuais; não interpretar ID como autoridade. | Unitário |
| P07 | Documento proposto | Revisar diff documental | Nenhum schema, rota, código, política, dependência ou CI alterado; cada lacuna explicitada | Review documental |

Os locators de teste e resultados reais serão acrescentados no PR de implementação depois de QA/Guardian definirem cenários executáveis. Nenhum resultado GREEN/RED é alegado neste documento; TDD executável é N/A para documento, obrigatório quando a prévia for implementada.

## Dependências e limites

- Agora: DS existente, preview anterior e catálogo de requisitos de produto; a documentação é independente do #54 de Conhecimento e pode ser revisada sem integrá-lo. Eventual mudança do seletor comum de demos espera sua integração para não sobrepor alterações.
- Refinar UX e futuras projeções com Product/QA/Guardian antes de código. Validar somente fixture, contraste, acessibilidade, ausência de efeitos e exclusão de produção; confirmar evidências por SHA no fluxo de PR.
- Futuro (separado): autorização por contexto (EO-01/11), contratos versionados (EO-12), modelo semântico e histórico (EO-06/07/08), tarefas/backlog, custos e documentação real. AO-032 segue pendente; nenhuma integração entre serviços, produção ou efeito operacional é autorizada por esta proposta.
- Fora de escopo: criar/renomear/excluir projetos, alterar marcos, aprovações, execução de agentes, mensageria, LLM/MCP/RAG, chamadas reais, filtros de servidores, persistência ou políticas de permissão. Sem deployment, novos pacotes ou gastos.

Checklist para reviewer: confirmar fontes no SHA base, ausência de contrato efetivo e de nova autoridade, distinção estados/ausências, separação preview/prod, testabilidade P01–P08 e isolamento de paths.
