import { Eyebrow, Facts, Panel, PanelHeader } from '@agent-office/design-system';
import { Link } from 'react-router-dom';
import { isTerminal, type RunsState } from '../mission-control/model';

function RunsSummary({ runs }: { readonly runs: RunsState }) {
  switch (runs.kind) {
    case 'unavailable':
      return <p className="ao-ui-description">Execuções indisponíveis: não há uma fonte de execuções para este Space.</p>;
    case 'empty':
      return <p className="ao-ui-description">Nenhuma execução neste Space.</p>;
    case 'error':
      return <p className="ao-ui-description">Não foi possível carregar as execuções. Isso não significa que a lista esteja vazia.</p>;
    case 'ready': {
      const final = runs.runs.filter((run) => isTerminal(run.status)).length;
      return (
        <Facts className="chat-counts" items={[{ label: 'Execuções na lista', value: runs.runs.length }, { label: 'Em aberto', value: runs.runs.length - final }, { label: 'Em estado final', value: final }]} />
      );
    }
  }
}

/** Read-only and independent of the draft. `runs` must already be resolved for this Space. */
export function SpaceContextPanel({ displayName, runs }: { readonly displayName: string; readonly runs: RunsState }) {
  return (
    <Panel aria-labelledby="chat-context-title">
      <PanelHeader><Eyebrow>CONTEXTO</Eyebrow></PanelHeader>
      <h2 id="chat-context-title" className="ao-ui-heading">Contexto do Space</h2>
      <p className="ao-ui-description">{displayName}</p>
      <p className="ao-ui-description">As execuções exibidas já existem e não estão ligadas a este rascunho.</p>
      <RunsSummary runs={runs} />
      <Link className="ao-ui-link chat-link" to="/execucoes">Ver Mission Control</Link>
    </Panel>
  );
}
