import { Badge, Button, StatusDot } from '@agent-office/design-system';
import type { Connection } from './useConnection';
import { useTranslation } from '../../i18n/locale-context';
import './connection.css';

interface ConnectionStatusProps {
  readonly status: Connection;
  readonly onRetry: () => void;
}

export function ConnectionStatus({ status, onRetry }: ConnectionStatusProps) {
  const t = useTranslation('connectivity');
  const common = useTranslation('common');
  const tone = status === 'online' ? 'good' : status === 'checking' ? 'accent' : status === 'local' ? 'neutral' : 'bad';
  return (
    <div className="connection">
      <div className="connection__status" role="status" aria-live="polite" aria-atomic="true">
        <Badge tone={tone} className={`connection__label connection__label--${status}`}>
          <StatusDot tone={tone} />{t(`${status}Label`)}
        </Badge>
        <p className="connection__detail">{t(`${status}Detail`)}</p>
      </div>
      {!['checking', 'local', 'online'].includes(status) && (
        <Button variant="text" type="button" aria-label={t('retryAccessible')} onClick={onRetry}>
          {common('retry')}
        </Button>
      )}
    </div>
  );
}
