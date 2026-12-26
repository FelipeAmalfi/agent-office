import type { Connection } from '../features/connectivity/useConnection';

const descriptions: Record<Connection, { label: string; detail: string }> = {
  local: { label: 'Modo local', detail: 'A URL da API não foi configurada.' },
  checking: { label: 'Verificando API', detail: 'Aguardando a resposta de saúde.' },
  online: { label: 'API respondeu', detail: 'Liveness não comprova prontidão, autenticação ou disponibilidade dos recursos do escritório.' },
  unavailable: { label: 'API indisponível', detail: 'Não foi possível verificar a API. Confirme a URL e tente novamente.' },
  timeout: { label: 'Tempo limite da API', detail: 'Não houve resposta dentro de cinco segundos.' },
  response: { label: 'Resposta inválida', detail: 'A API respondeu fora do contrato de saúde esperado.' },
  configuration: { label: 'URL de API inválida', detail: 'A URL configurada deve usar HTTP ou HTTPS, sem credenciais.' },
};

interface ConnectionStatusProps {
  readonly status: Connection;
  readonly onRetry: () => void;
}

export function ConnectionStatus({ status, onRetry }: ConnectionStatusProps) {
  const description = descriptions[status];
  return (
    <div className="connection">
      <div className="connection__status" role="status" aria-live="polite" aria-atomic="true">
        <div className={`connection__label connection__label--${status}`}>
          <span className="connection__dot" aria-hidden="true" />{description.label}
        </div>
        <p className="connection__detail">{description.detail}</p>
      </div>
      {!['checking', 'local', 'online'].includes(status) && (
        <button className="text-button" type="button" aria-label="Tentar verificar API novamente" onClick={onRetry}>
          Tentar novamente
        </button>
      )}
    </div>
  );
}
