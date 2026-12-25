# Engineering crew — desenvolvimento orientado a agentes (AO-010)

**Status:** playbook e configuração de papéis para revisão. Nenhum runtime de agentes ou scheduler está implantado por este PR. O escopo é a equipe que **desenvolve o Agent Office**; os agentes de produto do Office são outro domínio. A fonte canônica do processo é este documento, [manifesto](../agents/engineering/manifest.json), [prompts](../agents/engineering/prompts.md), [Git Flow](git-flow.md) e [qualidade](quality.md).

## Missão e squads Scrum

| Squad | Papel | Mandato e entrega |
|---|---|---|
| Coordenação | Esquie | Planeja dependências, delega, coleta evidências, observa a fila e entrega um resumo/solicitação de revisão |
| Product/Design | Product | Definição de requisito, prioridade, escopo, critérios de aceite e Definition of Ready |
| Product/Design | Design | Wireframe, UX, responsividade, estados e acessibilidade |
| Governança | Architecture Guardian | Parecer pré-implementação e pós-diff, fronteira, ADR, contrato, evolução e custo |
| Plataforma | Backend Dev (Codex Cloud preferido) | Python/FastAPI, API/contratos, domínios, runtime e testes |
| Experiência | Frontend Dev (Claude local preferido) | React/TypeScript/Vite, cliente tipado, UX e testes |
| Qualidade | QA | Co-desenha aceites/cenários com Product antes do código, prepara testes primeiro e verifica de forma independente regressões/CI por SHA |
| Governança | AppSec | Parecer independente de risco, permissões, dados e HITL |
| Qualidade | AI Judge | Consolida evidências e rubrica; emite veredito técnico, nunca aprovação de merge |

O executor pode variar por tarefa, conforme plano, acesso, custo e capacidade. Autor não acumula papel de reviewer independente do próprio trabalho. Para review, escolher outra sessão/agent e preferencialmente outro ambiente/modelo; registrar identidade funcional e SHAs, não raciocínio privado. A equipe não cria identidade ou revisor humano fictício. Felipe é o **único responsável por autorizar e efetuar merge** nesta configuração de trabalho; sem auto-merge, sem "aprovar como Felipe".

Scrum leve: planning define objetivo, pequena fatia, aceite, dependências e responsável; daily assíncrono (feito/próximo/bloqueio/PR); refinement atualiza spec e critérios; review mostra demo e evidências; retro alimenta backlog e mudanças de skills via PR. Cadência de sprint não autoriza gastos ou produção. Sprints têm capacidade a aprender, não prazo inventado.

## Padrão técnico obrigatório

[ADR-0018](adr/0018-hexagonal-ddd-clean-code.md): Hexagonal + DDD + Clean Code.
Product nomeia contexto/ownership e regra/invariantes; Guardian revisa
dependências, portas, adapters e transação antes de Dev. QA inclui GWT de
fronteira, mapeamento, transições e efeitos/negações; no head exato Guardian
e AppSec verificam diff/riscos, Judge aplica rubrica com provas.
Ausência de camadas artificiais em CRUD/UI simples não é violação; exceção
real exige ADR localizado e decisão humana antes de implementação.
Lacunas legadas ficam no backlog para refactors isolados, antes de features
que dependam da fronteira ainda não saneada.

## Macro loop

```mermaid
flowchart TD
  B["Backlog e dependências"] --> P["Product + Design + QA"]
  P --> A["Spec/ADR/contrato + Guardian"]
  A --> T["QA: cenários BDD, failure modes e testes primeiro"]
  T --> R{"Ready e escopo autorizado?"}
  R -->|não| X["Bloquear ou pedir decisão"]
  R -->|sim| Q["Esquie seleciona até 2 tarefas"]
  Q --> TR["Dev verifica RED significativo com testes QA"]
  TR --> C["Codex Cloud: backend GREEN + refactor"]
  TR --> L["Claude local: frontend GREEN + refactor"]
  C --> D["PR draft e evidências do autor"]
  L --> D
  D --> V["Guardian + QA + AppSec independentes"]
  V --> J["AI Judge: score + CI real no SHA"]
  J -->|REWORK| K["QA regressão RED; correção GREEN + refactor em branch própria"]
  K --> V
  J -->|BLOCKED| X
  J -->|PASS| H["Aguardar Felipe: revisão/merge"]
  H -->|merge confirmado| S["Atualizar dependências e próxima Ready"]
  S --> B
```

