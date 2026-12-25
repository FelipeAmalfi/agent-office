## Tipo e rota (Git Flow)

- [ ] Feature/fix/docs/chore: branch de tarefa baseada em develop → develop (Squash and merge)
- [ ] Release: release/* baseada em develop → main (Create a merge commit); backmerge obrigatório para develop
- [ ] Hotfix: hotfix/* baseada em main → main (Create a merge commit); backmerge obrigatório para develop
- [ ] Backmerge: main do próprio repositório → develop (Create a merge commit; conflito bloqueia)

- Ticket e executor (ex.: AO-101, codex):
- Branch origem e base alvo:
- SHA da base atualizada:
- PRs dependentes / backmerge (se aplicável):
- Método obrigatório pela rota (main = merge commit; develop = squash, exceto backmerge = merge commit):
- Backmerge: PR/SHA de origem main, ancestralidade, comparação de conteúdo e resolução de conflitos (se aplicável):

## Escopo

- ID do requisito/tarefa:
- Spec, ADR e contrato:
- Resumo e não objetivos:
- ADR-0018: contexto/ownership, invariantes, ports/adapters/mapeamento/transação, Clean Code; provas aplicáveis e N/A ou exceção ADR previamente aprovada:
- IDs BDD / Given-When-Then / locators / matriz de falhas (ligar ao [catálogo](../docs/behavior-catalog.md)):
- QA test-first e TDD: RED significativo, GREEN, refactor/rerun (ou N/A executável justificado para docs/spike):

## Evidências

- [ ] Branch correta e isolada; nenhum push direto em main/develop
- [ ] Método obrigatório pela rota identificado; sem bypass, rebase merge ou método alternativo se bloqueado
- [ ] Cenários BDD positivos/negativos/transições rastreados a testes e resultados por SHA/ambiente, sem RED histórico inventado; mock/integração real distintos
- [ ] Testes executados e seus resultados descritos; não executados explicitados
- [ ] CI aplicável e checks obrigatórios existentes verificados; bloqueios explicitados
- [ ] Contratos e fronteiras verificados; ambos builds se houver alteração de contrato
- [ ] Hexagonal + DDD + Clean Code comprovados no diff/locators, sem camadas artificiais/exceção silenciosa
- [ ] Dados sintéticos, sem segredos ou materiais privados
- [ ] Segurança, aprovações, idempotência e custos verificados quando aplicáveis
- [ ] Screenshots/demo se UI; revisão de acessibilidade
- [ ] Documentação atualizada
- [ ] Dependências, riscos e follow-up registrados
- [ ] Release/hotfix: versão, changelog, regressões, rollback e plano de backmerge documentados (quando aplicável)

## Revisão

- Autor/executor:
- Architecture Guardian (não pode ser o autor):
- QA / AppSec (independente conforme risco):
- AI Judge e evidências no head SHA:
- Decisão final do mantenedor humano (não registrar aprovação em nome do mantenedor):

Não há autorização de merge, deploy, gasto, mudança de proteção ou autopublicação implícita neste PR.
