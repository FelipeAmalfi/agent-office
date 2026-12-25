import { useState } from 'react';
import { App } from '../app/App';
import { demoSessions, parseDemoKey } from './fixtures';

/** Development-only viewer. Its entry (demo.html) is not an input of the production build. */
export function DemoApp() {
  const [key, setKey] = useState(() => parseDemoKey(new URLSearchParams(window.location.search).get('estado')));

  function select(value: string) {
    const next = parseDemoKey(value);
    const url = new URL(window.location.href);
    url.searchParams.set('estado', next);
    window.history.replaceState(window.history.state, '', url);
    setKey(next);
  }

  return (
    <>
      <aside className="demo-banner" aria-label="Modo demonstração">
        <p><strong>Modo demonstração.</strong> Dados sintéticos, sem login, API ou acesso real.</p>
        <label>
          Estado
          <select name="demo-state" value={key} onChange={(event) => { select(event.target.value); }}>
            {Object.entries(demoSessions).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      </aside>
      <App session={demoSessions[key].session} />
    </>
  );
}
