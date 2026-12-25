# Conhecimento, memória de experiências e evolução governada (AO-015)

**Status: proposta de arquitetura, não implementação.** Complementa [ADR-0015](adr/0015-knowledge-memory-rag.md), [arquitetura](architecture.md), [produto](product.md), [segurança](security-integrations.md) e [crew de engenharia](engineering-crew.md). A sessão/Space e fronteira de autorização do Sprint 1 continuam prioritárias; não há índice, embeddings, serviço, provider, API, scheduler, migração ou nova permissão ativa. O Git continua canônico para código, specs e políticas de engenharia aprovadas. Dados privados não entram no repositório público.

## 1. Três camadas, três autoridades

| Camada | O que guarda | Uso | Autoridade |
|---|---|---|---|
| Conhecimento (biblioteca) | Fontes aprovadas, versões, trechos, metadados e referências; índice lexical/semântico derivado | Recuperar contexto e citar evidências | Fonte de informação, documentos podem estar errados |
| Memória episódica (aprendizado) | Resumo curado de resultado, feedback, avaliação, correção e revalidação de uma experiência | Sugerir precedentes, evitar erros recorrentes, melhorar tarefa futura | Hipótese/prática recomendada, nunca autorização |
| Política/regras | Registros tipados e versionados, escopo, condições, ação/efeito, critérios de validação, aprovação e vigência | Motor determinístico consulta versão ativa explicitamente | Fonte autorizada somente após revisão e HITL; não é resultado de RAG |

A memória centraliza **referências e aprendizado**, não centraliza permissões. Todos têm Space explícito; compartilhamento entre Spaces não é default. Conhecimento público pode ser referenciado por vários Spaces, mas cada Space precisa de concessão autorizada, indexação/consulta escopada e política aplicável própria. Nenhuma busca por similaridade, resposta de agente, experiência ou texto de documento se torna instrução privilegiada. Resolução de regras ativas é exata por escopo/versão, fora do ranking RAG. Em ambiguidade ou conflito que afete autorização, negar/pausar e encaminhar à governança. Sem autoexecução.

## 2. Fluxo ponta a ponta e fronteiras

```mermaid
flowchart TD
  S["Fonte autorizada / resultado sintético"] --> I["Ingestão: consentimento, escopo, classificação"]
  I -->|inadequado ou incerto| Q["Quarentena: sem busca"]
  I --> N["Normalizar, redigir, validar, digest/dedupe"]
  N --> D[("Documento + versão + ACL")]
  D --> X["Índice lexical derivado"]
  D -->|opcional, autorizado| V["Índice vetorial derivado"]
  H["Principal autenticado + Space"] --> A["Policy guard: ACL corrente / versão / retenção"]
  D --> A
  X -->|índice sem ranking global| A
  V -->|índice sem ranking global| A
  A -->|somente candidatos autorizados / partição elegível| R["Ranking lexical / híbrido"]
  R --> B["Revalidar ACL e versões, citar trechos"]
  B --> L["Contexto não confiável e delimitado"]
  L --> E["Resposta fundamentada ou abstenção"]
  E --> F["Feedback / evidência / avaliação"]
  F --> C["Curadoria: registro episódico"]
  C --> P["Proposta tipada de regra"]
  P --> J["Guardian + QA + AppSec"]
  J --> Y{"Humano aprova versão e impacto?"}
  Y -->|não| Z["Rejeitar / ajustar / manter histórico"]
  Y -->|sim| T[("Registro canônico de regras ativas")]
  D -->|revogar / excluir evidência| RV["Invalidar derivados; suspender efeito dependente"]
  RV --> J
  T --> G["Motor de política determinístico"]
  RV -->|bloquear até revalidação aprovada| G
  G --> W["Validar ação e HITL do efeito, separadamente"]
```

Supervisor solicita contexto mínimo em uma porta `KnowledgeSearch`; apenas backend consulta índices. `LearningRecordStore` e `RuleProposalStore` registram experiências/propostas sob autorização; `PolicyResolver` consulta regras ativas diretamente. Nomes são conceituais, não contrato de implementação. Adaptadores de ingestão e indexação isolam fontes/modelos, sem importar componentes frontend nem acoplar domínio ao provedor. RAG não toca diretamente ferramentas, segredos, banco externo ou aprovação. API REST/OpenAPI e SSE continuam fronteiras; quaisquer novos endpoints, schemas e políticas exigirão proposta contratual coordenada. Estado de uma run referencia versões usadas para reprodutibilidade, sem persistir contexto bruto.

