# Agent Office

Escritório de agentes de IA com colaboração visual, automações e desenvolvimento orientado a especificações. Nesta fase, o repositório contém somente planejamento público, contratos de proposta e regras de contribuição. **Nenhum serviço está implantado.**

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
- [Contrato OpenAPI experimental](contracts/openapi.yaml)
- [Backend](backend/README.md) e [Frontend](frontend/README.md)
- [Protótipo visual (53 telas)](docs/prototype/atlas-azul.html): baixe o HTML e abra localmente.
- [Kit de desenvolvimento compartilhado](tools/devkit/README.md): 23 fontes de skills no lock (16 upstream e 7 próprias), perfis explícitos, verificação offline e configuração MCP.

## Limites

As aplicações são independentes. A integração é HTTP/OpenAPI e eventos SSE; não há imports de código entre elas. Manifests, ambientes, builds, testes e pipelines de frontend e backend serão separados em mudança futura. Nenhuma dependência deve ser instalada ou infraestrutura provisionada a partir deste plano sem revisão.

## Contribuir

O Git Flow usa `develop` (integração) e `main` (releases). Inicie cada tarefa a partir da `develop` atualizada, em branch própria com ticket, executor e checkout/worktree isolado. Abra PR draft para `develop`. Release e hotfix seguem as rotas específicas em [Git Flow](docs/git-flow.md). Proibido push direto em `main` e `develop`. Merge somente com revisão humana independente, evidências e critérios de aceite; não há autoaprovação. Dados reais privados, segredos e materiais proprietários não pertencem ao repositório público. Exemplos são fictícios. Ver [AGENTS.md](AGENTS.md).