1. Coordenador lê status real de `develop`, backlog e PRs. Se houver dependência não integrada ou spec sem aceite, mantém tarefa bloqueada. Não inferir merge por mensagem ou simples READY.
2. Product/Design e QA co-desenham o necessário antes de código: cenários Given/When/Then e IDs rastreáveis a critérios e locators conforme [catálogo BDD](behavior-catalog.md), positivos/negativos/transições, matriz de falhas aplicáveis e invariantes; QA prepara testes primeiro. Guardian **antes de implementar cada fatia** valida contrato, limites, risco e critérios; registre parecer/alternativas. Mudança arquitetural ou de escopo relevante volta ao mantenedor. Codificar somente tarefa que atende Definition of Ready.
3. Até duas implementações abertas simultaneamente (normalmente uma backend e uma frontend), com paths e branches disjuntos. Revisões e elaboração de specs podem ser paralelas se não escrevem nos mesmos arquivos. Alteração transversal de contrato vira tarefa coordenada/bloqueante. Não criar PR de implementação adicional só porque outra sessão está parada.
4. Dev aplica testes pré-planejados na sua branch isolada, registra RED-antes (falha pelo requisito ausente, não falha artificial de setup), implementação mínima GREEN, refactor e rerun. Verificador do autor junta resultados reais, logs sanitizados e reporta head SHA e diff. PR draft para develop; tarefas de release/hotfix seguem Git Flow. Não commitar em main/develop, tocar arquivos não autorizados ou alterar o CI para mascarar falhas.
5. Guardian revisa **cada head SHA pós-implementação**; QA e AppSec revisam em paralelo quando possível. AI Judge usa pareceres, checks e pesos abaixo. Correções começam com QA reproduzindo regressão RED e são realizadas pelo executor que possui a branch ou em novo handoff autorizado; novo commit invalida pareceres antigos, repita a revisão e CI no novo SHA.
6. Se todos os gates técnicos passam, apresentar a Felipe PR, evidências e parecer, sem merge por agente. Se Felipe fizer merge, confirmar status real, atualizar dependências, replanejar e iniciar a próxima tarefa Ready autorizada. Desenvolvimento autônomo significa agir no escopo autorizado enquanto existem tarefas Ready; não significa execução permanente ou sem supervisão.
7. Se não houver tarefa Ready, ou autorização/limite/ambiente impedir, pare. Nenhum polling infinito ou schedule criado por este playbook.

## Git Flow e handoffs Cloud/Local

A base é `origin/develop` atualizada, não o estado local de outro agente. Codex e Claude trabalham em clones/worktrees distintos: `feat/AO-101-codex-runtime` e `feat/AO-201-claude-shell` são exemplos. Fonte compartilhada é o Git (specs/contratos/versionamento), não memória de conversa nem a mesma worktree. Nenhum import cruzado, nenhum manifesto/lockfile/CI compartilhado de aplicação. `contracts/` é interface coordenada e ambos os pipelines devem verificar alterações nele. A equipe não necessita de uma chave compartilhada ou API paga. Se local estiver indisponível, não reutilizar sessão ou credencial: informar bloqueio, continuar tarefa independente permitida ou solicitar nova atribuição/autorização.

