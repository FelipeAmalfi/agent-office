import { SessionNotice } from '../session/SessionNotice';
import type { SessionState } from '../session/session';
import { BudgetPreferences } from './BudgetPreferences';

export function BudgetPage({ session }: { readonly session: SessionState }) {
  if (session.kind !== 'authorized') return <SessionNotice kind={session.kind} />;
  const { spaceKey, budget } = session.space;
  // Reset drafts on a Space switch even if the two authoritative preferences are identical.
  return <BudgetPreferences key={JSON.stringify([spaceKey, budget.currency, budget.limitMinor])} budget={budget} />;
}
