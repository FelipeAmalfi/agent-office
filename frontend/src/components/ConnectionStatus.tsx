import { useEffect, useState } from 'react';
import { fetchHealth, HealthError } from '../api/health';

type Connection = 'local' | 'checking' | 'online' | 'unavailable' | 'timeout' | 'response' | 'configuration';
const descriptions: Record<Connection, { label: string; detail: string }> = {
  local: { label: 'Modo local', detail: 'A URL da API não foi configurada.' },
  checking: { label: 'Verificando API', detail: 'Aguardando a resposta de saúde.' },
  online: { label: 'API respondeu', detail: 'Liveness não comprova prontidão, autenticação ou disponibilidade dos recursos do escritório.' },
  unavailable: { label: 'API indisponível', detail: 'Não foi possível verificar a API. Confirme a URL e tente novamente.' },
  timeout: { label: 'Tempo limite da API', detail: 'Não houve resposta dentro de cinco segundos.' },
  response: { label: 'Resposta inválida', detail: 'A API respondeu fora do contrato de saúde esperado.' },
  configuration: { label: 'URL de API inválida', detail: 'A URL configurada deve usar HTTP ou HTTPS, sem credenciais.' },
};

export function ConnectionStatus({ apiBaseUrl }: { readonly apiBaseUrl?: string }) {
  const configured = Boolean(apiBaseUrl?.trim());
  const [status, setStatus] = useState<Connection>(configured ? 'checking' : 'local');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!apiBaseUrl?.trim()) return;
    const controller = new AbortController();
    let active = true;
    let timedOut = false;
    const timeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
      if (active) setStatus('timeout');
    }, 5000);
    void fetchHealth(apiBaseUrl, controller.signal)
      .then(() => { if (active && !timedOut) setStatus('online'); })
      .catch((error: unknown) => {
        if (active) setStatus(timedOut ? 'timeout' : error instanceof HealthError ? error.kind : 'unavailable');
      })
      .finally(() => { window.clearTimeout(timeout); });
    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, [apiBaseUrl, attempt]);

  const shown = configured ? status : 'local';
  const description = descriptions[shown];
  return (
    <div className="connection">
      <div className="connection__status" role="status" aria-live="polite" aria-atomic="true">
        <div className={`connection__label connection__label--${shown}`}>
          <span className="connection__dot" aria-hidden="true" />{description.label}
        </div>
        <p className="connection__detail">{description.detail}</p>
      </div>
      {!['checking', 'local', 'online'].includes(shown) && (
        <button className="text-button" type="button" aria-label="Tentar verificar API novamente" onClick={() => { setStatus('checking'); setAttempt((value) => value + 1); }}>
          Tentar novamente
        </button>
      )}
    </div>
  );
}
