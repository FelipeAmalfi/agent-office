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

### Validação offline

O coordenador executa na raiz do repo e entrega o resultado ao Judge no SHA correto. Judge read-only não deve tentar executar Bash/MCP indisponíveis; falta de evidência indispensável implica BLOCKED. Exemplos abaixo são fixtures fictícias:

```bash
python -B agents/engineering/validate_records.py handoff agents/engineering/examples/handoff.json
python -B agents/engineering/validate_records.py verdict agents/engineering/examples/verdict.json
python -B agents/engineering/validate_records.py verdict agents/engineering/examples/verdict-decimal.json
python -B agents/engineering/validate_records.py verdict agents/engineering/examples/verdict-na.json
python -B -m unittest discover -s agents/engineering/tests -p 'test_*.py'
```

Os testes usam fixtures sintéticas e cobrem score incorreto, ausência de evidência, required checks não executados, head stale e dependências de revisão ausentes. A bateria estrutural adicional usa `jsonschema` somente se já estiver presente no ambiente de teste; sem ele os testes semânticos stdlib passam independentemente, e a validação completa de schema aparece explicitamente como skipped. Não instalar dependência no backend/frontend para este check.

Documentação oficial conferida em 25/12/2026: [Codex custom subagents](https://learn.chatgpt.com/docs/agent-configuration/subagents) e [config project](https://learn.chatgpt.com/docs/config-file/config-basic); [Claude Code project subagents e frontmatter](https://code.claude.com/docs/en/sub-agents). Não assumir que a configuração local de Codex está automaticamente ativa na nuvem. Não alteramos configuração global, provider, MCP, approval ou sandbox. Em Claude, Bash para dev/QA é ferramenta permitida pelo papel apenas quando aprovada e já disponível na sessão; não garante sandbox nem read-only. Pareceres não editam código; execute testes somente com checkout isolado e permissões efetivas.
