@AGENTS.md

# Claude Code

Antes de trabalhar: consulte o plano, contratos e ADRs no repositório. O AGENTS.md é a instrução canônica compartilhada com Codex. Use o kit em `tools/devkit/README.md` e o checkout/worktree isolado atribuído. Crie features/fixes exclusivamente a partir de `origin/develop`, com prefixo e ticket/executor, por exemplo `feat/AO-201-claude-shell`, e destino do PR `develop`. Consulte `docs/git-flow.md` para o ciclo release/hotfix/backmerge: todo PR com destino main usa Create a merge commit, assim como o backmerge main→develop (preservando ancestralidade). Demais PRs com destino develop usam Squash and merge. Método indisponível bloqueia o merge; não use bypass. Nunca faça push direto em `main` ou `develop`, não aprove o próprio PR e não faça auto-merge. Preserve a separação backend/frontend e não reconfigure permissões globais. Registre testes e abra PR para revisão independente.

Papel e handoff: ler `docs/engineering-crew.md` e `agents/engineering/manifest.json`, usar adapter de projeto `ao-*` disponível ou prompt canônico. Nunca assumir que a sessão cloud ou local enxerga o mesmo worktree. Verificar o head SHA, não aprovar o próprio trabalho e aguardar merge humano de Felipe.
