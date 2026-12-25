# Git Flow — integração, releases e trabalho paralelo

**Política de desenvolvimento**: duas branches long-lived, PRs protegidos e trabalho isolado por tarefa. A ativação e a situação real das proteções são verificadas no host GitHub; documentação não substitui controles efetivos.

## Branches e rotas

| Branch | Origem | Destino via PR | Finalidade |
|---|---|---|---|
| `main` | inicializada pelo mantenedor | — | baseline estável, releases aprovadas |
| `develop` | criada a partir de main | — | integração de features aprovada |
| `feat/AO-101-codex-runtime` | develop | develop | funcionalidade delimitada |
| `fix/AO-301-codex-approval` | develop | develop | correção de desenvolvimento |
| `docs/AO-401-human-spec`, `chore/AO-402-claude-tooling` | develop | develop | documentação/infra de trabalho sob escopo |
| `release/0.1.0` | develop | main | estabilizar e publicar versão aprovada |
| `hotfix/AO-901-codex-auth` | main | main | correção urgente da versão estável |
| `main` (backmerge direto) | main após merge aprovado, mesmo repositório | develop | reconciliar conteúdo e tornar a main mesclada ancestral de develop |

AO identifica ticket de engenharia (rastreia requisitos EO no backlog). Executor `codex`, `claude`, `human` ou outro rótulo acordado. Slug legível e curto. Evitar branch de equipe genérica ou compartilhada por mais de um executor. Branch de documentação pré-existente pode conservar seu nome legado; a política acima vale para novas tarefas.

```mermaid
flowchart TD
  M["main: versões aprovadas"] -->|branch inicial| D["develop: integração"]
  D --> F["feat/fix/docs/chore: tarefa isolada"]
  F -->|PR + CI + squash humano| D
  D --> R["release/x.y.z: estabilização"]
  R -->|PR + testes completos + merge commit humano| M
  M --> H["hotfix/ticket: correção urgente"]
  H -->|PR + regressão + merge commit humano| M
  M --> B["backmerge: main do próprio repositório"]
  B -->|PR + CI + merge commit humano| D
```

## Proteções pretendidas para main e develop

- Não permitir push direto, force push ou exclusão; alterações somente por PR. Aplicável a executores de IA e mantenedores; sem exceções silenciosas.
- Exigir revisão técnica independente do executor (Guardian, QA, AppSec e AI Judge no SHA atual), CI real e decisão/merge manual de Felipe. Quando houver outro revisor humano elegível, exigir aprovação humana independente do autor; invalidar aprovações desatualizadas e resolver conversas de revisão. Enquanto Felipe for o único mantenedor humano e o conector atribuir PRs ao mesmo login, o mínimo nativo de aprovações será 0, para não bloquear PRs por impossibilidade de autoaprovação no GitHub. Isso não dispensa revisão técnica independente nem decisão humana explícita, e nenhum agente se declara aprovador humano. Reavaliar o mínimo nativo para 1 quando houver um segundo revisor humano elegível.
- Não ativar auto-merge. Verificar a base correta e status/mergeability antes de merge aprovado.
- Exigir checks do CI somente depois de eles existirem e reportarem status de forma confiável. Nomes propostos: `backend-gate`, `frontend-gate`, `contracts-gate`, `security-gate`. O gate sempre emite resultado, inclusive quando não há mudança aplicável (skip deliberado validado). Alteração contratual aciona ambos os apps. Não marcar check inexistente como aprovado.
- Proteção de cada branch e status checks são configuração do host. Os [templates de rulesets](../tools/github-rulesets/README.md) descrevem o mecanismo por destino, sem aplicar configurações. Deve-se obter evidência da configuração aplicada. Não substituir proteção existente nem executar teste que modifique ou contorne branches protegidas para "ver se funciona".

## Execução por agente (Codex Cloud e Claude local)

**Antes de implementar**
1. Ler repo, spec, ADRs, contrato e tarefa; verificar working tree e branches. Não resetar mudanças não relacionadas.
2. Buscar a base e criar a própria worktree ou checkout, usando branch exclusiva. A criação e o push das branches de tarefa pressupõem autorização de desenvolvimento, não de merge/deploy.
3. Exemplos de comandos em checkout limpo (adapte caminho local):

