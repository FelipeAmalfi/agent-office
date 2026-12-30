import { Eyebrow, Facts, Panel, PanelHeader } from '@agent-office/design-system';
import { useTranslation } from '../../i18n/locale-context';
import { Link } from 'react-router-dom';
import { isTerminal, type RunsState } from '../mission-control/model';

function RunsSummary({ runs }: { readonly runs: RunsState }) {
  const t = useTranslation('chat');
  switch (runs.kind) {
    case 'unavailable':
      return <p className="ao-ui-description">{t('runsUnavailable')}</p>;
    case 'empty':
      return <p className="ao-ui-description">{t('runsEmpty')}</p>;
    case 'error':
      return <p className="ao-ui-description">{t('runsError')}</p>;
    case 'ready': {
      const final = runs.runs.filter((run) => isTerminal(run.status)).length;
      return (
        <Facts className="chat-counts" items={[{ label: t('runsTotal'), value: runs.runs.length }, { label: t('runsOpen'), value: runs.runs.length - final }, { label: t('runsFinal'), value: final }]} />
      );
    }
  }
}

/** Read-only and independent of the draft. `runs` must already be resolved for this Space. */
export function SpaceContextPanel({ displayName, runs }: { readonly displayName: string; readonly runs: RunsState }) {
  const t = useTranslation('chat');
  const common = useTranslation('common');
  return (
    <Panel aria-labelledby="chat-context-title">
      <PanelHeader><Eyebrow>{t('contextEyebrow')}</Eyebrow></PanelHeader>
      <h2 id="chat-context-title" className="ao-ui-heading">{t('contextTitle')}</h2>
      <p className="ao-ui-description">{displayName}</p>
      <p className="ao-ui-description">{t('contextDescription')}</p>
      <RunsSummary runs={runs} />
      <Link className="ao-ui-link chat-link" to="/execucoes">{common('missionControl')}</Link>
    </Panel>
  );
}
