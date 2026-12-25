# Contratos públicos

[openapi.yaml](openapi.yaml) é rascunho v0.1.0, não API implantada. O contrato representa o protocolo entre backend Python e frontend React; deve evoluir por PR coordenado, preferindo compatibilidade retroativa. Sem import entre aplicações, sem libs compartilhadas de implementação.

- O backend implementa e valida autenticação, autorização, payload, estado e efeitos.
- O frontend gera um cliente tipado de uma versão publicada do contrato, valida entradas não confiáveis e usa mocks sintéticos para desenvolvimento independente.
- Qualquer mudança compartilhada exige aprovação de arquitetura, diff de contrato, ambos os pipelines e teste de compatibilidade; breaking changes exigem ADR/migração ou nova versão.
- As operações de escrita usam idempotency key onde especificado. Repetir chave e payload não repete efeito; repetir chave com payload diferente retorna conflito.
- Cursors, SSE event IDs e referências de versão permitem retomada. Respostas não contêm credenciais, raciocínio privado ou detalhes de tenants alheios.
- Endpoints marcados como fase futura são recursos planejados, não compromissos de disponibilidade. O schema será validado por linter e contract test quando a fundação executável for autorizada.