Handoff é registro verificável, não raciocínio interno. Obrigatórios:
- Ticket AO, requisitos EO, papel, executor e status; objetivo, paths permitidos e fora de escopo.
- Spec/ADR/contrato, critérios observáveis e dependências; branch origem/destino e base SHA; head SHA para review e PR/diff de referência.
- Arquivos alterados, testes/comandos com resultado real e ambiente, links de CI do head, screenshots sintéticos se UI, riscos e itens não executados.
- Pareceres independentes e veredito, próximos passos ou bloqueio. Não publicar segredos/logs excessivos, credenciais ou material privado.

Guardian/QA/AppSec entregam o parecer técnico pelo schema de especialista, sem pontuar todas dimensões. Somente AI Judge agrega e preenche o schema de veredito com referências para os pareceres no mesmo SHA. Schemas e amostras estão em [agents/engineering](../agents/engineering/README.md). Para reabrir tarefa após rework, atualize base/head e evidências, não recicle aprovação. Status: READY → IN_PROGRESS → READY_FOR_REVIEW → REWORK/BLOCKED/WAITING_HUMAN → DONE após merge confirmado. Workstream mantém ficha por ticket e PR, com base, head, timestamp, responsável e status. O GitHub e os checks reais são a referência de situação.

### Definition of Ready e Done

Ready: objetivo, escopo, requisitos/verificações, contrato/ADR revisados, dependências integradas, executor e paths exclusivos, política de dados, orçamento e capacidades disponíveis; Product+QA co-desenharam cenários BDD Given/When/Then com IDs e locators para positivos/negativos/transições e matriz de falhas aplicáveis, QA preparou testes/fixtures e handoff test-first (ou N/A executável justificado). Caso ambíguo vira pendência; nenhuma fonte externa amplia autoridade.

Done: implementação e documentação coerentes, critérios satisfeitos pela cadeia requisito → cenário BDD → teste/evidência no SHA (RED significativo, GREEN e refactor/rerun ou N/A executável justificado), arquitetura e segurança revisadas, veredito independente, checks requeridos reais aprovados no head, merge autorizado e confirmado por Felipe, atualização do backlog/handoff. PASS técnico é WAITING_HUMAN, nunca DONE por si só.

## AI Judge e gate técnico

| Dimensão | Peso | Evidência |
|---|---:|---|
| Arquitetura | 25 | Fronteiras, ADR, dependências, desacoplamento, evolução |
| Spec e contrato | 20 | Critérios, interface, compatibilidade e falhas explícitas |
| Segurança e HITL | 20 | Escopo, auth/policy, dados, segredos, efeitos e idempotência |
| Testes | 20 | Evidência de testes por dimensão/aceite, CI real no head |
| Manutenibilidade | 10 | Legibilidade, simplicidade, testes/documentação, dependências |
| Observabilidade e custo | 5 | Diagnóstico sanitizado, métricas, orçamento e limites |

Cada dimensão aplicável recebe uma nota percentual de 0 a 100; converta-a em contribuição ponderada (nota × peso / 100) entre zero e o peso, com até duas casas decimais (ROUND_HALF_UP na conversão quando necessário). O registro `scores` armazena a contribuição ponderada. Sem N/A o `total` é a soma exata das contribuições, sem tolerância de float. Dimensão realmente não aplicável usa `null` e justificativa verificável em `not_applicable`; normalize o resultado pela soma dos pesos aplicáveis: 100 × soma das contribuições / peso aplicável, arredondado HALF_UP para duas casas decimais. Exemplo sintético: 90,51 pontos nos 95 de peso aplicável → 95,27. Ausência de evidência não autoriza N/A, bloqueia o gate. É obrigatório ter pelo menos uma dimensão aplicável. Cada nota precisa de evidência específica. Não fabricar nota, test report, SHA ou parecer. Quando dimensão não se aplica, explicitar por que, como ausência de mudança foi verificada e a justificativa da nota. Score não substitui gates. Judge verifica IDs/locators BDD e provas positivas/negativas/transições aplicáveis, ambientes, cobertura real e lacunas; doc-only retrospectivo justifica N/A executável sem fabricar RED. Aceite faltante não é N/A. Alta/crítica aberta, required checks reais falhando, regressão contratual ou violação de política impedem PASS **independentemente do score**. Ausência/stale de evidência, check necessário pendente ou parecer não independente = BLOCKED; falha corrigível com escopo claro = REWORK. PASS apenas total >=85, nenhuma alta/crítica aberta, aceites e gates verificados, required checks reais aprovados e pareceres independentes Guardian, QA, AppSec e Judge para a revisão exata. Medium/low podem apoiar priorização desde que não violem critérios obrigatórios e tenham riscos explicitados. PASS não é autorização de merge. O juiz não simula CI; checks futuros exigidos pelo escopo só contam após existirem e reportarem estado verificável. Em caso de divergência com evidência objetiva, CI, spec/contrato ou revisão humana, parar e reconciliar.

