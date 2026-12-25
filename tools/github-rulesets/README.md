# Templates de proteção por destino (GitHub)

Configuração como código **proposta**, não aplicada. Estes dois JSON representam a política de método de merge, incluindo a exceção de backmerge:

- [develop.json](develop.json): `squash` e `merge` em `refs/heads/develop`: merge commit exclusivamente para backmerge main→develop, conforme gate procedimental.
- [main.json](main.json): somente `merge` em `refs/heads/main`.

Cada ruleset exige PR, impede exclusão e force push, resolve conversas de revisão, não oferece lista de bypass e tem enforcement `active`. O campo REST `pull_request.parameters.allowed_merge_methods` limita os métodos pelo destino, sem condição por origem do PR. Por isso, develop precisa permitir ambos: o GitHub não impõe nativamente que merge commit seja escolhido somente no backmerge. A revisão do PR classifica a rota pelo ticket/origem/ancestralidade, Felipe escolhe o método correto e a verificação pós-merge confirma o método e a ancestralidade. Um check de CI pré-merge poderia validar a classificação, mas não garantir qual opção será selecionada na interface. Não há restrição de histórico linear em main nem develop, pois ela impediria os merge commits necessários.

O mínimo nativo de aprovações é 0 enquanto Felipe é o único mantenedor humano elegível (PRs do conector podem aparecer com o login dele). Não é uma aprovação automatizada: revisão técnica independente no SHA atual, CI real e decisão/merge manual de Felipe continuam obrigatórios pelo [Git Flow](../../docs/git-flow.md). Quando houver outro revisor humano elegível, reavaliar o mínimo para 1. Não usar os templates para remover aprovações ou regras já ativas; se existir configuração mais restritiva ou incompatível, reconciliar com Felipe.

Os templates não incluem status checks requeridos. Os gates existentes devem continuar sendo verificados e os checks nativos já exigidos devem ser mantidos. Somente adicionar checks nativos após verificar que os respectivos contextos existem e reportam resultados determinísticos. Não há auto-merge, deployments, autenticação, tokens ou configuração de faturamento.

## Aplicação manual (somente pelo mantenedor autorizado)

1. Antes de importar, inspecionar e exportar os rulesets e branch protections atuais. No menu Settings > General > Pull Requests, confirmar que **merge commits** e **squash merging** estão permitidos no nível do repositório. Uma restrição global a método incompatível ou histórico linear ativo em main bloqueia o método exigido; não remover controles existentes sem avaliação/aprovação.
2. Settings > Rules > Rulesets > New ruleset > Import a ruleset: escolher o JSON de uma branch, revisar o alvo exato, a lista de bypass vazia, os métodos permitidos, as outras regras e a combinação com regras já existentes; salvar somente após autorização do mantenedor. Repetir para a outra branch. Alternativamente, os arquivos seguem o corpo de criação documentado no endpoint REST de rulesets. Nenhum comando automatiza a mutação.
3. Verificar os rulesets efetivos (incluindo outras proteções) em Settings e na visualização das regras da branch; pode-se consultar, apenas para leitura, `GET /repos/{owner}/{repo}/rules/branches/{branch}`. Confirmar que o PR já existente para develop permite Squash and merge e Create a merge commit (somente o primeiro deve ser escolhido fora do backmerge), e o próximo PR real para main apenas Create a merge commit, sem efetuar um merge de teste. Verificar PR obrigatório, ausência de bypass, proteção contra exclusão/force push e manutenção dos outros controles. Registrar evidências separadamente.
4. Se a interface/versão do host não aceitar a restrição de método, ou houver regras incompatíveis, não contornar e não mudar de método. O PR permanece bloqueado até o mantenedor reconciliar a configuração; não declarar enforcement ativo sem observar a configuração real.

O GitHub documenta suporte a rulesets em repositórios públicos no plano Free. A disponibilidade real, as regras efetivas e a importação dos templates neste repositório não foram verificadas por alteração de settings. Arquivos versionados não ativam proteções sozinhos.

## Referências oficiais

- [REST API – regras de repositório, parâmetros de criação e leitura de regras ativas](https://docs.github.com/en/rest/repos/rules#create-a-repository-ruleset)
- [Regras disponíveis, método de merge e requisitos](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets#require-a-pull-request-before-merging)
- [Gerenciamento/importação de rulesets e planos suportados](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/managing-rulesets-for-a-repository#importing-a-ruleset)
- [Comportamento e ancestralidade dos métodos de merge](https://docs.github.com/en/pull-requests/reference/pull-request-merges)
