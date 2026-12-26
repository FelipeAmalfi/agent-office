import { DARK_THEME, LIGHT_THEME } from '@agent-office/design-system';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { App } from '../../src/app/App';
import '../../src/styles.css';
const node = document.getElementById('root');
if (!node) throw new Error('Harness root missing');
const mode = new URLSearchParams(location.search).get('theme');
const theme = mode === 'dark' ? DARK_THEME : mode === 'custom'
  ? { ...LIGHT_THEME, colors: { ...LIGHT_THEME.colors, primary: '#194DAB' } }
  : mode === 'invisible-focus' ? { ...LIGHT_THEME, colors: { ...LIGHT_THEME.colors, primaryContainer: LIGHT_THEME.colors.focus, onPrimaryContainer: '#FFFFFF' } }
  : mode === 'invalid' ? { ...LIGHT_THEME, colors: { ...LIGHT_THEME.colors, primary: '#FFFFFF' } } : LIGHT_THEME;
createRoot(node).render(<HashRouter><p>Harness sintético AO026 · somente shell e Home nesta etapa.</p><App theme={theme} /></HashRouter>);
