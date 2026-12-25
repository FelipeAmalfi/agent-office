import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { ConnectedApp } from '../../src/app/ConnectedApp';
import type { SpaceContext } from '../../src/features/session/session-port';
import '../../src/styles.css';

/** Test-only page on the dev server, never a build input. The spec injects every value. */
export interface SpaceHarness {
  readonly start: (apiBaseUrl: string) => void;
  readonly setContext: (next: (Omit<SpaceContext, 'accessToken'> & { readonly token: string | null }) | null) => void;
}

let context: SpaceContext | null = null;
const listeners = new Set<() => void>();
const sessionPort = {
  getContext: () => context,
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
};

const harness: SpaceHarness = {
  start: (apiBaseUrl) => {
    const container = document.getElementById('root');
    if (!container) throw new Error('Elemento raiz não encontrado');
    createRoot(container).render(<HashRouter><ConnectedApp apiBaseUrl={apiBaseUrl} allowLoopbackHttp sessionPort={sessionPort} /></HashRouter>);
  },
  setContext: (next) => {
    context = next && { principalKey: next.principalKey, sessionKey: next.sessionKey, spaceId: next.spaceId, accessToken: () => next.token };
    for (const listener of [...listeners]) listener();
  },
};
Object.assign(window, { spaceHarness: harness });
