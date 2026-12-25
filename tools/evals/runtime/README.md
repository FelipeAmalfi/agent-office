# AO-106 — Prova de runtime (somente laboratório)

Scripts comparativos reproduzíveis, **não** runtime do produto. Use apenas
Linux x86_64 CPython 3.12 com namespace de usuário/rede disponível, sem
dados, credenciais, serviços, ferramentas externas, conectores ou modelo.
Não copie código para handlers do backend; nenhuma dependência nova dele.
O CI regular continua verificando aplicações e guardrails; este laboratório
é deliberadamente opt-in, não executado nem auditado automaticamente pelo CI.

## Origem e auditoria das dependências

Os dois arquivos .in fixam versões diretas. Em 25/12/2026 foram resolvidos
separadamente com `uv pip compile --no-config --only-binary :all:
--generate-hashes --python-version 3.12 --python-platform
x86_64-unknown-linux-gnu --default-index https://pypi.org/simple`. Dos
hashes reportados pelo resolvedor, um wheel compatível com tags de
CPython 3.12 Linux x86_64 foi escolhido por pacote, usando o metadata
da versão exata do [PyPI](https://pypi.org/). Os locks compactos contêm
a versão e SHA256 selecionados, sem sdist, VCS ou registries adicionais.
Os .audit.json registram wheel/versão/hash, tamanho compactado,
licença e resultado histórico de consulta [OSV querybatch](https://osv.dev/).
Nenhum ID de advisory retornou nos dois conjuntos naquela data, o que
não garante ausência de vulnerabilidades (nem cobre OS/imagens/binários
embutidos). Revisão de licença limitada ao metadata exato e casos
resolvidos no artefato/upstream; distribuição, transitive notices e
hardening exigem revisão adicional. CrewAI, crewai-cli e crewai-core
não tinham license file nos wheels: licença MIT do monorepo no
[tag 1.15.54](https://github.com/crewAIInc/crewAI/blob/1.15.54/LICENSE)
confirmada e registrada com essa limitação. cel-python 0.5.0 Apache-2.0
confirmado em arquivo LICENSE do wheel verificado por SHA256.

Revalide antes de cada instalação: o comando `--refresh` acessa apenas
metadata pública de versões exatas no PyPI e OSV, allowlist HTTPS exata,
recusa redirecionamento antes de seguir, não executa frameworks,
não pede credenciais e falha se advisory ou integridade divergem. Não
confundir auditoria de dependência com execução da prova, que é offline.

```sh
cd tools/evals/runtime
python check_audit.py langgraph --refresh
python check_audit.py crewai --refresh
python -m unittest -v test_guards
```

Se falhar, pare; não desative hash, scanner, isolamento ou licenças.
Ambientes descartáveis separados (caminhos novos, não um ambiente de produto):

```sh
LG="$(mktemp -d)"
CR="$(mktemp -d)"
uv venv --no-config --python 3.12 "$LG/venv"
uv venv --no-config --python 3.12 "$CR/venv"
uv pip sync --no-config --python "$LG/venv/bin/python" --require-hashes \
  --only-binary :all: --default-index https://pypi.org/simple langgraph.lock.txt
uv pip sync --no-config --python "$CR/venv/bin/python" --require-hashes \
  --only-binary :all: --default-index https://pypi.org/simple crewai.lock.txt
uv pip check --python "$LG/venv/bin/python"
uv pip check --python "$CR/venv/bin/python"
```

## Execução sem rede

Após instalação, use namespace de rede isolado; se indisponível,
**não execute** sem isolamento alternativo revisado. `run.py` recusa
interfaces além de loopback, variáveis ambientes fora da allowlist ou
flags diferentes dos valores exatos abaixo. HOME deve ser diretório real
(caminho canônico absoluto, sem symlink), do uid atual, modo 0700 e vazio
no início do orquestrador; fases subsequentes podem escrever nesse HOME
privado. Sem .env, tokens, usuário real, prompt ou credencial. Telemetria desabilitada e strict msgpack ativado; a separação
de rede impede egress mesmo se uma biblioteca tentar emitir telemetria.
Não é sandbox de filesystem para executar código hostil: os pacotes são
tratados como dependência confiável revisada, apenas fixture sintética.

```sh
PY="$(command -v python3.12)"
H="$(mktemp -d)"
unshare -Urn env -i PATH=/usr/bin:/bin HOME="$H" LANG=C.UTF-8 \
  PYTHONNOUSERSITE=1 PYTHONDONTWRITEBYTECODE=1 LANGSMITH_TRACING=false \
  LANGCHAIN_TRACING_V2=false LANGGRAPH_STRICT_MSGPACK=true \
  OTEL_SDK_DISABLED=true CREWAI_DISABLE_TELEMETRY=true \
  "$PY" run.py baseline
```

Repita com um novo HOME temporário e substitua `"$PY" run.py baseline` por
`"$LG/venv/bin/python" run.py langgraph` e
`"$CR/venv/bin/python" run.py crewai`. Escolha --repeats 1, 3 (padrão) ou 5.
Não desabilite asserções (sem -O). Os bancos/dados de cada amostra são
descartados; os HOME e venv temporários podem ser removidos ao encerrar.

O harness faz start/pause (processo 1), grava aprovação sintética versionada
no ledger, resume e encerra intencionalmente só o próprio filho após
commit do efeito (processo 2, exit 79), vence lease lógico e recupera
(processo 3). Registra contagem de pesquisa, tentativas de efeito e
efeito lógico único. App ledger separado comprova autorização e dedupe
sintéticos, não garantia nativa nem exatamente uma chamada externa.
CrewAI pode perder contexto pending depois de resume; fallback explícito
do laboratório tenta re-kickoff e reutiliza somente a mesma aprovação
durável. Não autoriza reexecução de ferramenta real. A prova de
concorrência usa duas threads/conexões SQLite, fencing lógico,
revogação antes do efeito e timeout de subprocesso genérico. Não valida
cancellation dentro de um provider ou lease distribuído PostgreSQL.
`results.json` guarda somente medidas numéricas/sintéticas; logs brutos
não foram guardados. A seção guard_rework_smoke guarda nova amostra por
motor após endurecer HOME/flags/redirecionamento, separada das medianas
originais n=3. Ver [ADR-0005](../../../docs/adr/0005-runtime-proof.md).
