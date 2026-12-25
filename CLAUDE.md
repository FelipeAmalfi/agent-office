@AGENTS.md

# Claude Code

Antes de trabalhar: consulte o plano, contratos e ADRs no repositório. O AGENTS.md é a instrução canônica compartilhada com Codex. Use o kit em `tools/devkit/README.md` e o checkout/worktree isolado atribuído. Crie features/fixes exclusivamente a partir de `origin/develop`, com prefixo e ticket/executor, por exemplo `feat/AO-201-claude-shell`, e destino do PR `develop`. Consulte `docs/git-flow.md` para o ciclo release/hotfix/backmerge. Nunca faça push direto em `main` ou `develop`, não aprove o próprio PR e não faça auto-merge. Preserve a separação backend/frontend e não reconfigure permissões globais. Registre testes e abra PR para revisão independente.