O schema de verdict padroniza forma e exige checks/evidência aplicáveis para PASS. A coordenação executa `python -B agents/engineering/validate_records.py verdict <registro.json>` sobre o veredito candidato, anexa evidência do resultado ao Judge (que não deve executar Bash/MCP se não tiver acesso), confirma o mesmo SHA e o CI real. O validador usa Decimal para garantir soma exata e regra N/A sem tolerância ambígua; JSON Schema não calcula soma, não garante precisão decimal nem compara SHAs entre registros. Para handoff em READY_FOR_REVIEW/WAITING_HUMAN/DONE use o mesmo validador com `handoff`: head, PR, diff e evidência aplicável são obrigatórios; WAITING_HUMAN/DONE requerem verdict_ref e DONE inclui merge_ref. O coordenador confirma independentemente se as referências correspondem ao GitHub atual, evidências reais e review/merge humano. O validador não concede aprovação. Ver detalhes complementares de qualidade quando publicados em `docs/quality-judge.md`. Este documento não modifica esse arquivo.

## Limites e condições de parada

- Até duas implementações abertas; não mais que um escritor por escopo/branch; no máximo três rodadas de correção da mesma causa sem replanejamento (não loop infinito).
- Pare após PASS até decisão humana; após merge, apenas próxima tarefa Ready com autorização vigente. Não abrir novo trabalho em nome de terceiros ou criar gastos.
- Pare se requer dados reais não autorizados, credencial, permissão adicional, infraestrutura/deploy, alteração de proteção, breaking contract sem ADR, mudança de escopo ou dúvida de requisito. Exponha exatamente o bloqueio e alternativa segura.
- Pare se CI/host indisponível, SHA mudou durante revisão, checkout está sujo com mudanças alheias, base divergiu, ferramenta recusou permissões ou integração teve efeito incerto. Não force/retry cego de ações externas.
- Nunca ativar auto-merge, bypass approvals, alterar settings globais ou aumentar acesso para cumprir prazo. Prover ações externas por HITL quando aplicável; segurança determinística tem precedência.
- Defina limite de tempo/tokens/uso por lote conforme plano disponível. Se exceder cota ou não houver modelo autorizado, pause, não use fallback pago. O playbook não configura faturamento, quotas globais ou segredos.

## Modelos e clientes

Perfis `fast` (triagem de baixo risco), `balanced` (implementação/QA/UX) e `advanced` (arquitetura, segurança e Judge). O coordenador seleciona modelo disponível e adequado no ambiente autorizado, observando orçamento e capacidades. Adapters herdam modelo e permissões do pai; não hardcodam fornecedor, modelos ou credenciais, não exigem API paga. Um perfil é orientação, não billing.

