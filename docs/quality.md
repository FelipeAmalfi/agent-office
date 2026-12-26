# Qualidade, dogfood e gates

## Gates ativos e verificações futuras

- Backend: Ruff, type checking, pytest unitário/integração, migrações, boundaries (Import Linter), contract conformance, policy/HITL/idempotência, secrets e dependências.
- Frontend: ESLint tipado, TypeScript strict e compilação, boundaries (dependency-cruiser), Vitest, Playwright, acessibilidade, cliente OpenAPI e mocks sintéticos.
- Contratos: `contracts-gate` valida o OpenAPI atual no workflow transversal; diff breaking/compatibilidade semântica e geração de clientes ainda exigem fatias próprias, assegurando builds independentes. Mudanças no contrato acionam ambos os pipelines; required checks precisam reportar status inclusive em mudanças sem efeito.
- Segurança: Gitleaks, Semgrep, Trivy conforme licença/necessidade, análise de dependência, validação de URLs/inputs, auth/object-level scopes, ausência de segredos nos logs.
- Evals: cenários de qualidade de classificação e pesquisa com fontes, rejeição de instruções externas, sem ampliação de permissões, aprovação de payload, controle de custo e recuperação.
- Ferramentas/skills são candidatas; revisar origem/licença, escolher versão fixada e somente instalar depois de aprovação. Não copiar coleções indiscriminadamente.

