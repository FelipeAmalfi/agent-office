# AI as a Judge — rubrica de revisão de engenharia (v1)

## Entrada e independência

O executor registra ticket, spec/ADR/contrato, critérios de aceite e IDs/locators de cenário [BDD](behavior-catalog.md), resultados
reais de testes e diff do PR. Um julgador em modelo/sessão independente do
autor analisa a revisão congelada (SHA de head e base). O parecer deve citar
esses SHAs, versão da rubrica, evidências por arquivo/linha, riscos, achados
e ações propostas. O julgador não atua como autor, não aprova a si próprio,
não faz merge nem altera permissões ou políticas do host. Novos commits
invalidam o parecer anterior e exigem reavaliação do diff e testes relevantes.

## Pontuação

| Critério | Peso | O que verificar |
|---|---:|---|
| Arquitetura e dependências | 25 | Hexagonal: dependências para dentro, domínio framework-free, ports/adapters/DTO mapping; DDD: contexto, linguagem, aggregate/VO/invariantes e transações proporcionais à regra; SOLID: SRP/OCP/LSP/ISP/DIP conforme ADR-0018, contratos e testes de substituição quando relevantes; lock e origem |
| Spec e contrato | 20 | Critérios Given/When/Then rastreados a requisito e teste, comportamento, compatibilidade de interfaces, ausência de escopo inventado |
| Segurança | 20 | Menor privilégio, isolamento, validação, ausência de segredos e efeitos externos indevidos |
| Testes e confiabilidade | 20 | Evidência reproduzível por cenário e SHA, positivos/negativos/transições, RED significativo → GREEN/refactor/rerun ou N/A justificado, falhas/invariantes, camada e comportamento no entrypoint real |
| Manutenibilidade | 10 | Clean Code: nomes expressivos, coesão, responsabilidade, tipos/fluxo explícitos e simples, erros seguros e testes legíveis; sem abstração gratuita/métrica arbitrária |
| Observabilidade e custo | 5 | Sinais operacionais adequados, ausência de exposição de dados, limites de uso e custo quando aplicáveis |

Cada critério aplicável recebe nota de 0 a 100 e justificativa verificável.
O resultado é a média ponderada dos critérios aplicáveis. Se um critério
não for aplicável à fatia, registre N/A e justificativa; redistribua o peso
proporcionalmente entre os restantes (divida pela soma dos pesos aplicáveis).
Critério relevante sem evidência não é N/A: marque a lacuna e não simule
aprovação. Um score não substitui análise de severidade. [ADR-0018](adr/0018-hexagonal-ddd-clean-code.md) é obrigatório proporcionalmente ao recorte. Verificar path/linha, negativos/invariantes e exceções ADR aprovadas antes do código. Violação objetiva ou aceite faltante impede PASS; não penalizar CRUD/UI simples por ausência de aggregate artificial nem substituir evidência por preferência cosmética. SOLID: documente path/linha, contrato/teste e risco de cada violação relevante; REWORK, sem forçar interfaces ou abstrações triviais. Enquanto a pausa global de features do ADR-0018 estiver ativa, novo trabalho de feature não atende o aceite. Pesos permanecem iguais.

## Veredito

- **PASS**: score >= 85/100, nenhum achado crítico/alto não resolvido,
  critérios de aceite e testes reais aplicáveis confirmados; não concede merge.
- **REWORK**: lacunas ou achados corrigíveis, score abaixo do limiar,
  ou faltam evidências que o executor pode obter.
- **BLOCKED**: risco, dependência, permissão ou decisão essencial não resolvível,
  validação impossível ou ausência de evidência indispensável.

Classifique achados por severidade (crítico, alto, médio, baixo), descreva impacto,
referência de arquivo/linha, como reproduzir, correção/aceite e risco residual.
Não invente resultados de CI, não ignore um teste falho por uma nota alta, não
atribua score a partir apenas do relato do autor. Testes determinísticos e CI
efetivamente executados prevalecem sobre a avaliação do modelo.

O executor corrige e solicita novo parecer (até três ciclos). Se ainda houver
bloqueio, mantém PR draft e notifica o mantenedor com a decisão necessária.
Sem API paga ou outros custos implícitos. O mantenedor humano distinto do
executor é o aprovador final do PR; nenhuma avaliação de IA equivale a autorização
de merge ou deployment.

## Formato de evidência em cada PR

- Base SHA, head SHA e versão da rubrica.
- Identidade/sessão do julgador independente (rótulo, sem dados privados).
- IDs BDD e locators, Given/When/Then, ambiente e camada; comandos de teste/CI executados, resultados e lacunas. Prova histórica não comprova execução no SHA atual; docs-only justifica N/A executável sem RED fictício.
- Tabela de notas por critério, pesos aplicáveis, N/A com justificativa.
- Achados (severidade, arquivo/linha, risco, evidência e ação).
- Veredito `PASS`, `REWORK` ou `BLOCKED`, ciclo (1–3) e risco residual.
- Aprovação humana pendente separada do veredito.
