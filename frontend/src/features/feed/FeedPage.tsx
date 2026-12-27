import { Link } from 'react-router-dom';
import { Badge, EmptyState, Eyebrow, Facts, ItemList, Panel, PanelHeader } from '@agent-office/design-system';
import { useTranslation } from '../../i18n/locale-context';
import type { MessageKey } from '../../i18n/catalog';
import './feed.css';
import { resolveRuns, type RunsState, type RunTask, type RunView } from '../mission-control/model';
import { SessionNotice } from '../session';
import type { SessionState } from '../session/model';

const taskLabels: Record<RunTask, MessageKey<'common'>> = { research: 'taskResearch', analysis: 'taskAnalysis' };

/** Receives a completed, validated presentation value, never a raw run response. */
function ResultCard({ run }: { readonly run: RunView }) {
  const t = useTranslation('feed');
  const common = useTranslation('common');
  return (
    <Panel as="article" appearance="subtle">
      <PanelHeader><Eyebrow>{t('result')}</Eyebrow><Badge tone="good">{common('runCompleted')}</Badge></PanelHeader>
      <h3 className="ao-ui-heading">{run.name}</h3>
      <Facts className="feed-facts" items={[{ label: common('runWorkflow'), value: run.workflow }]} />
      <ItemList ordered aria-label={t('evidence')}>
        {run.steps.map((step) => (<li key={step.task}><strong>{common(taskLabels[step.task])}</strong><p className="ao-ui-description">{step.evidence}</p></li>))}
      </ItemList>
    </Panel>
  );
}

/** The existing resolver owns scope and the all-or-nothing validation. */
function FeedResults({ runs }: { readonly runs: RunsState }) {
  const t = useTranslation('feed');
  const common = useTranslation('common');
  switch (runs.kind) {
    case 'unavailable':
      return <EmptyState title={t('unavailableTitle')}>{t('unavailableDetail')}</EmptyState>;
    case 'empty':
      return <EmptyState title={common('noRunsInSpace')}>{t('emptyDetail')}</EmptyState>;
    case 'error':
      return <EmptyState title={t('errorTitle')}>{t('errorDetail')}</EmptyState>;
    case 'ready': {
      const completed = runs.runs.filter((run) => run.status === 'completed');
      if (completed.length === 0) return <EmptyState title={t('noCompletedTitle')}>{t('noCompletedDetail')}</EmptyState>;
      return <ItemList className="feed-results" aria-label={t('resultsList')}>{completed.map((run) => (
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
  const t = useTranslation('feed');
  const common = useTranslation('common');
  if (session.kind !== 'authorized') return <SessionNotice kind={session.kind} />;
  const resolved = resolveRuns(runs, session.space.spaceKey);
  return (
    <Panel aria-labelledby="feed-results-title">
      <PanelHeader><Eyebrow>{t('eyebrow')}</Eyebrow></PanelHeader>
      <h2 id="feed-results-title" className="ao-ui-heading">{t('title')}</h2>
      <p className="ao-ui-description">{t('description')}</p>
      <FeedResults runs={resolved} />
      <Link className="ao-ui-link feed-link" to="/execucoes">{common('missionControl')}</Link>
    </Panel>
  );
}