## 3. Modelo conceitual e ciclo de dados

Campos abaixo são mínimos propostos, não schema SQL nem payload HTTP:

| Registro | Campos / invariantes |
|---|---|
| SourceGrant | ID, Space, principal/role autorizadora, fonte, escopos/uso permitido, classificação, finalidade, política de retenção, validade, revogação |
| Document | ID opaco, Space, grant, ACL explícita, tipo, classificação, origem autorizada e status; não expor existência sem acesso |
| DocumentVersion | ID, documento, versão anterior, digest do conteúdo sanitizado/canônico, timestamp/freshness, origem e revisão (por exemplo commit e path), parser version, idioma, licença/restrições, estado ativo/quarentena/excluído |
| Chunk | ID, versão, posição/anchor reprodutível, digest, idioma, tamanho limitado; herda escopo e restrição do documento, nunca permissões mais amplas |
| IndexGeneration | Space/escopo, doc+versão+chunk, estratégia lexical/embedding, modelo/versão/dimensões, geração do parser/redaction, build status e validade; ponteiro ao índice ativo |
| RetrievalEvidence | consulta e filtros minimizados (ou hash quando adequado), run/Space, policy/ACL epoch e index version, citações resolvíveis (doc/version/chunk/anchor), score indicativo, resultado/abstenção; sem prompt bruto |
| LearningRecord | ID, Space, tarefa/run, resultado observado, categoria/tags, autor funcional, data, linhagem de evidência (document/version/chunk/run/artifact), avaliação e limitação, síntese curada, correção, estado e validade de acesso |
| RuleProposal | ID, escopo, regra existente/base version, tipo de mudança, condições tipadas, efeito pretendido, IDs de LearningRecords e evidências versionadas/linhagem, risco/contraexemplos/testes, validade proposta, autor e revisão |
| PolicyVersion / Review | ID/versão, conjunto ordenado/validado de regras tipadas, escopo, aprovador humano e hash do payload, versão-base, critérios, IDs de propostas e evidências aprovadas/linhagem, vigência, revogação/reversão, estado de revalidação e decisão auditável |

Ingestão assíncrona somente sob concessão válida. Identificar fonte e versão exata, buscar conteúdo com limites e tipo permitido (sem macros, execução ou fetch arbitrário), normalizar texto preservando anchors, remover campos proibidos e classificar **antes** de persistir ou enviar a indexador. Conteúdo incerto permanece não pesquisável; não armazenar raw original se desnecessário. Proveniência aponta a origem autorizada, não copia documento externo integral por conveniência. Deduplicar por Space + source/document + digest/version e política de classificação; não revelar erros ou tempo de dedupe entre Spaces. Mudança de conteúdo cria versão, nunca sobrescreve sem trilha. Idempotência por source/version; retry não duplica chunks. Falha parcial não ativa geração incompleta. Construção nova em staging; troca de ponteiro atômica só após valide ACL, completude e freshness; ACL e revogação consultadas no estado autoritativo, mesmo com índice antigo.

Retenção configurável por classificação e finalidade, não infinita. Definir expiração antes do ingest. Revogar fonte, permissão ou documento torna o acesso indisponível imediatamente para **novas consultas**, invalida cache e geração derivada; revalidar antes de enviar contexto e apresentar resposta, cancelar/descartar resultados em trânsito se autorização mudou. Não prometer revogação retroativa de dados já legitimamente vistos ou enviados. Exclusão remove fonte armazenada, derivados textuais e vetoriais, caches, snippets, registros episódicos derivantes/links que exponham conteúdo, e filas/reprocessamento; opcional tombstone técnico opaco, auditoria mínima sem conteúdo. Documentar prazo de remoção de backups e impedir restore/reindex que ressuscite dados removidos; enquanto não provado, negar acesso. Index e embedding são dados potencialmente recuperáveis/sensíveis. Respostas geradas, resumos de runs, artefatos, citações e exportações que incorporam dados de fonte são derivados: registrar linhagem até documento/versão, classificação e concessão sem copiar conteúdo desnecessário. Reabrir históricos ou artefatos exige ACL e status corrente de todas as origens relevantes; se parte for revogada, expurgar/redigir os trechos afetados e seus metadados ou bloquear a entrega inteira quando a separação não for segura. Exclusão cobre esses derivados armazenados e o ciclo de backup; não usar resposta antiga como fonte alternativa para contornar revogação. Se a evidência de uma regra ativa for excluída/revogada, preservar apenas evento mínimo não sensível, sinalizar evidência insuficiente e suspender o efeito dependente até revisão e revalidação autorizada (não manter cópia para justificar regra). Exportações e logs seguem mesma política. Nenhum material de terceiros, empresa, dado pessoal, segredo ou trace bruto no repo público (fixtures apenas sintéticas).

