# Conformidade inicial — Hexagonal, DDD e Clean Code

**Corte:** 25/12/2026, develop [`399e702bdfcf9cff8197176721e21111e6c6c2ef`](https://github.com/FelipeAmalfi/agent-office/commit/399e702bdfcf9cff8197176721e21111e6c6c2ef) após AO-110. Guardian revisou produção no corte anterior `b32e4eb`; AO-110 foi test-only, sem mudança de produção. A norma [ADR-0018](adr/0018-hexagonal-ddd-clean-code.md) é decisão obrigatória nova, não afirma que toda implementação anterior já cumpre o padrão.

## Evidências existentes

| Eixo | Evidência no código integrado | Limite |
|---|---|---|
| Hexagonal backend | [RunService](https://github.com/FelipeAmalfi/agent-office/blob/399e702bdfcf9cff8197176721e21111e6c6c2ef/backend/app/application/run_service.py#L1) usa ports e domínio; [RunUnitOfWork/RunTransaction](https://github.com/FelipeAmalfi/agent-office/blob/399e702bdfcf9cff8197176721e21111e6c6c2ef/backend/app/application/ports/runs.py#L59) são contratos internos, [DurableRunService](https://github.com/FelipeAmalfi/agent-office/blob/399e702bdfcf9cff8197176721e21111e6c6c2ef/backend/app/application/durable_runs.py#L11) executa comando dentro da transação; [_snapshot](https://github.com/FelipeAmalfi/agent-office/blob/399e702bdfcf9cff8197176721e21111e6c6c2ef/backend/app/adapters/postgres_runs.py#L155) traduz rows; [PostgresRunUnitOfWork](https://github.com/FelipeAmalfi/agent-office/blob/399e702bdfcf9cff8197176721e21111e6c6c2ef/backend/app/adapters/postgres_runs.py#L364) implementa fronteira. | Adapter real PG descartável, não scheduler/provider ou produção. |
| DDD tático | [IDs canônicos tipados](https://github.com/FelipeAmalfi/agent-office/blob/399e702bdfcf9cff8197176721e21111e6c6c2ef/backend/app/domain/identifiers.py#L9), [BudgetPreference](https://github.com/FelipeAmalfi/agent-office/blob/399e702bdfcf9cff8197176721e21111e6c6c2ef/backend/app/domain/budget.py#L19), [Space](https://github.com/FelipeAmalfi/agent-office/blob/399e702bdfcf9cff8197176721e21111e6c6c2ef/backend/app/domain/space.py#L10) validam valores; [RunScope/Lease/Run](https://github.com/FelipeAmalfi/agent-office/blob/399e702bdfcf9cff8197176721e21111e6c6c2ef/backend/app/domain/run.py#L72) e [transições](https://github.com/FelipeAmalfi/agent-office/blob/399e702bdfcf9cff8197176721e21111e6c6c2ef/backend/app/domain/run.py#L190) preservam estado/evidence/revision/fence. | Modelo tático demonstrável, contexto estratégico/ownership ainda precisa refinamento futuro. Preferência não é metering. |
| Fronteira auth/DTO | [Authenticate](https://github.com/FelipeAmalfi/agent-office/blob/399e702bdfcf9cff8197176721e21111e6c6c2ef/backend/app/application/authenticate.py#L45) verifica e mapeia binding; [SpaceReadRepository](https://github.com/FelipeAmalfi/agent-office/blob/399e702bdfcf9cff8197176721e21111e6c6c2ef/backend/app/application/ports/spaces.py#L19) define porta; [API SpaceView](https://github.com/FelipeAmalfi/agent-office/blob/399e702bdfcf9cff8197176721e21111e6c6c2ef/backend/app/api/spaces.py#L80) mapeia resposta. [Composition](https://github.com/FelipeAmalfi/agent-office/blob/399e702bdfcf9cff8197176721e21111e6c6c2ef/backend/app/space_composition.py#L10) importa adapters e aplicação, [main](https://github.com/FelipeAmalfi/agent-office/blob/399e702bdfcf9cff8197176721e21111e6c6c2ef/backend/app/main.py#L16) liga HTTP. | Sem login/refresh real ou autorização por mera claim; isolamento de produção não certificado. |
| Frontend | [SessionPort](https://github.com/FelipeAmalfi/agent-office/blob/399e702bdfcf9cff8197176721e21111e6c6c2ef/frontend/src/features/session/session-port.ts#L21), [parseSpace](https://github.com/FelipeAmalfi/agent-office/blob/399e702bdfcf9cff8197176721e21111e6c6c2ef/frontend/src/api/space.ts#L63) valida DTO, [resolveRuns](https://github.com/FelipeAmalfi/agent-office/blob/399e702bdfcf9cff8197176721e21111e6c6c2ef/frontend/src/features/mission-control/runs.ts#L86) valida read-model, [MissionControlPage](https://github.com/FelipeAmalfi/agent-office/blob/399e702bdfcf9cff8197176721e21111e6c6c2ef/frontend/src/features/mission-control/MissionControlPage.tsx#L12) separa apresentação. [main](https://github.com/FelipeAmalfi/agent-office/blob/399e702bdfcf9cff8197176721e21111e6c6c2ef/frontend/src/main.tsx#L1) renderiza App sem adapter real; [ConnectedApp](https://github.com/FelipeAmalfi/agent-office/blob/399e702bdfcf9cff8197176721e21111e6c6c2ef/frontend/src/app/ConnectedApp.tsx#L13) é composição ainda não ligada à entrada de produção. | Read-model/fixture não são execução ou autoridade; gap abaixo. |
| Clean Code e checks | [Boundary AST backend](https://github.com/FelipeAmalfi/agent-office/blob/399e702bdfcf9cff8197176721e21111e6c6c2ef/backend/tests/unit/test_layer_boundaries.py#L28), [AST cross-app](https://github.com/FelipeAmalfi/agent-office/blob/399e702bdfcf9cff8197176721e21111e6c6c2ef/tools/ci/check-ts-boundaries.cjs#L8), [Python config](https://github.com/FelipeAmalfi/agent-office/blob/399e702bdfcf9cff8197176721e21111e6c6c2ef/backend/pyproject.toml#L27) Ruff (E,F,I,UP,B, line-length 100), ty/pytest, [TS scripts](https://github.com/FelipeAmalfi/agent-office/blob/399e702bdfcf9cff8197176721e21111e6c6c2ef/frontend/package.json#L7) strict/lint/Vitest/Playwright. | Checks reais e testes de domínio/casos negativos não certificam todos os princípios de Clean Code/DDD, nem todo PEP, nem fronteiras internas futuras. |

AO-109 [#22](https://github.com/FelipeAmalfi/agent-office/pull/22) provou
transações reais TLS descartáveis, concorrência, grant/revogação, rollback,
receipt e stale worker. AO-110 [#25](https://github.com/FelipeAmalfi/agent-office/pull/25)
adicionou cinco provas test-only de perda do processo Python antes/depois de
commit e reconciliação read-only, sem mudar adapter/schema. CI
[51864201867](https://github.com/FelipeAmalfi/agent-office/actions/runs/51864201867/job/160345973063):
310 não-PG, 51 PG TLS (46 anteriores +5), fixture DB continua viva. Não é
failover de banco/host/storage/WAL, exactly-once externo, runtime de agentes
ou deploy. AO-205 [#24](https://github.com/FelipeAmalfi/agent-office/pull/24)
é Mission Control read-only/projeção, não API de Run ou SSE.

## Gaps concretos e próximos recortes

| Gap | Evidência e risco | Refactor/aceite proposto (não implementado neste PR) |
|---|---|---|
| Inversão frontend incompleta | [space-session.ts:1](https://github.com/FelipeAmalfi/agent-office/blob/399e702bdfcf9cff8197176721e21111e6c6c2ef/frontend/src/features/session/space-session.ts#L1) importa `readSpace` e tipos do cliente HTTP concreto; [chamada](https://github.com/FelipeAmalfi/agent-office/blob/399e702bdfcf9cff8197176721e21111e6c6c2ef/frontend/src/features/session/space-session.ts#L98) acopla controller ao adapter. Já há port para contexto, mas leitura ainda não injetada. | Feature-owned read port com tipos internos e adapter mapeando DTO/erro; composição injeta. BDD QA: fake port para unidade, manter stale/abort/revocation/401 latch, bounded payload e no-store/headers/CORS; integração live real continua verde. |
| Guard backend denylist parcial | [test_layer_boundaries.py:28–45](https://github.com/FelipeAmalfi/agent-office/blob/399e702bdfcf9cff8197176721e21111e6c6c2ef/backend/tests/unit/test_layer_boundaries.py#L28) proíbe prefixos listados e deps não-stdlib, mas admite `app` genérico; não enumera [space_composition.py](https://github.com/FelipeAmalfi/agent-office/blob/399e702bdfcf9cff8197176721e21111e6c6c2ef/backend/app/space_composition.py#L10), que importa driver/adapters, nem módulos externos futuros. Não demonstrou import proibido no estado atual; é lacuna de enforcement. | Guard positivo do domínio/aplicação por namespace permitido, composição/outer desconhecido negado; provas AST negativas antes da implementação, manter imports legítimos. Evitar ferramenta extra. |
| Guard frontend interno | [check-ts-boundaries.cjs](https://github.com/FelipeAmalfi/agent-office/blob/399e702bdfcf9cff8197176721e21111e6c6c2ef/tools/ci/check-ts-boundaries.cjs#L8) é cross-app, não prova dependência interna feature→adapter. | Após refactor da porta, critérios internos proporcionais e fixtures positivas/negativas TDD, não massa de diretórios ou bloqueio cosmético. |
| DDD estratégico em evolução | Módulos e invariantes de Run/Spaces existem; mapa de ownership conceitual não certifica fronteiras estratégicas formais e todas stories futuras. | Product/Guardian refine cada contexto e contratos de travessia com exemplos e invariantes reais; não impor DDD a UI/CRUD simples. |

Backlog mantém esses refactors separados e priorização humana. Decisão posterior
à data de corte: SOLID explicitamente incluído no ADR-0018 e **pausa global
de todas as novas features**, inclusive independentes, até correções aprovadas
integradas em develop, regressões e resolução verificadas e retomada humana.
A auditoria histórica não prova conformidade SOLID integral. QA/Guardian
preservam os contratos sem reescrever o legado indiscriminadamente. O novo padrão exige evidências e review; nenhuma
correção de runtime, linter, guard existente ou workflow neste PR.

## Disposição integrada — AO-019 (corte 00ec57c3)

A auditoria acima permanece histórica. No corte integrado
[`00ec57c3c14f6f0b72c5e394081080dc0d97c495`](https://github.com/FelipeAmalfi/agent-office/commit/00ec57c3c14f6f0b72c5e394081080dc0d97c495),
os quatro recortes de arquitetura foram integrados ao develop por PRs humanos:

| Recorte | Disposição integrada |
|---|---|
| [AO-206 / #27](https://github.com/FelipeAmalfi/agent-office/pull/27) | Porta SpaceReader da feature, composição injeta adapter, valores de Space/budget internos e guard TS de módulos internos. |
| [AO-111 / #28](https://github.com/FelipeAmalfi/agent-office/pull/28) | Guard positivo de direção de imports backend, incluindo roots de composição, 52 casos do arquivo de boundary. |
| [AO-112 / #29](https://github.com/FelipeAmalfi/agent-office/pull/29) | Política pura comum de conexão PostgreSQL, com 74 testes adicionais de caracterização. |
| [AO-207 / #30](https://github.com/FelipeAmalfi/agent-office/pull/30) | HealthReader injetado e controller separado de view; validação de resultado por descritor próprio e guard TS específico. |

No corte, CI push [backend](https://github.com/FelipeAmalfi/agent-office/actions/runs/51878130781)
(435 não-PG + 51 PG TLS), [frontend](https://github.com/FelipeAmalfi/agent-office/actions/runs/51878130694)
(399 Vitest + 52 Playwright), [integration](https://github.com/FelipeAmalfi/agent-office/actions/runs/51878130718)
(liveness real + wrapper browser/HTTP/PG TLS) passaram. O CI de engenharia
[51877660810](https://github.com/FelipeAmalfi/agent-office/actions/runs/51877660810)
foi executado no PR, na árvore combinada equivalente, com cinco gates verdes;
não é execução push pós-merge.

A auditoria de resolução detectou em AO-206 uma lacuna equivalente à
corrigida em AO-207: resultado de porta Space e dados internos podiam aceitar
arranjos decorados, propriedades herdadas e executar getters. A correção
AO-208 está **proposta**, com [evidência de testes](../frontend/docs/evidence/AO-208.md);
somente merge e verificação de regressões no corte integrado podem fechar esse
recorte. Não é exploração de autorização do servidor ou sandbox JS.

DDD estratégico permanece refinamento de ownership/linguagem/invariantes a
cada story; gates estáticos não certificam arquitetura ou SOLID integral.
A pausa global de todas as features continua até merge dos refactors
aprovados, verificação integrada e confirmação humana explícita da retomada.
