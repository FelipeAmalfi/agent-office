import { DARK_THEME, LIGHT_THEME } from '@agent-office/design-system';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { App } from '../../src/app/App';
import { DemoApp } from '../../src/demo/DemoApp';
import { demoSessions, parseDemoKey } from '../../src/demo/fixtures';
import { demoRunsFor, parseDemoRunsKey } from '../../src/demo/run-fixtures';
import '../../src/document.css';
const node = document.getElementById('root');
if (!node) throw new Error('Harness root missing');
const params = new URLSearchParams(location.search);
const mode = params.get('theme');
const session = demoSessions[parseDemoKey(params.get('session'))].session;
const runs = demoRunsFor(parseDemoRunsKey(params.get('runs')), 'demo-a');
const theme = mode === 'dark' ? DARK_THEME : mode === 'custom'
  ? { ...LIGHT_THEME, colors: { ...LIGHT_THEME.colors, primary: '#194DAB' } }
  : mode === 'warning-focus-collision' ? { ...LIGHT_THEME, colors: { ...LIGHT_THEME.colors, warningContainer: LIGHT_THEME.colors.focus, onWarningContainer: '#FFFFFF' } }
  : mode === 'invisible-focus' ? { ...LIGHT_THEME, colors: { ...LIGHT_THEME.colors, primaryContainer: LIGHT_THEME.colors.focus, onPrimaryContainer: '#FFFFFF' } }
  : mode === 'invalid' ? { ...LIGHT_THEME, colors: { ...LIGHT_THEME.colors, primary: '#FFFFFF' } } : LIGHT_THEME;
createRoot(node).render(<HashRouter><p>Harness sintético AO026 · prévia de regiões migradas.</p>{params.get('demo') === '1' ? <DemoApp theme={theme} /> : <App theme={theme} session={session} runs={runs} />}</HashRouter>);
