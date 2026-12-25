# Produto e requisitos

**Status:** proposta de planejamento público. Sem implementação, prazo, custo autorizado, integrações ou ambientes reais.

## Objetivo

Um escritório de agentes de IA que combina trabalho assíncrono, pesquisa, tarefas, projetos, especificações e um whiteboard colaborativo; humano decide mudanças externas importantes, define escopo e acompanha custo.

Quatro núcleos: mesa de prioridades e feed; operação de agentes e rotinas; planejamento visual e SDD; governança, documentação e execução auditável. O piloto é pessoal, com dados sintéticos e fontes públicas; multiusuário e uso institucional fora do MVP.

## Inventário de áreas

| Seção | Visões propostas |
|---|---|
| Hoje | Dashboard/Mesa, item da prioridade, aguardando autorização, feed, briefing |
| Escritório | Chat, catálogo de agentes, detalhe/execução, templates, skill catalog, criação, simulação, rotinas, fluxos |
| Construir | Whiteboard, descrição, conversa, histórico, entrevistas, vistas de diagramas, specs, ADRs |
| Projetos | Lista, detalhe, escopo, backlog, tarefas, marcos, custos, documentação |
| Operar | Mission Control, detalhe da run, suporte/triagem, governança, consumo/alertas |
| Conhecimento | Spaces, fontes, versões e evidências, busca, biblioteca de artefatos, memória de experiências/feedback, regras propostas/vigentes, fila de revisão e auditoria (planejado) |
| Configurações | Identidade, acessos, integrações, modelos, orçamento, preferências, política |

Navegação: trilho principal e menu contextual; painéis semânticos ao lado do whiteboard. Desktop-first para edição de diagramas; interface responsiva para revisão, chat e aprovações. Protótipos somente com amostras sintéticas.

## Requisitos verificáveis elegíveis ao MVP

- EO-01 usuário acessa sessão, navega em um Space e possui preferências de orçamento; sem credencial em cliente.
- EO-02 mensagem do chat inicia run com contexto autorizado; uma tarefa de pesquisa e outra de síntese retornam com referências.
- EO-03 prioridade registra fonte, motivo, ação sugerida e evidências; dismiss/adiar é reversível.
- EO-04 painel mostra estado da run e eventos sem duplicatas, erros, cancelamento e custo; ao atualizar a página, retoma do último evento.
- EO-05 ação externa exige política e aprovação explícita, vinculada ao conteúdo, versão e destino; mudança invalida a aprovação.
- EO-06 whiteboard estruturado permite alterar nós/arestas e descrição. Modificação semântica propõe patch/diff; rejeitar preserva versão; aplicar atualiza projeções.
- EO-07 histórico do modelo permite novo commit de reversão, detecta versão antiga, vínculos inválidos e inconsistências.
- EO-08 gerar spec e ADR/pendências a partir de uma vista aprovada, sem inventar dados ausentes e sem disparar coding agent automaticamente.
- EO-09 simular agente configurável com fixture autorizada, sem efeitos reais, mostrando fonte, resultado e estimativa.
- EO-10 política de custo inclui teto, bloqueia chamadas fora dele e expõe consumo estimado versus observado.
- EO-11 busca e autorização por Space evitam vazamento cruzado.
- EO-12 CI e processo garantem cliente e API compatíveis, fronteiras e revisão humana.

## Papéis de produto possíveis

Supervisor (coordenação), Pesquisa Tech, Curadoria de Aprendizado, Carreira, Produto/Projetos, Arquitetura/SDD, Engenharia, Design, QA, Segurança, Custos, Governança, Comunicação, Suporte e Operações pessoais. Cada agente é uma configuração de identidade, objetivos, escopo, skills, modelo, ferramentas permitidas, versão e orçamento; separar em processo apenas quando necessário. Inicial: supervisor e dois papéis sintéticos de pesquisa/curadoria; outros adicionados por demanda.

## Não objetivos agora

Microsserviços distribuídos, marketplace público, execução de qualquer ferramenta sem autorização, transcrição de reuniões, múltiplos runtimes em produção, contratação de infraestrutura, uso profissional/institucional, app nativo, editor de desenho livre completo, integração de fontes privadas. Nenhuma claim de disponibilidade antes de teste.

## Aprendizado e conhecimento (proposta posterior AO-015)

- EO-13 recuperar fontes versionadas e autorizadas com citações verificáveis, abstenção ou indicação de conflito; nenhum acesso cruzado entre Spaces/documentos.
- EO-14 registrar e curar experiência estruturada de uma run/resultado/revisão, com evidência, correção e status, sem guardar prompts, raciocínio privado ou dados proibidos; nenhuma ação automática originada da memória.
- EO-15 propor regra com escopo, evidências, testes e impacto; revisão independente e HITL vinculada à versão, ativação determinística, revogação, auditoria e reversão. Recuperação RAG jamais é autorização.

Sequenciamento, UX e aceites específicos em [knowledge-memory](knowledge-memory.md); S1 não aumenta escopo e o RAG real depende de avaliação de qualidade, segurança, custo e licença.
