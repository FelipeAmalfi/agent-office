import { useState } from 'react';
import { Badge, Button, Eyebrow, Facts, ItemList, Panel, PanelHeader } from '@agent-office/design-system';
import type { BadgeTone } from '@agent-office/design-system';
import './mission-control.css';
import { isTerminal, RUN_STATUSES, RUN_TASKS, type RunStatus, type RunTask, type RunView } from './runs';

const statusCopy: Record<RunStatus, { readonly label: string; readonly tone: BadgeTone }> = {
  queued: { label: 'Na fila', tone: 'neutral' },
  running: { label: 'Em execução', tone: 'accent' },
  completed: { label: 'Concluída', tone: 'good' },
  failed: { label: 'Falhou', tone: 'bad' },
  canceled: { label: 'Cancelada', tone: 'neutral' },
};

const taskLabels: Record<RunTask, string> = { research: 'Pesquisa', analysis: 'Análise' };

function StatusBadge({ status }: { readonly status: RunStatus }) {
  const { label, tone } = statusCopy[status];
  return <Badge tone={tone}>{label}</Badge>;
}

function RunDetail({ run }: { readonly run: RunView }) {
  return (
    <>
      <PanelHeader><Eyebrow>DETALHE</Eyebrow><StatusBadge status={run.status} /></PanelHeader>
      <h2 className="ao-ui-heading">{run.name}</h2>
      {isTerminal(run.status) && <p className="ao-ui-description">Estado final: esta execução não avança mais.</p>}
      <Facts className="run-facts" items={[{ label: 'Fluxo', value: run.workflow }, { label: 'Tempo e custo', value: 'Não medidos' }]} />
      <h3 className="ao-ui-heading">Etapas e evidências</h3>
      <ItemList ordered>
        {RUN_TASKS.map((task, index) => (
          <li key={task}><strong>{taskLabels[task]}</strong><p className="ao-ui-description">{run.steps[index]?.evidence ?? 'Sem evidência registrada'}</p></li>
        ))}
      </ItemList>
    </>
  );
}

export function RunsPanel({ runs }: { readonly runs: readonly RunView[] }) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const selected = runs.find((run) => run.runKey === selectedKey);
  // Forget a run that left the list, so it does not come back already selected.
  if (selectedKey !== null && !selected) setSelectedKey(null);

  return (
    <>
      <Panel className="run-summary" aria-label="Resumo da lista">
        <PanelHeader><Eyebrow>NESTA LISTA</Eyebrow></PanelHeader>
        <Facts layout="tiles" items={RUN_STATUSES.map((status) => ({ label: statusCopy[status].label, value: runs.filter((run) => run.status === status).length }))} />
      </Panel>
      <div className="runs-grid">
        <Panel aria-label="Lista de execuções">
          <PanelHeader><Eyebrow>EXECUÇÕES</Eyebrow></PanelHeader>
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
        <Panel aria-label="Detalhe da execução" aria-live="polite">
          {selected ? <RunDetail run={selected} /> : <><PanelHeader><Eyebrow>DETALHE</Eyebrow></PanelHeader><h2 className="ao-ui-heading">Nenhuma execução selecionada</h2><p className="ao-ui-description">Escolha uma execução da lista para ver etapas e evidências.</p></>}
        </Panel>
      </div>
    </>
  );
}
