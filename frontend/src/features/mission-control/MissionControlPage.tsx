import { EmptyState } from '../../components/EmptyState';
import { SessionNotice } from '../session/SessionNotice';
import type { SessionState } from '../session/session';
import { RunsPanel } from './RunsPanel';
import { resolveRuns, type RunsState } from './runs';

interface MissionControlPageProps {
  readonly session: SessionState;
  readonly runs: RunsState;
}

export function MissionControlPage({ session, runs }: MissionControlPageProps) {
  if (session.kind !== 'authorized') return <SessionNotice kind={session.kind} />;
  const state = resolveRuns(runs, session.space.spaceKey);
  switch (state.kind) {
    case 'unavailable':
      return <EmptyState title="Execuções indisponíveis">Esta versão ainda não tem uma fonte de execuções. Nada foi iniciado nem simulado.</EmptyState>;
    case 'empty':
      return <EmptyState title="Nenhuma execução neste Space">A lista foi lida e está vazia.</EmptyState>;
    case 'error':
      return <EmptyState title="Não foi possível carregar as execuções">A leitura falhou, por isso nenhuma execução é exibida. Isso não significa que a lista esteja vazia.</EmptyState>;
    case 'ready':
      // Run keys may repeat across Spaces, so the scope is part of the selection's identity.
      return <RunsPanel key={state.scopeKey} runs={state.runs} />;
  }
}
