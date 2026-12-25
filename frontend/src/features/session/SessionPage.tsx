import { Link } from 'react-router-dom';
import { formatBudget } from '../budget/money';
import { SessionNotice } from './SessionNotice';
import type { SessionState } from './session';

export function SessionPage({ session }: { readonly session: SessionState }) {
  if (session.kind !== 'authorized') return <SessionNotice kind={session.kind} />;
  const { displayName, budget } = session.space;
  return (
    <section className="panel" aria-labelledby="space-title">
      <div className="panel__header"><p className="eyebrow">SPACE</p><span className="badge">Autorizado</span></div>
      <h2 id="space-title" className="space-name">{displayName}</h2>
      <p>Contexto, acesso e memória ficam separados por Space.</p>
      <dl className="facts">
        <div><dt>Limite de orçamento</dt><dd>{formatBudget(budget)}</dd></div>
      </dl>
      <Link className="card-link" to="/orcamento">Ver orçamento</Link>
    </section>
  );
}