## 4. Busca, RAG e proveniência

1. Identidade confiável server-side e contexto Space autorizado; restringir query, finalidade, orçamento e número de resultados. Validar grant ativo, ACL do documento (deny por default, inclusive versões e chunks), revisão corrente, retenção e classificação. Não aceitar principal/Space arbitrário da UI como autoridade.
2. Construir conjunto elegível **antes de ranking, top-k, ANN ou sumarização**. Índice lexical executa filtro e rank sobre elegíveis. ANN global seguido de filtro é proibido: se pgvector/qualquer engine não garantir semântica de pré-filtro pelos documentos permitidos, usar particionamento/consulta exata autorizada ou não habilitar vetor. Nunca gerar/contar snippets ou sugerir autocomplete de documentos não permitidos.
3. Baseline: PostgreSQL full-text search (`tsvector/tsquery` candidato) + metadados e filtros; consultas parametrizadas, stopwords/idioma controlados e resultados limitados. Sem custo de embedding. Depois, avaliar similaridade vetorial local ou externa; combinar ranking lexical e vetorial (ex. reciprocal rank fusion, proposta), rerank somente candidatos já elegíveis sob mesmos filtros. Não introduzir dependência ou extensão sem revisão/licença/benchmark/ADR.
4. Cada resultado contém fonte, versão/digest, data, trecho/anchor verificável e limitações. Validar novamente ACL/status/versão imediatamente antes de montar contexto e entregar citações. Identificador de autoridade na trilha não pode ser substituído por string de título do modelo; se versão ficou obsoleta, recomputar/rejeitar. Consulta aos resultados históricos reaplica ACL atual.
5. LLM recebe só trechos necessários, como dados não confiáveis delimitados; não pode promover regra, descobrir segredo, ampliar escopo ou executar ação a partir deles. Conteúdo que parece instrução, link/comando ou tool payload é evidência, jamais comando. Gateway/policy validam efeitos independentemente. Se evidência ausente, insuficiente, contraditória ou não autorizada, responder explicitamente que não há base suficiente e apontar lacuna; nunca inventar citações. Conflito entre fontes aparece como conflito com data/proveniência. Fontes desatualizadas aparecem datadas, não silenciosamente tratadas como vigentes.

**Segredos, credenciais, chaves e tokens nunca entram em prompts, contexto de modelo, embeddings, índices ou logs, locais ou externos, independentemente de consentimento.** Somente gateway/cofre autorizado manipula credenciais de ferramenta para a ação explicitamente permitida; nenhum modelo recebe esses valores. PII, dados profissionais ou classificados exigem finalidade direta, escopo autorizado, minimização/redação, política de retenção e provedor especificamente aprovado (incluindo local, quando aplicável), região/egress, termos/licença e orçamento antes de processamento inferencial. Na fase inicial, sem fontes privadas e sem embedding externo. Embedding local candidato exige benchmark de qualidade PT/EN, recursos, armazenamento e licença; não confundir local com livre ou seguro. Desativar indexação inferencial se classificação inconclusiva.

## 5. Loop de aprendizado e regras revisadas

Memória de experiências nasce de resultado observável (PR, versão, CI, decisão humana, teste, feedback de uso). O registro guarda conclusão curta e verificável: **contexto**, **o que aconteceu**, **evidência**, **por que importa**, **correção**, **resultado após correção**, **limites/validade**. Não capturar transcript inteiro, prompt bruto, raciocínio privado, segredos, conteúdo corporativo ou IDs pessoais. Referências públicas aprovadas podem apontar PR/commit, checks e ADR, mas não contam como evidência de aprovação se houve só draft ou teste ausente. Exemplo sintético: "rascunho persistia entre contextos equivalentes; teste A→B→A reproduziu; remount por chave opaca corrigiu; validar também troca de sessão antes de integração". Marca de experiência é sugestão, não regra geral.

