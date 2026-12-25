# Qualidade, dogfood e gates

## Gates planejados

- Backend: Ruff, type checking, pytest unitário/integração, migrações, boundaries (Import Linter), contract conformance, policy/HITL/idempotência, secrets e dependências.
- Frontend: ESLint tipado, TypeScript strict e compilação, boundaries (dependency-cruiser), Vitest, Playwright, acessibilidade, cliente OpenAPI e mocks sintéticos.
- Contratos: lint OpenAPI, diff breaking e compatibilidade; após gerar clientes, garantir builds independentes. Pipeline contratual futuro `.github/workflows/contracts.yml` rodará em `contracts/**`; mudanças no contrato acionam ambos os pipelines; required checks precisam reportar status inclusive em mudanças sem efeito.
- Segurança: Gitleaks, Semgrep, Trivy conforme licença/necessidade, análise de dependência, validação de URLs/inputs, auth/object-level scopes, ausência de segredos nos logs.
- Evals: cenários de qualidade de classificação e pesquisa com fontes, rejeição de instruções externas, sem ampliação de permissões, aprovação de payload, controle de custo e recuperação.
- Ferramentas/skills são candidatas; revisar origem/licença, escolher versão fixada e somente instalar depois de aprovação. Não copiar coleções indiscriminadamente.

Separar GitHub Actions por app, sem dependências de build cruzadas. O `backend-gate` e os manifests Python existem na primeira fatia executável AO-101; o [CI inicial](https://github.com/FelipeAmalfi/agent-office/actions/runs/51838275309) concluiu com sucesso, e os checks da revisão corrente devem ser conferidos no respectivo PR. O gate independente de frontend está em andamento em outra fatia; os gates de contratos e segurança ainda são planejados. Resultado de testes não executados deve aparecer como não executado, nunca como aprovado. Antes da implementação, `main` e `develop` devem exigir PR, revisão técnica independente e decisão/merge humano, sem push/force push direto; aprovação humana independente quando houver outro revisor humano elegível, conforme a política transitória de mantenedor único em [Git Flow](git-flow.md); nenhuma proteção é considerada efetiva sem verificação no host.

## Integração e status checks

Padrão Git Flow: features/fixes/docs → develop; release/develop→main e hotfix/main→main; backmerge obrigatório main→develop com Create a merge commit. Método pela rota: main sempre Create a merge commit; develop usa Squash and merge exceto backmerge. Ver [Git Flow](git-flow.md). Backend e frontend mantêm workflows separados, mas checks obrigatórios precisam emitir resultados determinísticos em todos os PRs relevantes. Configure gates estáveis (`backend-gate`, `frontend-gate`, `contracts-gate`, `security-gate`) somente depois de comprovadamente executados no GitHub. Jobs específicos de path podem ser pulados, gate nunca deve desaparecer; ele valida sucesso ou ausência intencional de alteração conforme classificação verificável. Alteração de `contracts/**` aciona ambos os builds. Sem declarar gates futuros como ativos. Ao liberar release/hotfix, testes completos, segurança, contrato e regressões integradas são exigidos, mais aprovação humana e backmerge rastreável.

## Dogfood: teste do produto com o próprio fluxo de desenvolvimento

1. Registrar tarefa/problema real de desenvolvimento com requisitos e hipótese, mas usar dados sintéticos para demo pública.
2. Simular no próprio Office quando o slice existir; captar falha de UX, evidência ou contradição de spec.
3. Revisor independente reproduz em fixture e anota versão, passos, comportamento observado/esperado, impacto e risco.
4. Classificar bug, melhoria, dívida ou lacuna de requisito; atualizar backlog com aceite.
5. Implementar correção em branch própria, PR com teste que falha antes/passa depois quando viável, revisar, executar CI.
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
