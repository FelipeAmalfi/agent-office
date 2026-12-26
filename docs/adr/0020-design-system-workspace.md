# ADR-0020 — Design system independente e workspace JavaScript

**Status:** proposta de implementação revisada pelo Product/Guardian/QA, decisão
humana de merge pendente. AO-020.

## Contexto e decisão

Felipe aprovou um design system autônomo antes de migrar todas as telas. Serão
três módulos irmãos: backend Python, frontend React/Vite, design-system React
de apresentação. O backend e frontend continuam aplicações independentes,
contrato HTTP/OpenAPI, sem imports cruzados, deploy separado. O design system
não importa frontend, domínio, API, router, backend ou aplicação real.

Exceção localizada a ADR-0001: raiz npm exclusivamente coordenadora, privada,
sem scripts/dependências/runtime, workspaces explícitos frontend e
design-system, lock único para a árvore JS. Cada módulo mantém seu próprio
manifesto/configuração e gates. Backend continua uv.lock separado. Os 258
registros externos do lock JS anterior mantêm exatamente versão, URL de
registry e integridade; somente os dois links internos nome/caminho são
aceitos. Nenhum novo pacote externo. O gate preserva registry, pin e hash,
proíbe outros links e raiz executável, valida paridade manifests/lock e
OSV examina o lock raiz. CI mantém permissões/pins e executa DS independente,
frontend completo, integração e backend; nenhuma publicação/deploy.

## Camada visual

Package privado @agent-office/design-system tem entradas públicas finitas
(index, CSS e arquivos estáticos de marca), peer React na mesma versão,
sem dependência de produtos. Não é pacote publicado; fontes TypeScript
compostas pelo Vite do consumidor. Primitivas nativas, componentes
sem autoridade, tokens e temas claros/escuros inspirados em semantic color
roles Material Design 3 (não implementação integral do padrão nem biblioteca
Material). Config explícita e validação fail-closed de roles/hex/contraste;
sem fallback silencioso, estilo apenas ao optar pela ThemeScope. Marca 01
aprovada e nove ícones existentes preservados. Galeria sintética dev-only.

Após merge da fundação, migrar todas as telas em PRs independentes com
paridade visual/funcional, acessibilidade e regressões de autorização/estado.
Somente ao concluir migração a biblioteca é a fonte visual única: tokens,
cores, fontes, espaçamento, controles, badges, iconografia e primitivas
novas entram nela primeiro. Features compõem, possuem lógica de domínio e
usam tokens para layout; exceções localizadas exigem ADR/Guardian e aprovação
humana. Gate atual já rejeita import fora de UI e deep import de consumidor,
mas usos legados ficam intocados até migração. A prova de consumo integral
é tarefa futura, não alegação deste PR.

## Limites

Sem rede/storage/serviço/login/segredo, sem modificar telas, contrato,
backend, estado de negócio, infraestrutura ou custo. Auditoria automática
de contraste é dirigida às combinações conhecidas; não certificação WCAG
ou sandbox contra JavaScript malicioso. Sem novos recursos até migração
e alinhamento arquitetural aprovados. Lock e gates passam por revisão
independente; resultado técnico não autoriza merge.
