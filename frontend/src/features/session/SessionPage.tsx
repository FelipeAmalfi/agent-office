import { Badge, Eyebrow, Facts, Panel, PanelHeader } from '@agent-office/design-system';
import { Link } from 'react-router-dom';
import { formatBudget } from '../../domain/budget-format';
import { SessionNotice } from './SessionNotice';
import type { SessionState } from './session';

export function SessionPage({ session }: { readonly session: SessionState }) {
  if (session.kind !== 'authorized') return <SessionNotice kind={session.kind} />;
  const { displayName, budget } = session.space;
  return (
    <Panel aria-labelledby="space-title">
      <PanelHeader><Eyebrow>SPACE</Eyebrow><Badge>Autorizado</Badge></PanelHeader>
      <h2 id="space-title" className="ao-ui-heading">{displayName}</h2>
      <p className="ao-ui-description">Contexto, acesso e memória ficam separados por Space.</p>
      <Facts className="session-facts" items={[{ label: 'Limite de orçamento', value: formatBudget(budget) }]} />
      <Link className="ao-ui-link session-link" to="/orcamento">Ver orçamento</Link>
    </Panel>
  );
}
