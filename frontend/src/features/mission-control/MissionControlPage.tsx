import { EmptyState } from '@agent-office/design-system';
import { useTranslation } from '../../i18n/locale-context';
import { SessionNotice } from '../session';
import type { SessionState } from '../session/model';
import { RunsPanel } from './RunsPanel';
import { resolveRuns, type RunsState } from './runs';

interface MissionControlPageProps {
  readonly session: SessionState;
  readonly runs: RunsState;
}

export function MissionControlPage({ session, runs }: MissionControlPageProps) {
  const t = useTranslation('missionControl');
  const common = useTranslation('common');
  if (session.kind !== 'authorized') return <SessionNotice kind={session.kind} />;
  const state = resolveRuns(runs, session.space.spaceKey);
  switch (state.kind) {
    case 'unavailable':
      return <EmptyState title={t('unavailableTitle')}>{t('unavailableDetail')}</EmptyState>;
    case 'empty':
      return <EmptyState title={common('noRunsInSpace')}>{t('emptyDetail')}</EmptyState>;
    case 'error':
      return <EmptyState title={t('errorTitle')}>{t('errorDetail')}</EmptyState>;
    case 'ready':
      // Run keys may repeat across Spaces, so the scope is part of the selection's identity.
      return <RunsPanel key={state.scopeKey} runs={state.runs} />;
  }
}
