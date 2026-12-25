import { useState } from 'react';
import { isTerminal, RUN_STATUSES, RUN_TASKS, type RunStatus, type RunTask, type RunView } from './runs';

const statusCopy: Record<RunStatus, { readonly label: string; readonly tone: string }> = {
  queued: { label: 'Na fila', tone: ' badge--neutral' },
  running: { label: 'Em execução', tone: '' },
  completed: { label: 'Concluída', tone: ' badge--good' },
  failed: { label: 'Falhou', tone: ' badge--bad' },
  canceled: { label: 'Cancelada', tone: ' badge--neutral' },
};

const taskLabels: Record<RunTask, string> = { research: 'Pesquisa', analysis: 'Análise' };

function StatusBadge({ status }: { readonly status: RunStatus }) {
  const { label, tone } = statusCopy[status];
  return <span className={`badge${tone}`}>{label}</span>;
}

function RunDetail({ run }: { readonly run: RunView }) {
  return (
    <>
      <div className="panel__header"><p className="eyebrow">DETALHE</p><StatusBadge status={run.status} /></div>
      <h2 className="run-name">{run.name}</h2>
      {isTerminal(run.status) && <p>Estado final: esta execução não avança mais.</p>}
      <dl className="run-facts">
        <div><dt>Fluxo</dt><dd>{run.workflow}</dd></div>
        <div><dt>Tempo e custo</dt><dd>Não medidos</dd></div>
      </dl>
      <h3>Etapas e evidências</h3>
      <ol className="run-steps">
        {RUN_TASKS.map((task, index) => (
          <li key={task}><strong>{taskLabels[task]}</strong><p>{run.steps[index]?.evidence ?? 'Sem evidência registrada'}</p></li>
        ))}
      </ol>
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
      <section className="panel run-summary" aria-label="Resumo da lista">
        <div className="panel__header"><p className="eyebrow">NESTA LISTA</p></div>
        <dl>
          {RUN_STATUSES.map((status) => (
            <div key={status}><dt>{statusCopy[status].label}</dt><dd>{runs.filter((run) => run.status === status).length}</dd></div>
          ))}
        </dl>
      </section>
      <div className="runs-grid">
        <section className="panel" aria-label="Lista de execuções">
          <div className="panel__header"><p className="eyebrow">EXECUÇÕES</p></div>
          <ul className="run-list">
            {runs.map((run) => (
              <li key={run.runKey}>
                <button type="button" className="run-row" aria-pressed={run === selected} onClick={() => { setSelectedKey(run === selected ? null : run.runKey); }}>
                  <span className="run-name">{run.name}</span><StatusBadge status={run.status} />
                </button>
              </li>
            ))}
          </ul>
        </section>
        <section className="panel" aria-label="Detalhe da execução" aria-live="polite">
          {selected ? <RunDetail run={selected} /> : <><div className="panel__header"><p className="eyebrow">DETALHE</p></div><h2>Nenhuma execução selecionada</h2><p>Escolha uma execução da lista para ver etapas e evidências.</p></>}
        </section>
      </div>
    </>
  );
}
