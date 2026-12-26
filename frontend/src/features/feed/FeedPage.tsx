import { Link } from 'react-router-dom';
import { Badge, EmptyState, Eyebrow, Facts, ItemList, Panel, PanelHeader } from '@agent-office/design-system';
import './feed.css';
import { resolveRuns, type RunsState, type RunTask, type RunView } from '../mission-control/model';
import { SessionNotice } from '../session';
import type { SessionState } from '../session/model';

const taskLabels: Record<RunTask, string> = { research: 'Pesquisa', analysis: 'Análise' };

/** Receives a completed, validated presentation value, never a raw run response. */
function ResultCard({ run }: { readonly run: RunView }) {
  return (
    <Panel as="article" appearance="subtle">
      <PanelHeader><Eyebrow>RESULTADO</Eyebrow><Badge tone="good">Concluída</Badge></PanelHeader>
      <h3 className="ao-ui-heading">{run.name}</h3>
      <Facts className="feed-facts" items={[{ label: 'Fluxo', value: run.workflow }]} />
      <ItemList ordered aria-label="Evidências">
        {run.steps.map((step) => (<li key={step.task}><strong>{taskLabels[step.task]}</strong><p className="ao-ui-description">{step.evidence}</p></li>))}
      </ItemList>
    </Panel>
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
      return <ItemList className="feed-results" aria-label="Lista de resultados concluídos">{completed.map((run) => (
        <li key={run.runKey}><ResultCard run={run} /></li>
      ))}</ItemList>;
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
    <Panel aria-labelledby="feed-results-title">
      <PanelHeader><Eyebrow>FEED</Eyebrow></PanelHeader>
      <h2 id="feed-results-title" className="ao-ui-heading">Resultados de execuções</h2>
      <p className="ao-ui-description">Nenhuma fonte de notícias está conectada. Apenas resultados de execuções deste Space são exibidos.</p>
      <FeedResults runs={resolved} />
      <Link className="ao-ui-link feed-link" to="/execucoes">Ver Mission Control</Link>
    </Panel>
  );
}
