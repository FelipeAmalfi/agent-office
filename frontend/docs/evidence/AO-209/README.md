# AO-209 — Chat: rascunho local e contexto do Space

Base: `ddf6a362b8b20a402f99fb7c0b4651aeeaa50c37` (develop após AO-208).
Escopo definido por Product/Guardian/QA antes do código. Somente frontend: sem
mudança de API, contrato, dependência ou backend. A pausa global de features
(AGENTS, regra 9) foi considerada levantada para este ticket pelo pedido direto do
mantenedor, depois dos refactors AO-206, AO-207, AO-111, AO-112 e AO-208.

Chat não conversa com ninguém ainda. A tela oferece um texto que vive só na
memória do componente e, com Space autorizado, um resumo de leitura.

## Aceite

| ID | Given / When / Then | Prova |
|---|---|---|
| C1 | Sem fonte de sessão, quando o Chat abre, então há um rascunho que declara: sem login, sem Space, sem envio, gravação ou histórico. Execuções fornecidas não são lidas. | `chat.test.tsx` availability; e2e production |
| C2 | Sessão não autenticada, pendente, negada ou com erro: só o aviso existente, sem campo, botão, link ou dado. | availability; e2e access |
| C3 | Até 2000 code points Unicode são aceitos. Uma mudança maior é recusada inteira, o texto anterior fica e um `alert` explica. | editing; e2e keyboard |
| C4 | Só espaço em branco conta como vazio. Um caractere invisível que não é espaço (U+200B) não. | editing |
| C5 | Enter insere nova linha. A única ação é limpar, que devolve o foco ao campo. Não há formulário, envio, transcrição ou execução criada. | editing; e2e production e keyboard |
| C6 | Trocar Space, principal, sessão ou acesso, sair da tela, desmontar ou recarregar descarta o rascunho, mesmo entre Spaces de aparência igual. | lifecycle (inclui `ConnectedApp`); e2e |
| C7 | Contexto só com Space autorizado, por uma única chamada ao `resolveRuns` existente. Mostra contagens e link para `/execucoes`, sem nome, chave ou evidência de execução. | context |
| C8 | Lista malformada, herdada, com accessor ou com chave repetida vira erro, sem contagem parcial nem execução do getter. | context |
| C9 | Marcação digitada continua texto. Nada em storage, log, URL ou rede. Ids únicos. | todos os cenários; e2e |

## RED

Com o produto intocado na base, os 440 testes existentes passavam.

- `vitest run src/features/chat`: **53 falhas / 53**. Todas por papel acessível
  ausente (rascunho, campo, botão, aviso ou contexto), nenhuma por import ou setup.
- `playwright test chat.spec.ts`: **14 falhas / 14** (7 desktop, 7 mobile). Dez por
  região ausente e quatro por timeout ao preencher um campo inexistente.

Depois do RED mudou só um detalhe dos testes: a classe sintética de um caso
ganhou um campo, exigência do lint. Nenhuma asserção foi alterada.

## GREEN

Node 24.16.0 / npm 11.13.0, `npm ci --offline --ignore-scripts` com o lock intocado.

| Verificação | Resultado |
|---|---|
| Vitest | 493 em 15 arquivos (440 da base + 53) |
| Playwright | 66 (52 da base + 14), desktop e mobile |
| Lint, typecheck, build | sem erro |
| Fronteiras AST | 84 asserções e 72 arquivos rastreados, sem exceção nova |
| `npm audit --audit-level=high` | 0 vulnerabilidades |

Seis mutações em cópia descartável foram todas detectadas: chave de escopo fixa,
contagem UTF-16, truncar em vez de recusar, execuções sem `resolveRuns`, limpar sem
devolver foco e rascunho com sessão em erro.

## Limites

- Node 24.16.0 difere do `.nvmrc` (24.24.0). O Chromium usado foi o 148 já instalado
  (revisão 1223), não o 161 (1260) fixado pelo Playwright 1.66.1. O CI cobre as
  versões exatas.
- O Playwright rodou em cópia com a porta 4273 no lugar de 4173, para não disputar
  a porta da prévia. A configuração versionada não mudou.
- `resolveRuns` responde "indisponível" para uma lista de outro Space, por decisão
  anterior. A tela não a distingue de uma fonte ausente, mas nunca a mostra como
  vazia ou erro.
