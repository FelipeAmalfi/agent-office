# Agent Office

Escritório de agentes de IA com colaboração visual, automações e desenvolvimento orientado a especificações. Nesta fase, o repositório contém somente planejamento público, contratos de proposta e regras de contribuição. **Nenhum serviço está implantado.**

## Mapa

- [Plano de produto e escopo](docs/product.md)
- [Arquitetura e diagramas](docs/architecture.md)
- [Whiteboard e SDD](docs/whiteboard-sdd.md)
- [Squads e colaboração entre ambientes](docs/delivery.md)
- [Backlog e sprints](docs/backlog.md)
- [Segurança, integrações e custos](docs/security-integrations.md)
- [Qualidade e feedback dogfood](docs/quality.md)
- [ADR-0001: separação de aplicações](docs/adr/0001-separate-applications.md)
- [Contrato OpenAPI experimental](contracts/openapi.yaml)
- [Backend](backend/README.md) e [Frontend](frontend/README.md)
- [Protótipo visual (53 telas)](docs/prototype/atlas-azul.html): baixe o HTML e abra localmente.
- [Kit de desenvolvimento compartilhado](tools/devkit/README.md): 18 skills, versões fixadas e configuração MCP.

## Limites

As aplicações são independentes. A integração é HTTP/OpenAPI e eventos SSE; não há imports de código entre elas. Manifests, ambientes, builds, testes e pipelines de frontend e backend serão separados em mudança futura. Nenhuma dependência deve ser instalada ou infraestrutura provisionada a partir deste plano sem revisão.

## Contribuir

Trabalhe em branch de tarefa própria, referencie a spec e abra PR draft. Não altere `main` diretamente. Merge somente com revisão humana, evidências de teste e critérios de aceite. Dados reais privados, segredos e materiais proprietários não pertencem ao repositório público. Exemplos são fictícios. Ver [AGENTS.md](AGENTS.md).