```bash
git fetch origin
git worktree add ../agent-office-AO-101 -b feat/AO-101-codex-runtime origin/develop
# Claude, em seu checkout separado:
git worktree add ../agent-office-AO-201 -b feat/AO-201-claude-shell origin/develop
```

Não criar branches já existentes ou dar overwrite em worktree. Se o ambiente já fornece checkout isolado, usar o mecanismo do ambiente. Backend e frontend evoluem independentemente, sem imports cruzados. Mudança de contrato é tarefa coordenada; registrar versão e base SHA, disponibilizar mocks sintéticos. Sincronizar com `origin/develop` de forma planejada antes da revisão, sem reescrever branch de terceiro ou fazer force push. Conflito semântico volta ao Guardian; não escolher lados automaticamente.

**Depois de implementar**
- Commit pequeno, relacionado a um ticket, mensagens claras.
- Push apenas da branch própria. PR draft → develop, com spec/ADR/contrato, escopo, critérios de aceite, testes reais, risco, screenshots quando aplicável e handoff. Se houver dependência entre PRs, explicitar a ordem.
- Revisor técnico/QA/AppSec independente avalia código, contrato e evidência. Aprovação humana final não pode ser dada pelo executor em nome de outra pessoa. Não misturar arquivos de outro agente.
- Merge exclusivamente por mantenedor humano autorizado, usando o método obrigatório pela rota (abaixo). Limpar a branch/worktree de tarefa apenas quando não houver dados pendentes e o mantenedor autorizar.

## Release

1. Após integração e aceite em develop, abrir ticket de release, criar `release/x.y.z` a partir de develop atualizada; congelar escopo.
2. Corrigir regressões somente na release, atualizar versão/changelog, documentar rollback e rodar testes completos de backend, frontend e contratos.
3. PR release→main com revisão independente e aprovação humana explícita. Usar **Create a merge commit** obrigatoriamente, para preservar a ancestralidade da release. Sem deploy ou tag automáticos.
4. Mantenedor humano decide merge, tag versionada e eventual publicação como ação separada. A versão no Git não implica deploy.
5. Reconciliar as correções da release em main com develop pelo fluxo de backmerge abaixo. Rastrear o PR e a confirmação da ancestralidade no ticket de release.

## Hotfix

1. Ticket de incidente, escopo mínimo, `hotfix/<ticket>-<executor>-<descricao>` de main atualizada.
2. Corrigir isoladamente e comprovar teste de regressão; atualizar changelog/versão quando necessário.
3. PR hotfix→main com revisão e autorização humana. Fluxo urgente não elimina aprovação e segurança. **Create a merge commit** obrigatório.
4. Após o merge, reconciliar as correções de main em develop pelo backmerge abaixo; incorporar também na release ativa se estiver afetada. Não fechar incidente antes de rastrear as rotas.

## Política de merge

O **destino e a rota** determinam o método; backmerge de main é a única exceção à regra de squash em develop:

| Destino do PR | Método obrigatório no GitHub | Tipos |
|---|---|---|
| `develop` | **Squash and merge** (`squash`) | feature, fix, docs, chore e demais PRs autorizados, exceto backmerge |
| `develop` | **Create a merge commit** (`merge`) | exclusivamente backmerge direto e autorizado da main do próprio repositório |
| `main` | **Create a merge commit** (`merge`) | release, hotfix e qualquer outro PR autorizado |

Não usar **Rebase and merge** em nenhuma rota. Os agentes abrem PRs; Felipe verifica o destino, origem, SHA, gates e método antes de efetuar o merge. Se o método obrigatório estiver indisponível ou bloqueado por configuração, pare e reporte: não escolha outro, não use bypass e não reconfigure proteção sem autorização.

