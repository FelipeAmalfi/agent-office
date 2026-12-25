## Tipo e rota (Git Flow)

- [ ] Feature/fix/docs/chore: branch de tarefa baseada em develop → develop
- [ ] Release: release/* baseada em develop → main; backmerge obrigatório para develop
- [ ] Hotfix: hotfix/* baseada em main → main; backmerge obrigatório para develop
- [ ] Backmerge: branch dedicada a partir de main → develop

- Ticket e executor (ex.: AO-101, codex):
- Branch origem e base alvo:
- SHA da base atualizada:
- PRs dependentes / backmerge (se aplicável):

## Escopo

- ID do requisito/tarefa:
- Spec, ADR e contrato:
- Resumo e não objetivos:

## Evidências

- [ ] Branch correta e isolada; nenhum push direto em main/develop
- [ ] Testes executados e seus resultados descritos; não executados explicitados
- [ ] CI aplicável e checks obrigatórios existentes verificados; bloqueios explicitados
- [ ] Contratos e fronteiras verificados; ambos builds se houver alteração de contrato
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
- Decisão final do mantenedor humano (não registrar aprovação em nome do mantenedor):

Não há autorização de merge, deploy, gasto, mudança de proteção ou autopublicação implícita neste PR.