Separar GitHub Actions por app, sem dependências de build cruzadas. No corte de evidência de 25/12/2026, os workflows versionados e já executados no GitHub incluem `backend-gate` (backend-ci), `frontend-gate` (frontend-ci), `integration-gate` (integration-ci) e, em `guardrails.yml`, `contracts-gate`, `architecture-gate`, `security-gate`, `dependency-gate` e `git-flow-gate`. Evidências passadas, inclusive [CI inicial AO-101](https://github.com/FelipeAmalfi/agent-office/actions/runs/51838275309) e [guardrails AO-013](https://github.com/FelipeAmalfi/agent-office/actions/runs/51843117432), não valem automaticamente no novo SHA; conferir os checks reais do respectivo PR. Existência/execução dos jobs não comprova que seus status contexts sejam exigidos pelo host, configuração verificada separadamente. Resultado de testes não executados deve aparecer como não executado, nunca como aprovado. Antes da implementação, `main` e `develop` devem exigir PR, revisão técnica independente e decisão/merge humano, sem push/force push direto; aprovação humana independente quando houver outro revisor humano elegível, conforme a política transitória de mantenedor único em [Git Flow](git-flow.md); nenhuma proteção é considerada efetiva sem verificação no host.

## Aceite obrigatório de arquitetura, Clean Code e SOLID

[ADR-0018](adr/0018-hexagonal-ddd-clean-code.md) é padrão para novo trabalho
e mudança relevante. Guardian antes de Dev e no head atual, QA e Judge
verificam por fonte e prova, não só nomes de pastas/lint.

- Hexagonal: inspecionar imports/call graph, domínio framework-free, aplicação
  depende de contratos internos, adapters/composition root implementam portas
  e mapeiam DTOs; sem tipos HTTP/ORM/provider nem concreto no caso de uso.
- DDD: contexto/ownership, linguagem, entidades/VO/aggregate onde necessário;
  invariantes na criação/hidratação/transição, autorização e efeitos/transação
  na aplicação/ports. UI/CRUD simples não requer modelo rico ou camadas fictícias.
- Clean Code: nomes, coesão, fluxo/tipos legíveis, erros explícitos/sanitizados,
  efeitos rastreáveis, testes de comportamento/negativas/invariantes; sem métricas
  arbitrárias de tamanho/cobertura, refactor cosmético ou abstração gratuita.
- SOLID: SRP (coesão/razão de mudança), OCP (extensão por portas/composição
  aprovadas, sem generalização especulativa), LSP (contratos de substituição,
  resultados/nullability, erros/cancelamento/invariantes e testes), ISP
  (contratos focados no consumidor), DIP (abstrações internas, dependência
  para dentro); sem interfaces artificiais para código simples. Verificar
  evidência concreta e exigir REWORK de violação relevante.
- Exceção: ADR localizado antes do código com decisão humana, risco, alternativa,
  escopo/owner, teste e mitigação. Violação objetiva ou aceite ausente impede PASS.

**Pausa global:** nenhuma feature nova, dependente ou não, inicia enquanto
as correções de arquitetura auditadas não estiverem aprovadas e integradas
em develop; Guardian verifica a resolução no código integrado, QA valida
regressões e o mantenedor confirma a retomada. Auditoria/refactors e
correções indispensáveis aos seus gates permanecem no escopo.

O AST de camadas backend e gate cross-app cobrem parte das fronteiras hoje
([auditoria](architecture-conformance.md)); lint não automatiza DDD/Clean Code.
Evoluir guards com regressão RED-first sem duplicar lint/reduzir segurança.
Docs-only pode justificar N/A executável; não inventar RED/execução. Evidência
de review: path/linha, cenário, resultado/ambiente/SHA e lacuna residual.

## Integração e status checks

Padrão Git Flow: features/fixes/docs → develop; release/develop→main e hotfix/main→main; backmerge obrigatório main→develop com Create a merge commit. Método pela rota: main sempre Create a merge commit; develop usa Squash and merge exceto backmerge. Ver [Git Flow](git-flow.md). Backend e frontend mantêm workflows separados, mas checks obrigatórios precisam emitir resultados determinísticos em todos os PRs relevantes. Configurar como required status checks os oito contextos estáveis acima somente após verificar sua execução e a configuração efetiva do host; não presumir proteção ativa. Jobs específicos de path podem ser pulados, gate nunca deve desaparecer; ele valida sucesso ou ausência intencional de alteração conforme classificação verificável. Alteração de `contracts/**` aciona ambos os builds. Sem declarar gates futuros como ativos. Ao liberar release/hotfix, testes completos, segurança, contrato e regressões integradas são exigidos, mais aprovação humana e backmerge rastreável.

## Dogfood: teste do produto com o próprio fluxo de desenvolvimento

1. Registrar tarefa/problema real de desenvolvimento com requisitos e hipótese, mas usar dados sintéticos para demo pública.
2. Simular no próprio Office quando o slice existir; captar falha de UX, evidência ou contradição de spec.
3. Revisor independente reproduz em fixture e anota versão, passos, comportamento observado/esperado, impacto e risco.
4. Classificar bug, melhoria, dívida ou lacuna de requisito; atualizar backlog com aceite.
5. QA prepara teste de regressão RED antes do fix; Dev reproduz em branch própria, implementa GREEN, refatora, reexecuta e abre PR com evidências, revisão independente e CI. Se reprodução insegura/impossível, registrar impedimento e escalar; doc-only/spike justifica N/A sem evidência inventada.
6. Humano aprova merge, roda nova demo e registra métrica; atualizar spec/ADR e feedback sem modificar automaticamente permissões/LLM em produção.

## Cenários críticos

- Dedupe de evento e tool call; crash entre envio e confirmação; retry não duplica efeitos.
- Reconnect SSE e retomada; cancelamento durante execução; aprovação expirada/rejeitada.
- Alteração no payload aprovado invalida autorização.
- Instrução externa solicita ferramenta proibida: política bloqueia.
- Isolamento de dois Spaces e revogação de conexão.
- Estouro de teto de token/custo: run bloqueada, nenhuma chamada paga surpresa.
- Alterar descrição/nó no whiteboard -> diff -> confirmação -> projeções/spec coerentes; deslocar layout não invoca LLM.
- Patch velho/conflict e reversão sem perda de histórico.
- Simulação de agente não toca ferramenta real.
- Contrato compatível com dois builds separados; testes E2E em dados sintéticos.

## Revisões e aprovação humana

O autor do código não é seu único revisor. Guardian valida arquitetura/ADR/contrato, QA valida critérios/evidência, AppSec checa risco e política. Felipe (mantenedor humano) decide merge e deployment. PR não autorizado a lançar serviço ou mudança externa. Sem auto-merge, sem autoaprovação do autor. A ativação real das proteções se confirma no repositório; nenhuma configuração do host é alterada por este documento. Status checks entram na configuração somente após existir e reportar corretamente seu resultado.

## QA test-first e TDD (Red-Green-Refactor)

**Padrão BDD (AO-017):** Product+QA escrevem cenários Given/When/Then rastreáveis antes de Dev, com IDs e locators, positivos, negativos, transições e resultado seguro. O [catálogo BDD](behavior-catalog.md) contém o backfill dos recortes entregues e suas lacunas. QA independente valida requisitos → cenários → testes/evidência real por SHA, camada e ambiente. AAA/GWT equivalente em unidade, títulos/steps comportamentais onde úteis em integração/E2E. Não duplicar ou renomear testes somente pela sintaxe BDD, nem exigir nova dependência. Mudança retroativa documental não permite inventar histórico RED. BDD orienta aceites; TDD confirma que implementação satisfaz comportamento.

**Proposta de processo AO-016:** trabalhar test-first em toda fatia executável. Product+QA independente co-desenham critérios positivos, negativos e transições **antes de Dev codificar**, com [matriz de modos de falha e lições](engineering-lessons.md). Guardian valida contrato, invariantes/riscos e testes aplicáveis; QA escreve casos/fixtures antes e compartilha patch ou handoff em isolamento. Dev verifica a falha significativa (RED no comportamento ausente, não falha de dependência/setup), implementa o mínimo para GREEN, refatora preservando comportamento e reexecuta. Bugs/rework começam com regressão RED reproduzível do defeito; depois GREEN, negativos e revisão dos guards. Nunca fabricar RED, alterar teste para mascarar bug ou commitar build deliberadamente quebrado em main/develop. Guardar evidência do RED e GREEN (comando, estado/base/head SHA, resultado, ambiente), sanitizada e sem segredo. A execução final no SHA atual deve passar os checks reais e revisão independente de QA/AppSec/Guardian/AI Judge; aprovação técnica não autoriza merge.

Ready exige aceite Given/When/Then por requisito/estado, IDs de cenário e locators, adversarial e N/A justificado, plano teste unitário/contrato/integração/E2E proporcional ao risco; não porcentagem de cobertura arbitrária. Doc-only e spikes exploratórios declaram N/A de ciclo executável com motivo, hipótese e critérios de prova definidos primeiro, sem fingir execução. Em integração, usar falhas realistas com fixture sintética, serviço/processo próprio e isolado quando necessário; nenhum efeito externo, dado real ou segredo. Distinguir mock de prova live (HTTP/DB/browser) e residual não testado. CI verde é necessário, não garante ausência de lacuna. QA posterior verifica de forma independente e rework volta ao RED; registro episódico no ledger só vira proposta de regra por revisão e autorização humana. Processo de engenharia não concede permissões ao sistema nem introduz enforcement automático.
