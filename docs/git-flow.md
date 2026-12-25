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
| `backmerge/AO-902-release-0.1.0` | main após merge aprovado | develop | incorporar correções/tag release à integração |

AO identifica ticket de engenharia (rastreia requisitos EO no backlog). Executor `codex`, `claude`, `human` ou outro rótulo acordado. Slug legível e curto. Evitar branch de equipe genérica ou compartilhada por mais de um executor. Branch de documentação pré-existente pode conservar seu nome legado; a política acima vale para novas tarefas.

```mermaid
flowchart TD
  M["main: versões aprovadas"] -->|branch inicial| D["develop: integração"]
  D --> F["feat/fix/docs/chore: tarefa isolada"]
  F -->|PR + CI + revisão humana| D
  D --> R["release/x.y.z: estabilização"]
  R -->|PR + testes completos + aprovação| M
  M --> H["hotfix/ticket: correção urgente"]
  H -->|PR + regressão + aprovação| M
  M --> B["backmerge: atualização dedicada"]
  B -->|PR + CI + revisão humana| D
```

## Proteções pretendidas para main e develop

- Não permitir push direto, force push ou exclusão; alterações somente por PR. Aplicável a executores de IA e mantenedores; sem exceções silenciosas.
- Pelo menos uma aprovação humana independente do autor; invalidar aprovação desatualizada quando o conteúdo mudar e exigir resolução de conversas relevantes. Se só houver um mantenedor humano e ele for o autor do PR, obter outro revisor humano elegível; o agent não deve se autoproclamar aprovador para liberar o gate.
- Não ativar auto-merge. Verificar a base correta e status/mergeability antes de merge aprovado.
- Exigir checks do CI somente depois de eles existirem e reportarem status de forma confiável. Nomes propostos: `backend-gate`, `frontend-gate`, `contracts-gate`, `security-gate`. O gate sempre emite resultado, inclusive quando não há mudança aplicável (skip deliberado validado). Alteração contratual aciona ambos os apps. Não marcar check inexistente como aprovado.
- Proteção de cada branch e status checks são configuração do host, não YAML declarativo deste PR. Deve-se obter evidência da configuração aplicada. Nunca executar teste que modifique ou contorne branches protegidas para "ver se funciona".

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
- Merge por mantenedor humano autorizado. Limpar a branch/worktree de tarefa apenas quando não houver dados pendentes e o mantenedor autorizar.

## Release

1. Após integração e aceite em develop, abrir ticket de release, criar `release/x.y.z` a partir de develop atualizada; congelar escopo.
2. Corrigir regressões somente na release, atualizar versão/changelog, documentar rollback e rodar testes completos de backend, frontend e contratos.
3. PR release→main com revisão independente e aprovação humana explícita. Preferir merge commit nesse fluxo para preservar a história e facilitar backmerge. Sem deploy ou tag automáticos.
4. Mantenedor humano decide merge, tag versionada e eventual publicação como ação separada. A versão no Git não implica deploy.
5. Abrir backmerge de main (após merge) para develop usando branch própria, revisão e CI. Resolver divergências sem descartar trabalho novo de develop. Rastrear PR de backmerge no ticket de release e não fechar o checklist enquanto estiver pendente.

## Hotfix

1. Ticket de incidente, escopo mínimo, `hotfix/<ticket>-<executor>-<descricao>` de main atualizada.
2. Corrigir isoladamente e comprovar teste de regressão; atualizar changelog/versão quando necessário.
3. PR hotfix→main com revisão e autorização humana. Fluxo urgente não elimina aprovação e segurança. Merge commit preferido.
4. Após o merge, backmerge main→develop com branch/PR e CI, incorporar também na release ativa se houver e estiver afetada. Não fechar incidente antes de rastrear as rotas.

## Política de merge

Feature PRs podem usar squash aprovado para manter histórico limpo, mas releases/hotfix/backmerges preferem merge commits pela ancestralidade. Decisão final conforme proteção do host e mantenedor humano. Não reaproveitar branch de tarefa já mesclada.

## Verificação mínima

- PR destino correto para categoria e base SHA observada; branch exclusiva;
- proteção do host confirmada em main/develop, sem bypass desnecessário;
- checks reais aplicáveis e review humano independente;
- nenhum segredo ou dado privado em resultados;
- release/hotfix: changelog, teste integrado, artefato/rollback, aprovação, backmerge;
- dogfood e feedback registrados em issue/spec, sem alterar produção automaticamente.

Ver [delivery](delivery.md), [quality](quality.md), [template de PR](../.github/pull_request_template.md) e [AGENTS](../AGENTS.md).
