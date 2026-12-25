# Engineering crew — manifest e configurações

Manifesto e prompts autorais, versionados. Não são engine de execução, não iniciam agentes, não contratam modelos e não criam automações.

- `manifest.json`: papéis, perfil de modelo, limites, rubrica e adapters.
- `prompts.md`: fonte canônica de instruções específicas por papel.
- `handoff.schema.json`, `specialist-review.schema.json` e `verdict.schema.json`: schemas JSON 2020-12 para handoff, parecer técnico independente (Guardian/QA/AppSec sem score agregado) e veredito de Judge com referências dos pareceres, não validação runtime.
- `examples/`: amostras exclusivamente fictícias, com IDs e hashes inventados. Não contêm testes reais nem representam aprovação.
- `.codex/agents/ao_*.toml` (raiz): adapters para custom agents nos clientes Codex que suportam config project-scoped.
- `.claude/agents/ao-*.md` (raiz): adapters Claude Code com frontmatter, modelo herdado e ferramentas delimitadas.

Use [playbook](../../docs/engineering-crew.md) e utilize uma sessão autorizada para cada tarefa. Quaisquer adapters nativos são descobertos conforme versão, cliente e política do ambiente; confirme a disponibilidade no host antes de invocar. Se não forem descobertos, cole manualmente o prompt canônico na sessão da tarefa com o handoff. Não escale permissões do host para forçar compatibilidade.

**Importante:** o schema estrutural valida forma e alguns limiares; soma das parcelas, head SHA efetiva, proveniência, independência, checks completos, presença de pareceres e evidência de autorização são regras operacionais a verificar no orquestrador/review, não são garantidas pelo JSON schema. O prompt não é enforcement. O gate de CI e decisão humana prevalecem.

Documentação oficial conferida em 25/12/2026: [Codex custom subagents](https://learn.chatgpt.com/docs/agent-configuration/subagents) e [config project](https://learn.chatgpt.com/docs/config-file/config-basic); [Claude Code project subagents e frontmatter](https://code.claude.com/docs/en/sub-agents). Não assumir que a configuração local de Codex está automaticamente ativa na nuvem. Não alteramos configuração global, provider, MCP, approval ou sandbox. Em Claude, Bash para dev/QA é ferramenta permitida pelo papel apenas quando aprovada e já disponível na sessão; não garante sandbox nem read-only. Pareceres não editam código; execute testes somente com checkout isolado e permissões efetivas.