Squash gera um novo commit em develop, sem tornar commits da branch de origem ancestrais de develop; por isso não deve ser usado em backmerge entre as branches long-lived. Merge commit mantém os dois pais e permite que o histórico de main seja reconhecido por develop; comparar apenas SHA, quantidade de commits ou o diff de três pontos não prova que o conteúdo está correto. Não reaproveitar branch de tarefa/release/hotfix já mesclada. Consulte [a documentação oficial sobre merges](https://docs.github.com/en/pull-requests/reference/pull-request-merges).

O ruleset do GitHub restringe o método pelo **destino**, não pela origem do PR. Assim, o template de main permite apenas merge commit; o de develop permite squash e merge commit, sem rebase. A escolha correta em develop é um gate procedimental humano e de revisão, não uma proteção nativa por origem. Um check de CI pode classificar a rota (origem/destino, ticket e ancestralidade) antes do merge, mas não garante qual opção Felipe selecionará na interface; a confirmação do método/ancestralidade após o merge é verificável. Nenhum nome de check novo é declarado aqui; o gate de rota existente valida a classificação. O gate de rotas de AO-013 (PR #7) é atualizado em AO-014 para aceitar o backmerge direto exclusivamente da main do próprio repositório para develop; valida os refs exatos e identidade (ID e nome completo) dos três repositórios do evento: origem, destino e repositório do evento. Um fork com head chamado main ou metadados ausentes não é origem autorizada. Antes de utilizar a rota, confirmar CI e integração de AO-014, sem ignorar check bloqueante. Não autoriza rota de origem alternativa, inclusive branches auxiliares, até evolução revisada do gate.

### Backmerge main → develop preservando a ancestralidade

1. Depois de confirmar o merge em main, registrar ticket, PR e SHA de merge, base e head aprovados. Buscar main e develop atualizadas; comparar história e conteúdo, incluindo correções de release/hotfix e resoluções de conflito do merge (por exemplo, `git diff <merge-main>^1 <merge-main>`). Conferir mudanças que já existem em develop, mudanças exclusivas de main e alterações posteriores de develop; não copiar a árvore de main inteira sobre develop.
2. Se a main confirmada já for ancestral de develop (`git merge-base --is-ancestor <sha-main-confirmado> origin/develop`), registrar a evidência e verificar se as correções estão presentes; não criar PR redundante. Caso contrário, abrir PR draft de **main → develop**; não usar cherry-pick nem squash como substituto da integração de histórico.
3. Se surgir conflito no PR direto, **bloquear e encaminhar ao Guardian**. Não resolver conflito alterando diretamente main/develop, não usar rebase, squash, cherry-pick ou force push como atalho; não abrir PR de origem alternativa para contornar o gate. Uma futura rota excepcional de resolução exigirá spec/aceite e atualização revisada do gate: branch nova a partir do SHA confirmado de main, prova de que esse SHA é ancestral do head candidato, resolução preservando mudanças aprovadas de ambos os lados, diff e CI revisados, merge commit e confirmação da ancestralidade no destino. Essa rota não está autorizada nem implementada agora.
4. Revisar o diff esperado em relação a develop, confrontar com os patches de main e alterações de develop, e documentar eventuais resoluções. Conferir tanto o diff do PR quanto a árvore do resultado candidato (por exemplo, numa integração local descartável); conteúdo já equivalente pode produzir pouco ou nenhum diff, mas a ancestralidade ainda precisa ser integrada. Revalidar se main/develop avançarem, rodar regressões/CI e obter revisão independente no SHA atual.
5. Felipe efetua **Create a merge commit** no PR de backmerge, nunca Squash and merge. Confirmar o merge commit resultante (dois pais, destino develop), verificar `git merge-base --is-ancestor <sha-main-confirmado> origin/develop` e conteúdo das correções. Registrar SHA e evidência no ticket/PR de origem; fechar checklist só após reconciliação confirmada. Se o host impedir o merge obrigatório, manter a pendência, sem método alternativo.

## Verificação mínima

- PR destino correto para categoria e base SHA observada; branch exclusiva; método obrigatório da rota confirmado;
- proteção do host confirmada em main/develop, sem bypass desnecessário;
- checks reais aplicáveis e review humano independente;
- nenhum segredo ou dado privado em resultados;
- release/hotfix: changelog, teste integrado, artefato/rollback, aprovação, backmerge;
- dogfood e feedback registrados em issue/spec, sem alterar produção automaticamente.

Ver [delivery](delivery.md), [quality](quality.md), [template de PR](../.github/pull_request_template.md) e [AGENTS](../AGENTS.md).