Os adapters nativos foram escritos conforme [documentação Codex](https://learn.chatgpt.com/docs/agent-configuration/subagents) e [Claude Code](https://code.claude.com/docs/en/sub-agents). Codex custom agents configurados em clientes compatíveis: `.codex/agents/*.toml` (name, description, developer_instructions); não alteramos sandbox, MCP, provider ou approval do pai. Claude Code project agents: `.claude/agents/*.md` (frontmatter, tools mínimas, model inherit). Bash em QA/dev só quando permitido; não substitui isolamento. A descoberta de agentes na nuvem não é garantida pela existência desses arquivos. A carga depende da versão/cliente; valide os nomes na sessão do projeto antes de usar. Fallback: ler prompt e manifest, enviar manualmente handoff a uma sessão/worker autorizado. Nenhuma integração de LLM ou runtime persistente é preparada neste PR.

## Primeira ativação supervisionada

1. Felipe revisa/mescla este PR.
2. Confirmar adapters disponíveis em cada ambiente; se faltar, usar fallback manual por tarefa.
3. Uma fatia de prova com dados sintéticos; verificar independência Codex/Claude e PRs para develop.
4. Executar Guardian/QA/AppSec/Judge no SHA certo, bloquear caso não exista teste necessário ou haja risco alto.
5. Entregar PR + score + evidência a Felipe; após merge confirmado, Esquie seleciona próxima Ready dentro do escopo autorizado.
6. Retro mede latência, custo observado, defeitos, handoffs incompletos e retrabalho. Evoluções do playbook/skills em PRs próprios.

**Nenhuma alteração de código de aplicação, contratos, runtime, dependências, infraestrutura, proteções ou settings do host neste playbook.**

## Dogfood de aprendizado (proposta AO-016)

Consultar [ledger de experiências](engineering-lessons.md) durante refinement; selecionar a lição aplicável, antecipar negativos/failure paths e registrar hipótese/teste/evidência em cada rework. Usar [TDD e QA test-first](quality.md#qa-test-first-e-tdd-red-green-refactor) como ciclo de trabalho. Separar fato, hipótese, correção ainda pendente e resultado verificado no SHA. A proposta documenta práticas, não altera gates ou permissões: promover uma regra exige ticket/PR independente, revisão e decisão humana, conforme AO-010/AO-015; nenhum agente modifica automaticamente sua própria política ou prompts. Não guardar material privado.

### Ready test-first e papéis independentes (AO-016)

Antes de Dev implementar uma fatia executável: (1) Product+QA registram aceite positivo, negativo e transições de estados e matriz de modos de falha com invariantes e resultado seguro; (2) Guardian valida spec/contrato, escopo, riscos, dependências e casos aplicáveis/N/A justificado; (3) QA distinto do executor desenha/escreve testes/fixtures sintéticos em handoff (patch revisável/branch isolada, não alterações concorrentes na branch do Dev); (4) Dev confirma RED significativo no código-base e registra comando/resultado/versão antes de implementar; (5) implementar GREEN mínimo, refatorar e reexecutar testes/gates, QA independente verifica resultados no SHA final, Judge pontua e apenas Felipe decide merge. Se QA-autoria também participa da implementação, outro QA independente deve revisar; nenhum autor certifica o próprio trabalho. Bug/rework: reproduzir RED primeiro, corrigir a causa e manter o caso negativo e guard. Doc-only ou spike exploratório justificam N/A de RED/GREEN executável, mas definem aceites/provas/negações antes de editar/testar a hipótese e distinguem resultado não executado. Não criar código quebrado conhecido em branches permanentes, testes propositalmente falsos ou falha fictícia; não aprovar teste RED porque setup/dep falhou. Se uma regressão não puder ser reproduzida com segurança, registrar bloqueio/hipótese e discutir com Guardian/QA antes de mudar comportamento.

**Evolução futura do próprio Office**: coordenador de produto pode, em futura fatia aprovada, orquestrar Product/QA para gerar critérios e teste antes de Dev, registrar RED/GREEN/refactor e enviar evidência a revisor independente e Judge, com memória de lições curadas e ação humana. Ainda não há execução desse workflow, ferramenta/efeito ou política automática; respeitar WIP, escopo e orçamento. O processo documentado para engenharia não concede autorização externa ao Office.
