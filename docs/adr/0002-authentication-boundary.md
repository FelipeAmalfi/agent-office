# ADR-0002 — Fronteira de autenticação por JWT de acesso verificado

**Status:** proposta para revisão humana (AO-103 / EO-01 e EO-11). Uma primeira
fatia verificável offline; não autoriza provedor, login, migração ou deploy.

## Contexto

O domínio de Space (AO-102) exige `Principal` derivado de uma identidade
autenticada e membership ativo do objeto. O cliente, mesmo enviando um
`actor_id`, UUID interno, nome ou papel, não tem autoridade para construir essa
identidade. O MVP não escolheu um provedor de identidade, nem uma persistência de
sessão/usuário. Contratos HTTP e endpoints protegidos continuam pendentes.

## Decisão proposta

Separar identidade federada de identidade interna. Porta `TokenVerifier` retorna
apenas par (issuer, subject) criptograficamente verificado; porta
`SubjectBindingRepository` consulta o par exato em registro confiável de
associações pré-existentes e ativas. O caso de uso `Authenticate` revalida
tipos/invariantes, associação e escopo no retorno, copia defensivamente os
identificadores e só então constrói `Principal`. Sem auto-provisionamento,
fallback por subject isolado, autorização global, ou reutilização de grant.
Ausência/revogação/mismatch/falhas de validação são negação indistinguível;
falha operacional é erro genérico separado, sem detalhes. Space authorization
permanece avaliação de membership a cada objeto; nenhum claim de papel,
actor/Space ou dado do token é autorização.

Adapter inicial `RS256AccessTokenVerifier` usa biblioteca mantida para assinatura
e validações temporais. Perfil deliberadamente restritivo inspirado em
[RFC 9068](https://www.rfc-editor.org/rfc/rfc9068) e
[RFC 8725](https://www.rfc-editor.org/rfc/rfc8725), não uma implementação
completa de OIDC:

- JWT de **acesso**, não ID token: `typ=at+jwt`, `alg=RS256`, `kid` exato.
  Somente esses headers; sem JWK embutida, jku/x5u, crit, b64 alternativo.
- Uma chave pública RSA confiável (2048–4096 bits, expoente 65537), um issuer
  HTTPS, audience única e client_id exatos vindos da composição futura; não
  aceitar chave privada, bytes, HMAC, algorithm/header dynamic, ou URL de token.
- Compact JWS canônico sem padding, ASCII, até 8192 caracteres; header até
  1024 bytes. JSON objeto UTF-8 estrito, sem membros duplicados ou constantes
  não-JSON, profundidade máxima de 16. Parsing estrutural precede a verificação;
  claims de identidade e escopo só são aceitos após a assinatura válida.
- Claims obrigatórios iss, aud, sub, client_id, jti, iat, nbf e exp. Identidade
  é somente iss/sub; audience/client precisam coincidir com configuração
  confiável. Texto limitado, exato, sem controles. Datas são inteiros estritos
  não negativos (sem bool/string/float), iat <= nbf < exp, duração <= 900 s,
  sem tolerância de clock inicial. O relógio do host precisa ser confiável.
- PyJWT verifica assinatura, issuer, audience e datas obrigatórias; o adapter
  rejeita coerções e formato fora do perfil. Não implementamos criptografia.
  Nenhuma chave é buscada ou gerada em produção nesta fatia. Fixtures geram
  chaves efêmeras e tokens sintéticos exclusivamente durante testes.

## Dependências e verificação de origem

Em 25/12/2026 consultamos PyPI, documentação oficial e advisories dos
mantenedores/GitHub:

- [PyJWT 2.15.1](https://pypi.org/project/PyJWT/2.15.1/) (MIT; release 28/09/2026,
  proveniência PyPI). [API oficial](https://pyjwt.readthedocs.io/en/stable/api.html)
  e [advisories](https://github.com/jpadilla/pyjwt/security/advisories).
  Pins incluem correções em 2.14/2.15, por exemplo
  [confusão HMAC/DER](https://github.com/advisories/GHSA-p4g4-x82p-q773) e
  [parser recursivo](https://github.com/advisories/GHSA-42VR-XJ54-VC7V).
  Não usamos HMAC, PyJWKClient, busca de JWKS, ou algoritmo gerado do token.
- [cryptography 51.0.1](https://pypi.org/project/cryptography/51.0.1/)
  (Apache-2.0 OR BSD-3-Clause; release 04/12/2026, proveniência PyPI);
  [advisories](https://github.com/pyca/cryptography/security/advisories).
  A versão supera o fix 50.0.0 do
  [advisory PKCS#7](https://github.com/advisories/GHSA-g6cj-pr64-35w5);
  o adapter não usa esse modo.
- O lock acrescenta somente cffi 2.1.1 (MIT-0) e pycparser 3.12
  (BSD-3-Clause) além das duas dependências diretas; licenças conferidas
  no metadata instalado. As demais versões não mudam. Origem PyPI e hashes
  registrados em `backend/uv.lock`.
- A consulta manual de origem/advisories é evidência limitada, não auditoria
  exaustiva ou garantia de ausência de vulnerabilidades. O `dependency-gate`
  de CI aplica scan OSV fail-closed a lockfiles incluindo transitivas; aprovação
  do domínio de segurança fica pendente do resultado efetivo e da revisão.

## Limites e consequências

Sem configuração real de issuer/keys, usuário, sessão ou provider enrollment;
sem cadastro/mapeamento persistente, auth HTTP, middleware ou endpoints
protegidos, cookies, redirects, code/PKCE, client secret, refresh, JWKS remoto,
pagamentos ou serviço externo. O registro/mapeamento real deve ser provisionado
por procedimento autorizado, com unicidade do par issuer/subject, vínculo
confiável a PrincipalId, revogação e consultas consistentes.

JWT bearer pode ser reutilizado até expirar. JTI obrigatório é apenas parte
do perfil, não prova de unicidade/revogação/replay prevention. Antes de qualquer
exposição remota: definir threat model e transporte HTTPS, armazenamento/
retenção e logout, rotação/revogação de chave e token, resposta a comprometimento,
rate-limit, política de sessão e mapeamento persistente, e verificar a integração
OIDC concreta (incluindo token de acesso e fluxo PKCE), sem enviar credenciais
à UI insegura. Não logar tokens, IDs externos, jti, claims ou dados sensíveis;
logs de diagnóstico devem ser sanitizados. Código Python e adapter/DB confiáveis
são pressupostos; não é isolamento contra execução arbitrária em processo.
Não declarar conformidade integral RFC/OIDC nem prontidão de produção.

Alternativas: login local com senha (mais responsabilidade de credenciais,
recuperação e hashing); JWT HMAC (segredo compartilhado e risco de confusão
de algoritmo); acesso direto a provider/JWKS agora (depende escolha e
infraestrutura); identity mock HTTP (bypass inseguro). Mantemos verificador
offline restrito, o menor passo útil e testável sem essas autorizações.
