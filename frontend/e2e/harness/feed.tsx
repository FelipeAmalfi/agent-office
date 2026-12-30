import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { App } from '../../src/app/App';
import { demoSessions } from '../../src/demo/fixtures';
import type { RunsState } from '../../src/features/mission-control/model';
import '../../src/document.css';

/** Test-only dev entry: stress synthetic evidence length and escaped display; never a production build input. */
const runs: RunsState = { kind: 'ready', scopeKey: 'demo-a', runs: [{
  runKey: 'test-long-result', name: 'w'.repeat(120), workflow: 'synthetic-two-specialists@1', status: 'completed',
  steps: [{ task: 'research', evidence: 'x'.repeat(1024) }, { task: 'analysis', evidence: '<img src=x onerror=alert(1)> https://example.invalid/synthetic' }],
}] };
const root = document.getElementById('root');
if (!root) throw new Error('Elemento raiz não encontrado');
createRoot(root).render(<HashRouter><aside>Harness sintético de teste; sem fontes reais.</aside><App session={demoSessions.authorized.session} runs={runs} /></HashRouter>);
