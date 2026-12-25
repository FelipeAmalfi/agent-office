# ADR-0015 — Conhecimento centralizado, memória de experiências e RAG governado

**Status:** proposta AO-015, EO-13/EO-14/EO-15. Não autoriza implementação, dependência, envio de dados, integração, provedor, gasto ou provisionamento. Complementa [ADR-0001](0001-separate-applications.md), [ADR-0002](0002-authentication-boundary.md) e [ADR-0003](0003-postgres-read-boundary.md); nenhum contrato ou código alterado.

## Contexto

O Office deve recuperar fontes com evidência, aprender com resultados e evitar repetir erros, sem transformar informação recuperada em autoridade. Experiências, fontes e regras têm ciclos de vida distintos. O Sprint 1 está concentrado em autenticação/Space e autorização; não introduzir vetor, serviço ou novo runtime nessa fase.

## Decisão proposta

Três registros lógicos separados dentro do monólito modular: (1) biblioteca de fontes versionadas e índices derivados; (2) memória episódica curada e minimizada com evidências; (3) registro de propostas e políticas determinísticas versionadas, aprovadas e revogáveis. ACL por Space e documento exigida no backend antes de qualquer ranking/top-k e revalidada antes de uso/entrega. Regras vigentes consultadas por versão/escopo exatos, fora do RAG. Documento, episódio, prompt e score de similaridade não concedem autoridade. Nenhuma autoalteração de policy ou habilidades; mudanças passam por evidência, reviewer independente e HITL. Rollback é nova versão, não sobrescrita de histórico.

Escolher primeiro busca lexical read-only no PostgreSQL existente **quando** identidade/ACL, contrato, ingestão/retention e avaliação estiverem prontos. Porta interna separa domínio de mecanismo de busca e embedding. Busca híbrida com pgvector é candidata, não dependência decidida. Nenhuma consulta ANN global com filtro posterior. Se mecanismo não garantir ranking sobre candidatos autorizados, manter busca lexical/exata/particionada. Indexação de fontes privadas, envio a provider, treinamento, storage externo e pagamento ficam fora do escopo. Critérios, UX, fluxos e segurança detalhados em [knowledge-memory.md](../knowledge-memory.md).

## Alternativas e matriz de decisão

| Alternativa | Qualidade e flexibilidade | Isolamento, retenção e operação | Custo e decisão |
|---|---|---|---|
| PostgreSQL lexical + filtros (baseline) | Bom para termos, IDs, specs e busca exata; avaliar PT/EN e paráfrase | ACL pré-ranking e transação; sem novo índice externo; planejar atualização, delete e restore | Baixo custo incremental esperado, **candidato inicial**, medir recursos e latência |
| Híbrido PostgreSQL lexical + pgvector, embeddings locais | Potencial ganho semântico; benchmark de recall/precision/citações | Requer extensão/versão/licença, modelo local e CPU/RAM/storage; validar pré-filtro/particionamento, delete/reindex | Sem preço de API, não custo zero garantido; avaliar depois de baseline |
| Híbrido com embedding externo | Potencial ganho/serviço gerido; qualidade/latência a medir | Egress/retention, classificação, autoridade e revogação mais complexos; nenhum dado restrito sem aprovação específica | Custo unitário, quota e contrato variáveis; **não aprovado** |
| Vector DB/serviço separado | Escala especializada se métricas justificarem | Duplica ACL/ciclo de exclusão, backups, autenticação, sincronização/consistência | Mais infra/egress/operação; não necessário no piloto |
| Prompt/log bruto ou aprendizado automático sem curadoria | Recall não controlado, ruído e instruções adversariais | Alto risco de PII, segregação, segredo e política implícita; sem explicabilidade | Rejeitado |

Escolha posterior por benchmark reprodutível com corpus sintético versionado e guardrails negativos; comparar pelo menos lexical e candidato híbrido quando viável, qualidade PT/EN, custo de index/consulta/reindex, latência, evidência/citações, privacidade, licenças e operação. Zero tolerância a retorno cruzado ou autoridade originada da recuperação. Nenhum modelo/provider ou dependência é escolhido até aprovação específica. Nenhuma alegação de disponibilidade, custo ou ganho sem teste.

## Consequências

Mantém fronteiras backend/frontend; contrato OpenAPI/SSE futuro exige proposta coordenada. Índice é projeção reconstruível, não fonte de autorização; status/ACL revogados bloqueiam consultas mesmo se índice antigo. Exclusão alcança chunks, embeddings, caches e backups sob política comprovada. Memória não é exportação de transcripts nem treinamento; referências auditáveis sem raciocínio privado. Requer curadoria, monitoramento de freshness e avaliação antes de habilitar RAG real. Revisões do próprio agente viram sugestões ou tickets/PRs, não mudanças autônomas de governança; regras de engenharia continuam canônicas no Git e aprovadas no mesmo fluxo.

Rollout mínimo: S1 preservado; S2 memória estruturada; S3 proposta de regra e revisão; S4+ ingestão/busca lexical read-only; RAG posterior condicionado a benchmark, risco, custo e aceitação humana. Nenhuma infraestrutura agora.
