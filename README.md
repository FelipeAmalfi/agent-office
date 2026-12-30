# Agent Office

Escritório de agentes de IA com colaboração visual, automações e desenvolvimento orientado a especificações. O repositório contém planejamento, contratos e fatias executáveis independentes com dados sintéticos e testes descartáveis; não é produto conectado a provedores ou em produção. **Nenhum serviço está implantado.**

## Mapa

- [Plano de produto e escopo](docs/product.md)
- [Arquitetura e diagramas](docs/architecture.md)
- [Whiteboard e SDD](docs/whiteboard-sdd.md)
- [Squads e colaboração entre ambientes](docs/delivery.md)
- [Engineering crew: playbook e handoffs](docs/engineering-crew.md)
- [Git Flow, worktrees e política de branches](docs/git-flow.md)
- [Backlog e sprints](docs/backlog.md)
- [Segurança, integrações e custos](docs/security-integrations.md)
- [Qualidade e feedback dogfood](docs/quality.md)
- [Catálogo de comportamento BDD e testes](docs/behavior-catalog.md)
- [ADR-0001: separação de aplicações](docs/adr/0001-separate-applications.md)
- [ADR-0018: Hexagonal, DDD e Clean Code obrigatórios](docs/adr/0018-hexagonal-ddd-clean-code.md)
- [Auditoria inicial de conformidade](docs/architecture-conformance.md)
- [Contrato OpenAPI experimental](contracts/openapi.yaml)
- [Backend](backend/README.md), [Frontend](frontend/README.md) e [Design system](design-system/README.md)
- [ADR-0020: design system e workspace JS](docs/adr/0020-design-system-workspace.md)
- [Protótipo visual (53 telas)](docs/prototype/atlas-azul.html): baixe o HTML e abra localmente.
- [Kit de desenvolvimento compartilhado](tools/devkit/README.md): 23 fontes de skills no lock (16 upstream e 7 próprias), perfis explícitos, verificação offline e configuração MCP.

## Limites

As aplicações são independentes. A integração é HTTP/OpenAPI e eventos SSE; não há imports de código entre elas. Manifests, builds, testes e pipelines de frontend e backend já são separados; evolução segue ADR-0018 e lacunas do backlog. Nenhuma dependência deve ser instalada ou infraestrutura provisionada a partir deste plano sem revisão.

## Contribuir

O Git Flow usa `develop` (integração) e `main` (releases). Inicie cada tarefa a partir da `develop` atualizada, em branch própria com ticket, executor e checkout/worktree isolado. Abra PR draft para `develop`. Release e hotfix seguem as rotas específicas em [Git Flow](docs/git-flow.md). Proibido push direto em `main` e `develop`. Merge somente com revisão humana independente, evidências e critérios de aceite; não há autoaprovação. Dados reais privados, segredos e materiais proprietários não pertencem ao repositório público. Exemplos são fictícios. Ver [AGENTS.md](AGENTS.md).