- Clicar em Chat já estando no Chat não é uma saída e mantém o rascunho.
- O bfcache do navegador pode restaurar a página inteira, com o rascunho, ao voltar
  de outro site. Não foi testado.
- O subtítulo "Converse com o orquestrador…" vem de `navigation.ts`, fora do escopo,
  e ainda promete mais do que a tela faz.
- Os guardrails Python, Gitleaks e OSV do CI não rodaram localmente por falta das
  ferramentas fixadas. A integração com backend real também não rodou.
- Fixtures sintéticas. Sem sessão real, provedor, backend ou leitor de tela real.

Imagens geradas pelo Playwright: `scratch-*` do build de produção; `context-*` e
`refused-desktop` da demonstração sintética, com a faixa de demonstração visível.

## Rework QA/Judge — contagem limitada e comunicação acessível

Corte Claude original `94a474ff0f9c7ce6c85243ed3e7a1e4e213e3718`,
preservado como parent; executor da correção Codex Cloud, pois o ambiente
local Claude estava indisponível. A evidência anterior refere-se à versão
original. **As cinco imagens PNG acima são históricas do head Claude, não
representam as novas mensagens/subtítulo/estado inválido.** Nenhuma imagem
foi substituída ou recriada artificialmente.

| ID | Given / When / Then | Prova |
|---|---|---|
| R1 | Dado rascunho, editar/recusar/limpar mantém contador em status polite atômico, descrição associada e erro alert; recusa marca campo inválido, sucesso/limpeza removem erro e invalidez; foco retorna ao campo. | `chat.test.tsx` scratch editing; `chat.spec.ts` keyboard |
| R2 | Dado texto Unicode com até 2.000 code points, aceitar inteiro; ao exceder, contador satura em 2.001 chamadas de avanço do iterator, sem array/tamanho exato do paste, recusa inteiro preserva texto original e explica limite. | `chat.test.tsx` oversized scenarios, instrumentação do iterator; e2e keyboard |
| R3 | Abrir Chat não implica conversa real; subtítulo declara rascunho/consulta de contexto sem envio e texto de descarte circunscrito à navegação interna ou reload. | availability; e2e production |
| R4 | Space autorizado, qualquer estado da lista: nota explicita que execuções exibidas são existentes e não relacionadas ao rascunho; resolução/isolamento/ausência de contagem de outro Space preservados. | context; e2e Mission Control |

RED observado em checkout do head original: `npm ci --offline --ignore-scripts --no-audit --no-fund`,
`npm test` **493/493 PASS** antes de alterar teste. Em seguida apenas
testes R1–R4, `npm test -- src/features/chat/chat.test.tsx` **13 fail /41 pass**,
com subtítulo antigo, ausência status e nota, feedback de tamanho em vez
de limite, iterator visitando 50.001 vezes em input de 50.000 code points.
Adição teste de invalidez/foco independente e asserção do texto de descarte:
**14 fail /41 pass** (exit 1) no código Claude inalterado. Não falha de
import/setup. As asserções de tamanho exato recusado foram substituídas
apenas pelo novo aceite de mensagem genérica; todas as demais garantias
anteriores (valor, aceitos/negativos, scope, teclado, ausência de efeitos)
preservadas e ampliadas.

GREEN após alterações mínimas: 55/55 focados; **495/495 Vitest** total
(493 +2 testes), lint/typecheck/build PASS, 84 asserções AST /72 arquivos
rastreados PASS e git diff --check PASS. Contagem incremental pelo iterator
Unicode, com guarda de curto-circuito em 2.001; estado guarda somente
flag de recusa, não texto/tamanho rejeitado; não é benchmark de latência,
limite de entrada do DOM ou sandbox JS. Regressão instrumenta apenas
iterator do texto sintético; não usa tempo como critério. Teste de
contador/status é semântico DOM, não leitor de tela real.

Playwright local do rework **não executado**: Chromium wrapper presente
mas binário subjacente ausente; não baixar browser nem executar contra
sessão pessoal. E2E desktop/mobile alterado para os novos aceites; CI fixado
no head atual deve provar execução real. Sem screenshots novas, sem
afirmação de revisão visual atual. Testes originais em browser do Claude
continuam evidência histórica, não substituem novo CI. Não há alteração
de resolver, API, storage, provider, contrato, dependencies, workflow,
roteamento, session scope ou assets. QA/Guardian/AppSec/Judge independentes
e merge humano necessários.
