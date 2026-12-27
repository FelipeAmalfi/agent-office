import { useState } from 'react';
import { Badge, Button, Eyebrow, Facts, ItemList, Panel, PanelHeader } from '@agent-office/design-system';
import type { BadgeTone } from '@agent-office/design-system';
import { useTranslation } from '../../i18n/locale-context';
import type { MessageKey } from '../../i18n/catalog';
import './mission-control.css';
import { isTerminal, RUN_STATUSES, RUN_TASKS, type RunStatus, type RunTask, type RunView } from './runs';

const statusCopy: Record<RunStatus, { readonly label: MessageKey<'missionControl'> | 'runCompleted'; readonly tone: BadgeTone }> = {
  queued: { label: 'queued', tone: 'neutral' },
  running: { label: 'running', tone: 'accent' },
  completed: { label: 'runCompleted', tone: 'good' },
  failed: { label: 'failed', tone: 'bad' },
  canceled: { label: 'canceled', tone: 'neutral' },
};

const taskLabels: Record<RunTask, MessageKey<'common'>> = { research: 'taskResearch', analysis: 'taskAnalysis' };

function useStatusLabel() {
  const t = useTranslation('missionControl');
  const common = useTranslation('common');
  return (status: RunStatus) => {
    const { label } = statusCopy[status];
    return label === 'runCompleted' ? common(label) : t(label);
  };
}

function StatusBadge({ status }: { readonly status: RunStatus }) {
  const statusLabel = useStatusLabel();
  const { tone } = statusCopy[status];
  return <Badge tone={tone}>{statusLabel(status)}</Badge>;
}

function RunDetail({ run }: { readonly run: RunView }) {
  const t = useTranslation('missionControl');
  const common = useTranslation('common');
  return (
    <>
      <PanelHeader><Eyebrow>{t('detail')}</Eyebrow><StatusBadge status={run.status} /></PanelHeader>
      <h2 className="ao-ui-heading">{run.name}</h2>
      {isTerminal(run.status) && <p className="ao-ui-description">{t('terminal')}</p>}
      <Facts className="run-facts" items={[{ label: common('runWorkflow'), value: run.workflow }, { label: t('timeAndCost'), value: t('notMeasured') }]} />
      <h3 className="ao-ui-heading">{t('stepsEvidence')}</h3>
      <ItemList ordered>
        {RUN_TASKS.map((task, index) => (
          <li key={task}><strong>{common(taskLabels[task])}</strong><p className="ao-ui-description">{run.steps[index]?.evidence ?? t('noEvidence')}</p></li>
        ))}
      </ItemList>
    </>
  );
}

export function RunsPanel({ runs }: { readonly runs: readonly RunView[] }) {
  const t = useTranslation('missionControl');
  const statusLabel = useStatusLabel();
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const selected = runs.find((run) => run.runKey === selectedKey);
  // Forget a run that left the list, so it does not come back already selected.
  if (selectedKey !== null && !selected) setSelectedKey(null);

  return (
    <>
      <Panel className="run-summary" aria-label={t('summaryRegion')}>
        <PanelHeader><Eyebrow>{t('summaryHeading')}</Eyebrow></PanelHeader>
        <Facts layout="tiles" items={RUN_STATUSES.map((status) => ({ label: statusLabel(status), value: runs.filter((run) => run.status === status).length }))} />
      </Panel>
      <div className="runs-grid">
        <Panel aria-label={t('listRegion')}>
          <PanelHeader><Eyebrow>{t('listHeading')}</Eyebrow></PanelHeader>
          <ItemList>
            {runs.map((run) => (
              <li key={run.runKey}>
                <Button variant="selection" type="button" aria-pressed={run === selected} onClick={() => { setSelectedKey(run === selected ? null : run.runKey); }}>
                  <span>{run.name}</span><StatusBadge status={run.status} />
                </Button>
              </li>
            ))}
          </ItemList>
        </Panel>
        <Panel aria-label={t('detailRegion')} aria-live="polite">
          {selected ? <RunDetail run={selected} /> : <><PanelHeader><Eyebrow>{t('detail')}</Eyebrow></PanelHeader><h2 className="ao-ui-heading">{t('noSelection')}</h2><p className="ao-ui-description">{t('chooseRun')}</p></>}
        </Panel>
      </div>
    </>
  );
}
