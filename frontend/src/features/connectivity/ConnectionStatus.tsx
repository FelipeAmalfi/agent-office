import { Badge, Button, StatusDot } from '@agent-office/design-system';
import type { Connection } from './useConnection';
import './connection.css';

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
  const tone = status === 'online' ? 'good' : status === 'checking' ? 'accent' : status === 'local' ? 'neutral' : 'bad';
  return (
    <div className="connection">
      <div className="connection__status" role="status" aria-live="polite" aria-atomic="true">
        <Badge tone={tone} className={`connection__label connection__label--${status}`}>
          <StatusDot tone={tone} />{description.label}
        </Badge>
        <p className="connection__detail">{description.detail}</p>
      </div>
      {!['checking', 'local', 'online'].includes(status) && (
        <Button variant="text" type="button" aria-label="Tentar verificar API novamente" onClick={onRetry}>
          Tentar novamente
        </Button>
      )}
    </div>
  );
}
