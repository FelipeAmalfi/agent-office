import { useState } from 'react';
import { Label, LIGHT_THEME, Select, ThemeScope } from '@agent-office/design-system';
import type { ThemeConfig } from '@agent-office/design-system';
import { App } from '../app/App';
import { KnowledgePreview } from './knowledge/KnowledgePreview';
import { PlanningPreview } from './planning/PlanningPreview';
import { ProjectsPreview } from './projects/ProjectsPreview';
import { AgentsPreview } from './agents/AgentsPreview';
import { ApprovalsPreview } from './approvals/ApprovalsPreview';
import { SettingsPreview } from './settings/SettingsPreview';
import './demo.css';
import { demoSessions, parseDemoKey } from './fixtures';
import { demoRunsFor, demoRunsLabels, parseDemoRunsKey } from './run-fixtures';

function readParam(name: string) {
  return new URLSearchParams(window.location.search).get(name);
}

function writeParam(name: string, value: string) {
  const url = new URL(window.location.href);
  url.searchParams.set(name, value);
  window.history.replaceState(window.history.state, '', url);
}

/** Development-only viewer. Its entry (demo.html) is not an input of the production build. */
export function DemoApp({ theme = LIGHT_THEME }: { readonly theme?: ThemeConfig }) {
  const view = new URLSearchParams(window.location.search).getAll('vista');
  if (view.length === 1 && view[0] === 'whiteboard') return <PlanningPreview theme={theme} />;
  if (view.length === 1 && view[0] === 'conhecimento') return <KnowledgePreview theme={theme} />;
  if (view.length === 1 && view[0] === 'projetos') return <ProjectsPreview theme={theme} />;
  if (view.length === 1 && view[0] === 'agentes') return <AgentsPreview theme={theme} />;
  if (view.length === 1 && view[0] === 'aprovacoes') return <ApprovalsPreview theme={theme} />;
  if (view.length === 1 && view[0] === 'configuracoes') return <SettingsPreview theme={theme} />;
  return <ExistingDemo theme={theme} />;
}

function ExistingDemo({ theme }: { readonly theme: ThemeConfig }) {
  const [key, setKey] = useState(() => parseDemoKey(readParam('estado')));
  const [runsKey, setRunsKey] = useState(() => parseDemoRunsKey(readParam('execucoes')));

  function select(value: string) {
    const next = parseDemoKey(value);
    writeParam('estado', next);
    setKey(next);
  }

  function selectRuns(value: string) {
    const next = parseDemoRunsKey(value);
    writeParam('execucoes', next);
    setRunsKey(next);
  }

  return (
    <ThemeScope theme={theme}>
      <aside className="demo-banner" aria-label="Modo demonstração">
        <p><strong>Modo demonstração.</strong> Dados sintéticos, sem login, API ou acesso real.</p>
        <Label>
          Estado
          <Select name="demo-state" value={key} onChange={(event) => { select(event.target.value); }}>
            {Object.entries(demoSessions).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        </Label>
        <Label>
          Execuções
          <Select name="demo-runs" value={runsKey} onChange={(event) => { selectRuns(event.target.value); }}>
            {Object.entries(demoRunsLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        </Label>
      </aside>
      {/* Blocked sessions still receive the chosen runs, to show that the page refuses them. */}
      <App theme={theme} session={demoSessions[key].session} runs={demoRunsFor(runsKey, key === 'authorized-second' ? 'demo-b' : 'demo-a')} />
    </ThemeScope>
  );
}
