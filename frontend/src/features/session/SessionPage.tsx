import { Badge, Eyebrow, Facts, Panel, PanelHeader } from '@agent-office/design-system';
import { Link } from 'react-router-dom';
import { formatBudget } from '../../domain/budget-format';
import { SessionNotice } from './SessionNotice';
import type { SessionState } from './session';
import { useTranslation } from '../../i18n/locale-context';

export function SessionPage({ session }: { readonly session: SessionState }) {
  const t = useTranslation('session');
  if (session.kind !== 'authorized') return <SessionNotice kind={session.kind} />;
  const { displayName, budget } = session.space;
  return (
    <Panel aria-labelledby="space-title">
      <PanelHeader><Eyebrow>{t('space')}</Eyebrow><Badge>{t('authorized')}</Badge></PanelHeader>
      <h2 id="space-title" className="ao-ui-heading">{displayName}</h2>
      <p className="ao-ui-description">{t('spaceDetail')}</p>
      <Facts className="session-facts" items={[{ label: t('budgetLimit'), value: formatBudget(budget) }]} />
      <Link className="ao-ui-link session-link" to="/orcamento">{t('viewBudget')}</Link>
    </Panel>
  );
}