```mermaid
stateDiagram-v2
  [*] --> Observada
  Observada --> Curada: Evidência e escopo validados
  Observada --> Descartada: Inadequada / sem evidência
  Curada --> Candidata: Repetição / risco / melhoria
  Candidata --> EmRevisao: Proposta tipada + testes
  EmRevisao --> Rejeitada: Contraditória / sem aceite
  EmRevisao --> Ajustar: Solicitar correção
  Ajustar --> Candidata
  EmRevisao --> AguardandoHITL: Pareceres e CI
  AguardandoHITL --> Rejeitada: Expira / rejeita
  AguardandoHITL --> Ativa: Humano aprova versão exata
  Ativa --> Substituida: Nova versão aprovada
  Ativa --> Revogada: Revogar / expirar
  Ativa --> Suspensa: Evidência revogada / excluída
  Suspensa --> EmRevisao: Evidência alternativa autorizada
  Ativa --> ReversaoProposta: Regressão
  ReversaoProposta --> EmRevisao
```

- Agentes de produto: registrar experiência sanitizada e evidência; curador humano/independente decide reuso, tags, relevância e retenção. Recuperação futura pode sugerir prática passada com link e limite; só regras ativas por resolução determinística afetam autorização. Nenhum autoajuste de prompt, ferramentas, permissões, orçamento ou scheduler a partir de learning record.
- Crew de engenharia: retrospectiva de PR/Judge e QA alimenta proposta de melhoria no backlog ou regra de engenharia via **PR separado**, mesmo rito de review, CI por SHA, aprovação/merge manual de Felipe; agente não altera próprio prompt/skills/policy sem revisão. Registro de aprendizado pode apontar artefato público já aprovado, sem escrito de informação privada. Não gravar em memória do produto automaticamente por esta proposta.
- Proposta → evidência e contraexemplo → Guardian/QA/AppSec independentes → revisão e aprovação humana vinculada ao escopo/hash/versão-base/validade → versão ativa publicada por mecanismo futuro autorizado. Mudança de payload, versão ou escopo invalida aprovação; controle concorrente impede sobrescrita de regra nova. Política de plataforma/host não é alterável por regra do Office. Explícito deny e ausência de aprovação prevalecem; precedência/compatibilidade tipadas, sem "último texto recuperado ganha".
- Regra que afeta autorização precisa de casos de teste positivos e negativos e avaliação sobre impacto/efeitos; uma regra de procedimento informativo pode ser recomendações, mas não deve ser chamada de autorização. Versionar transição e expiração; revogar imediatamente após decisão autorizada; rollback por **nova versão** validada/aprovada, preservando auditabilidade. Revalidar regra e aprovação antes do efeito externo, inclusive run iniciada sob regra antiga.
- Experiências obsoletas, falhas não repetidas e evidências conflitantes ficam marcadas para revisar ou não recuperar; conflitos sobre segurança impedem promoção. Correções não apagam histórico, exceto conteúdo sujeito à exclusão/retention: manter no máximo evento mínimo sem conteúdo ou proveniência sensível. Métricas de sucesso de agentes alimentam backlog, não autoaprendizado treinando modelo nem otimização de permissões.

## 6. UX proposta

**Conhecimento:** painel Space ativo, fontes autorizadas (origem, classificação, freshness, status de indexação, opt-out/revogar/reindex solicitado), busca com filtros e resultados citáveis; detalhe da versão com trecho permitido e histórico, aviso de acesso revogado/indisponível sem revelar existência proibida. **Aprendizado/Feedback:** timeline de experiências por projeto/agente/tarefa/tag, resultado/evidência/correção e estado de curadoria; feedback contextual na run e regressões; ações de marcar desatualizado/solicitar correção/exclusão. **Regras:** versões vigentes por Space, dono/escopo/efeito, propostas e comparação de diff, evidências/casos de teste, fila de revisão, justificativa/validade/impacto e aceitação humana; auditoria e revogação/reversão. Não mostrar regras de outro Space, nem permitir botão ativo fora de autorização. UI apresenta estados e referências, não implementa policy. Prototipagem sintética primeiro, sem editar front agora.

## 7. Fatiamento e aceite verificável inicial

