import { Link } from 'react-router-dom';
import { EmptyState } from '../../components/EmptyState';
import { resolveRuns, type RunsState, type RunTask, type RunView } from '../mission-control/runs';
import { SessionNotice } from '../session/SessionNotice';
import type { SessionState } from '../session/session';

const taskLabels: Record<RunTask, string> = { research: 'Pesquisa', analysis: 'Análise' };

/** Receives a completed, validated presentation value, never a raw run response. */
function ResultCard({ run }: { readonly run: RunView }) {
  return (
    <article className="panel feed-result">
      <div className="panel__header"><p className="eyebrow">RESULTADO</p><span className="badge badge--good">Concluída</span></div>
      <h3 className="run-name">{run.name}</h3>
      <dl className="run-facts"><div><dt>Fluxo</dt><dd>{run.workflow}</dd></div></dl>
      <ol className="run-steps" aria-label="Evidências">
        {run.steps.map((step) => (<li key={step.task}><strong>{taskLabels[step.task]}</strong><p>{step.evidence}</p></li>))}
      </ol>
    </article>
  );
}

/** The existing resolver owns scope and the all-or-nothing validation. */
function FeedResults({ runs }: { readonly runs: RunsState }) {
  switch (runs.kind) {
    case 'unavailable':
      return <EmptyState title="Resultados indisponíveis">Não há uma fonte de resultados disponível para este Space.</EmptyState>;
    case 'empty':
      return <EmptyState title="Nenhuma execução neste Space">A lista de execuções foi lida e está vazia.</EmptyState>;
    case 'error':
      return <EmptyState title="Não foi possível carregar os resultados">A leitura falhou. Isso não significa que a lista esteja vazia.</EmptyState>;
    case 'ready': {
      const completed = runs.runs.filter((run) => run.status === 'completed');
      if (completed.length === 0) return <EmptyState title="Nenhum resultado concluído nesta lista">Há execuções, mas nenhuma foi concluída.</EmptyState>;
      return <ul className="feed-results" aria-label="Lista de resultados concluídos">{completed.map((run) => (
        <li key={run.runKey}><ResultCard run={run} /></li>
      ))}</ul>;
    }
  }
}

interface FeedPageProps {
  readonly session: SessionState;
  readonly runs: RunsState;
}

/** Read-only projection, no news sources, new run operations, or data retained across renders. */
export function FeedPage({ session, runs }: FeedPageProps) {
  if (session.kind !== 'authorized') return <SessionNotice kind={session.kind} />;
  const resolved = resolveRuns(runs, session.space.spaceKey);
  return (
    <section className="panel feed-panel" aria-labelledby="feed-results-title">
      <div className="panel__header"><p className="eyebrow">FEED</p></div>
      <h2 id="feed-results-title">Resultados de execuções</h2>
      <p>Nenhuma fonte de notícias está conectada. Apenas resultados de execuções deste Space são exibidos.</p>
      <FeedResults runs={resolved} />
      <Link className="card-link" to="/execucoes">Ver Mission Control</Link>
    </section>
  );
}
