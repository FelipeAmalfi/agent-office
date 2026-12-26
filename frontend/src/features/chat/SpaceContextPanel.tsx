import { Link } from 'react-router-dom';
import { isTerminal, type RunsState } from '../mission-control/runs';

function RunsSummary({ runs }: { readonly runs: RunsState }) {
  switch (runs.kind) {
    case 'unavailable':
      return <p>Execuções indisponíveis: não há uma fonte de execuções para este Space.</p>;
    case 'empty':
      return <p>Nenhuma execução neste Space.</p>;
    case 'error':
      return <p>Não foi possível carregar as execuções. Isso não significa que a lista esteja vazia.</p>;
    case 'ready': {
      const final = runs.runs.filter((run) => isTerminal(run.status)).length;
      return (
        <dl className="chat-counts">
          <div><dt>Execuções na lista</dt><dd>{runs.runs.length}</dd></div>
          <div><dt>Em aberto</dt><dd>{runs.runs.length - final}</dd></div>
          <div><dt>Em estado final</dt><dd>{final}</dd></div>
        </dl>
      );
    }
  }
}

/** Read-only and independent of the draft. `runs` must already be resolved for this Space. */
export function SpaceContextPanel({ displayName, runs }: { readonly displayName: string; readonly runs: RunsState }) {
  return (
    <section className="panel" aria-labelledby="chat-context-title">
      <div className="panel__header"><p className="eyebrow">CONTEXTO</p></div>
      <h2 id="chat-context-title">Contexto do Space</h2>
      <p className="space-name">{displayName}</p>
      <p>As execuções exibidas já existem e não estão ligadas a este rascunho.</p>
      <RunsSummary runs={runs} />
      <Link className="card-link" to="/execucoes">Ver Mission Control</Link>
    </section>
  );
}