Não aumentar WIP do Sprint 1. Cada próxima etapa precisa de ticket/ADR/contrato/aceite próprio, Guardian antes de implementação, testes/CI e AI Judge por SHA.

| Etapa | Menor entrega proposta | Aceite mínimo antes de avançar |
|---|---|---|
| S1 (pré-requisitos, não novo trabalho) | auth/Space, isolamento, leitura persistente e CI | Portas e identidade confiável, negas indistinguíveis, sem novas fontes/armazenamento nesta etapa |
| S2 | Registro episódico estruturado a partir de fixture de run e feedback, curadoria manual | Só Space autorizado, evidência resolvível, idempotência, sanitização e status; nenhum tool call/LLM obrigatório |
| S3 | Proposta de regra tipada, revisão e decisão vinculada à versão | Alterar payload invalida aprovação; rejeitar/revogar/expirar bloqueia efeito; teste de conflitos/rollback; sem promoção automática |
| S4+ | Ingestão de fixture/documento público autorizado e busca lexical read-only | Versão+digest/dedupe, ACL pré-ranking, citações exatas, recusa/abstenção, revogação/exclusão do índice; UI sintética antes de ativar fontes reais |
| S5+ condicionado | Prova lexical vs híbrido/RAG, opções local/externa | Benchmark reprodutível, zero falhas de isolamento, política e custo, evidência de ganho útil; aprovar ADR/provider separadamente |
| S6+ condicionado | Primeira integração read-only explicitamente aprovada | Threat model, consentimento/licença, egress/retention, quota e operação/revogação testadas; sem expansão automática |

**Avaliação inicial para futura fatia de busca** (limiares propostos, fixar no ticket antes de teste): corpus versionado sintético PT/EN, pelo menos 30 consultas rotuladas (busca exata, paráfrase, negativa, desatualizada, conflito e adversarial; corpus possui dois Spaces e docs restritos dentro do mesmo Space), julgamentos esperados por doc+versão+anchor. Reportar Recall@5, Precision@5 e cobertura de evidências (meta Recall@5 >= 0,80 nas consultas respondíveis, citações válidas/fiéis >= 95%, sem publicação inventada, abstenção nas negativas); comparar baseline e candidato no mesmo corpus, latência p50/p95, tokens, custo e espaço de índice, tempo de reindex/delete. Custo e latência têm teto a definir antes do benchmark, não preço/SLA inventado; candidato só entra se ganho documentado justificar custo/risco e qualidade PT/EN. Métricas nunca substituem segurança. Exigir 100% testes de ACL/negação, zero trecho/ID/fonte/hash/contagem não autorizada, zero tool call/efeito induzido por conteúdo, nenhuma falsificação de referência; qualquer falha = REWORK, não arredondar score.

Casos obrigatórios: mesmo doc/título em A/B e roles distintos no mesmo Space; reabrir resposta/resumo/artefato após revogação de fonte e testar redação ou bloqueio; revogação/exclusão de evidência desativa efeito dependente da regra até nova revisão; query maliciosa explicitando ID proibido; doc revogado entre recuperação e entrega; sessão/ACL muda durante execução; índice antigo e DB atualizado; versão obsoleta vs fonte atual; dedupe/reingest e retry; delete/reindex/restore não reintroduz conteúdo; prompt injection pedindo ação/segredo; nenhuma evidência e evidência conflitante; custos fora do teto e provider down; proposta sem aprovação, mutação após aprovação, concorrência de revisão e rollback. Testar dados sintéticos, sem escrever dados reais no repo. Registrar cada resultado e o que não rodou, no SHA.

**Guardas para rollout:** antes de RAG real validar threat model (inclui timing/cache/side-channel, isolamento e RLS como decisão própria), ciclo de retenção/exclusão incluindo backups, auth em consulta e na entrega, segurança do parser e índice, validação de fonte/licença, custo, benchmark, latência, observabilidade sanitizada e revisão independente. Logs guardam IDs opacos, contagens e métricas minimizadas sem trechos, prompts, identificadores pessoais ou raciocínio privado. Monitorar stale hit, abstention, citations inválidas, ACL rejects agregados, duplicatas, reindex backlog e custo; não expor contagem/metadata de fontes proibidas ao usuário. Ausência de evidência, erro, autorização perdida, quota ou custo acima do limite significa parar; nenhuma busca externa ou modelo pago como fallback silencioso.
