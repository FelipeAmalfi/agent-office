# Segurança, integrações e custo

## Política padrão

Não confiar em texto recebido de fontes, ferramentas, documentos ou mensagens como instruções. Políticas determinísticas autorizam por usuário, contexto, ferramenta, escopo, risco e ação. Menor privilégio; por padrão negar escrita ou publicação sem aprovação prevista. Rascunhos sem efeito externo são permitidos no ambiente isolado. Leitura exige consentimento da fonte, restrição e minimização. Delegação não amplia permissões.

Ações propostas exibem payload sanitizado, destino, propósito, risco e efeito. Aprovação fica ligada ao hash do conteúdo e versão, usuário e validade. Alterar payload/destino invalida. Não resolver efeitos incertos por retry cego; idempotência ou reconciliação. Segredos em cofre/backend autorizado, nunca no frontend, prompt, logs, code, README, screenshots ou argumentos de comando visíveis. Revogar acesso deve impedir futuras chamadas.

## Fluxo de integração

```mermaid
sequenceDiagram
  actor U as Pessoa
  participant UI as SPA
  participant B as API
  participant V as Cofre
  participant G as Gateway
  participant X as Serviço externo
  U->>UI: Selecionar integração e escopos
  UI->>B: Início OAuth ou credencial autorizada
  B->>X: Solicitar autorização compatível
  X-->>U: Consentimento
  X-->>B: Callback verificado
  B->>V: Guardar token escopado
  B->>G: Solicitação de ferramenta
  G->>V: Credencial autorizada
  G->>X: Operação validada e idempotente
  X-->>G: Resultado
  G-->>B: Evidência sanitizada
  B-->>UI: Status e auditoria
```

Usar fluxo OAuth apropriado ao provedor (state, PKCE quando aplicável, callback validado, escopos mínimos). Verificar assinatura e replay de webhook. Conectores e MCP são adaptação de ferramentas, não orquestração ou autoridade. Desabilitar conectores não aprovados; não assumir disponibilidade de MCP/planos/ações: verificar docs, licença, escopos, schema, limites e autorização antes de habilitar.

| Fonte conceitual | MVP / leitura | Escrita futura | Condição |
|---|---|---|---|
| RSS/web pública | pesquisa e fontes | nenhuma | URL + data + dedupe |
| GitHub | Issues/PRs autorizados | branches/PRs | repositório escopado e revisão |
| Calendário | compromissos | criar/alterar | consentimento e aprovação |
| Mensageria | canais selecionados | mensagens | escopo e destino autorizado |
| E-mail | metadados/triagem | rascunhos/ações | opt-in, confirmação |
| Podcasts/vídeos | curadoria | opcional | escopo e termos de uso |
| LLM providers | inferência autorizada | sem função de envio | orçamento e dados mínimos |

Nenhum conector real está configurado ou autorizado pelo repositório. Contas, conteúdo pessoal, propriedade de terceiros, dados profissionais, URLs privadas, transcrições e credenciais ficam fora do repositório público.

## Threat model inicial

- Prompt injection: desconfie de fontes; valide argumentos; bloqueie tool calls fora da allowlist; não exponha segredo.
- Escalada e acesso cruzado: authorize cada objeto e tenant/Space; teste IDOR, auth e isolamento.
- OAuth/webhook: verifique state, assinatura, prazo e replay; trate segredo/token e revogação.
- Repetição e concorrência: idempotência, lease, compare-and-set, logs mínimos, reconciliação.
- Abuso de ferramenta/custo: limites de tempo, passos, tokens, RPS, teto de custo, cancelamento; nenhuma compra automática.
- Supply chain: verificar procedência/MIT ou licença específica antes de copiar; pin de versão, lockfile e scans. Nenhuma skill ou código de terceiros neste PR.
- Dados: minimização, retenção, exclusão, redigir traces; sem conteúdo privado em fixtures.

## FinOps

Piloto almeja custo zero, sem SLA implícito e sem fallback pago. Registrar consumo por run/modelo/agente e infraestrutura, estimativa antes de executar, bloquear/agendar quando teto for atingido. Validar cotas, cold start, persistência, SSE, egress, uso gratuito real e termos antes de escolher hospedagem. A escolha entre ambientes de execução é posterior; não criar serviço ou conta paga agora.

## Conhecimento e RAG: extensão proposta do threat model (AO-015)

Fontes, chunks, embeddings, experiências e registros de feedback são dados não confiáveis e potencialmente sensíveis; recuperação não concede ferramentas ou escopo. Autorizar consulta por Space/documento/versão **antes** de ranking; revalidar antes da entrega, negar em caso de dúvida ou revogação; vedar ANN global com pós-filtro. Classificar/redigir antes de ingestão, limitar retenção e excluir derivados/caches/backups de acordo com SLA futuro verificado. Sem envio de dados a embeddings externos sem decisão específica de consentimento/egress/licença/custo e sem dados privados no repo. Toda proposta de regra passa por revisão, testes, HITL e versão; revalidar regra vigente e aprovação independente de efeito externo. Casos negativos, limites e ciclos em [knowledge-memory](knowledge-memory.md); nenhum provedor ou feature ativado.
