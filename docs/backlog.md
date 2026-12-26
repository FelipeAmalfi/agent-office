# Backlog e plano de sprints

Sem datas ou estimativas de esforço fabricadas. Cada sprint é hipótese de entrega, sujeita à aprovação, capacidade e critérios de aceite. Requisitos EO abaixo serão ligados a tickets de engenharia AO em cada PR; planejar a atribuição de executor e branch antes da implementação. Todas as tarefas de sprint partem de develop e voltam para develop; releases/hotfixes seguem [Git Flow](git-flow.md).

| Sprint | Objetivo | Backend/IA (Cloud) | Frontend (Local) | Gate |
|---|---|---|---|---|
| 0 | Fundação documental | ADR, contratos, segurança e riscos runtime | Wireframes e fluxo UI | Aprovação de arquitetura e escopo |
| 1 | Fundação executável | Python/FastAPI, porta DB, auth e health, CI independente | React TS Vite, shell, mocks, API client e CI separado | Build+test de ambos; sem segredos; contrato válido |
| 2 | Fatia de execução | Run durável, dois agentes sintéticos, SSE e evidência | Chat, execução/mission control, feed e fila | Retoma sem duplicação e teste E2E |
| 3 | Controle e prioridades | Policy, approvals, ingestão/dedupe, orçamento | Mesa, detalhe, aprovação/rejeição, atraso | Dados autorizados; orçamento e HITL |
| 4 | SDD mínimo | Modelo semântico, patch, versão, histórico, exportação | Whiteboard de fluxo, descrição, diff, histórico | Bidirecional, conflito e revert |
| 5 | Agentes e rotinas | Templates, simulation/replay, automação autorizada | Catálogo, criação, simulação, rotinas | Simulação sem efeito; replay com evidências |
| 6 | Integrações e dogfood | Primeiro conector público/read-only autorizado, logs e custos | Integrações, settings, detalhe de custo | Autorização, revogação, testes e review |

Futuro: editor de workflows visual, vistas adicionais, exportações e integrações mais sensíveis; só depois do piloto, conforme métricas. Conhecimento/memória/RAG recebe fatiamento proposto abaixo (não aumenta capacidade de Sprint 1).

## Stories iniciais

Aceites dos recortes entregues e lacunas estão no [catálogo BDD](behavior-catalog.md). Cada novo AO (inclusive AO-109 e AO-205) deve ter cenários Given/When/Then e locators QA antes de Dev, sem inferir que a story inteira foi entregue pela execução de uma fatia.

- EO-01 sessão/Space e orçamento (S1)
- EO-02 delegação de dois especialistas com evidências (S2)
- EO-03 prioridades e feedback (S3)
- EO-04 status/run e SSE reconectável (S2)
- EO-05 approval vinculada ao payload e destino (S3)
- EO-06 patch bidirecional aprovado (S4)
- EO-07 conflito de versão + histórico e undo (S4)
- EO-08 exportação spec/ADR com lacunas (S4)
- EO-09 simulação de agente sem efeito (S5)
- EO-10 custo limite e interrupção (S3)
- EO-11 isolamento e autorização por contexto (S1 e gates)
- EO-12 pipeline/contrato e review humano (S1 e todos os sprints)

## Decisões antes de executar S1

Escolher mecanismo de lock Python e JS, contrato e política de auth, runtime após prova comparativa, hospedagem conforme compatibilidade/custo, modelo de fila e orçamento; revisão de licenças e stack de teste. Nenhuma compra ou provisionamento nesta etapa documental.

## Evolução proposta AO-015 (sem implementação neste PR)

- EO-13 (S4+): conhecimento versionado, ingestão de dados sintéticos, busca lexical read-only com ACL pré-ranking e citações; RAG híbrido posterior condicionado.
- EO-14 (S2): registro estruturado de experiências/feedback com evidências e curadoria, sem scripts, prompts ou dados privados.
- EO-15 (S3): propostas de regras tipadas, fila de revisão, aprovação vinculada à versão, audit/revogação/rollback; não promover regra por recuperação.
- S5+ (condicionado): proof of quality/security/cost lexical vs híbrido; provider/embedding e dependências aguardam ADR e autorização específica. S6+ fontes públicas read-only autorizadas; retenção/exclusão/reindex e testes negativos obrigatórios.

Preserva os tickets Ready atuais e as dependências EO-01/EO-11/S1. Não há tarefas de implementação autorizadas por este plano; refinamento por sprint e PR específico após aceite, conforme [documento de conhecimento](knowledge-memory.md) e [ADR-0015](adr/0015-knowledge-memory-rag.md).

### Dogfood documental AO-016 (EO-14)

Primeiro [ledger versionado de lições](engineering-lessons.md): captura curada de experiências públicas/sintéticas de PR/Judge, classificação de causa e lacuna, correção/evidência por SHA e checklist de prevenção proposto. Não implementar RAG, coleta automática, alteração de regras/gates ou runtime agora. Futuro EO-14 pode usar esse formato sob escopo, consentimento/retention e revisão; não amplia o Sprint 1.


## Conformidade arquitetural (AO-018 / EO-12)

[ADR-0018](adr/0018-hexagonal-ddd-clean-code.md) obrigatório. A
[auditoria inicial e disposição integrada AO-019](architecture-conformance.md)
mantém evidência histórica e verifica o corte develop `00ec57c3` após
AO-206 (#27, porta SpaceReader e valores internos), AO-111 (#28, guard
positivo backend), AO-112 (#29, política pura PostgreSQL) e AO-207 (#30,
porta HealthReader/controller/view, descritores e guard TS).
Os quatro recortes estão integrados. AO-208 (correção do mesmo padrão de
fronteira de resultado SpaceReader achado na auditoria final) está
proposto, não integrado; requer revisão e regressões reais no SHA
aprovado e verificação pós-merge.

DDD estratégico continua no refinement: confirmar ownership, linguagem,
contratos e invariantes de cada contexto; separar modelos/projeções e
efeitos sem introduzir serviços, tabelas ou interfaces artificiais.

Pausa global de **todas** as novas features até integração dos refactors
aprovados, regressões e resolução verificadas e retomada explicitamente
confirmada pelo mantenedor. CI ou parecer técnico não autorizam merge
nem retomada; Felipe decide.
