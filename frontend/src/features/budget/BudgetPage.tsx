import { SessionNotice } from '../session/SessionNotice';
import type { SessionState } from '../session/session';
import { BudgetPreferences } from './BudgetPreferences';

export function BudgetPage({ session }: { readonly session: SessionState }) {
  if (session.kind !== 'authorized') return <SessionNotice kind={session.kind} />;
  const { budget } = session.space;
  // Remount when the authoritative preference changes, so a stale draft never sits next to it.
  return <BudgetPreferences key={`${budget.currency}:${String(budget.limitMinor)}`} budget={budget} />;
}
