# ADR-0001 — Aplicações e ciclos de deploy separados

**Status:** proposta para revisão humana.

## Contexto

Cloud e ambiente local podem implementar em paralelo. Acoplamento por código compartilhado ou manifesto único dificulta independência e aumenta risco de conflitos.

## Decisão proposta

Backend Python/FastAPI como app autônomo; frontend React/TypeScript/Vite como app estático autônomo. Uma fronteira por HTTP/OpenAPI e SSE. Contrato versionado em `contracts/`. Cada app com manifesto, lockfile, dependências, testes, pipeline e ambiente próprios. Proibir imports cruzados. O monorepo facilita specs/PRs, não implica dependência de build/runtime. Nenhum manifesto/pipeline executável será criado antes da aprovação e preparação do ambiente. Ciclo Git Flow em [docs/git-flow.md](../git-flow.md): integração em develop, releases em main, PRs separados por app e contrato versionado.

## Consequências

Interfaces e versão exigem revisão coordenada; cliente e mocks gerados do contrato permitem progresso isolado. Cada app pode ser publicado separadamente quando aprovado. Uma quebra de contrato exige ADR, compatibilidade ou migração explícita. Mais dois pipelines, menor acoplamento. CORS/autorização e comportamento SSE verificáveis.

## Alternativas

- Full-stack Node com backend no framework frontend: não aproveita preferência por Python e acopla ciclo de execução e UI.
- Repositórios separados: isolamento ainda maior, porém coordenação inicial de versionamento e specs mais trabalhosa.
- Monorepo com imports compartilhados: rejeitado por fronteiras acopladas.

Reavaliar se escala ou equipe exigir. Não implica autorização de instalação, hospedagem, compra, push direto em main/develop, merge ou deploy.


A separação permanece; [ADR-0018](0018-hexagonal-ddd-clean-code.md) complementa arquitetura interna, DDD, Clean Code e critérios de revisão. Não altera contrato/deploy decididos nem afirma implementação plena das fronteiras.

A [ADR-0020](0020-design-system-workspace.md) propõe a exceção restrita de orquestração npm para frontend e design-system, sem unir aplicações ou locks Python/JS. Backend continua autônomo e não importa o design system.
