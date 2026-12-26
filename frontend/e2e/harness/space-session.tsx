import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { ConnectedApp } from '../../src/app/ConnectedApp';
import type { SpaceContext } from '../../src/features/session/session-port';
import '../../src/document.css';

/** Test-only page on the dev server, never a build input. The spec injects every value. */
export interface SpaceHarness {
  readonly start: (apiBaseUrl: string) => void;
  /** Unmounts the app and mounts it again with the same port. */
  readonly remount: () => void;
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

let root: Root | undefined;
let base = '';
function mount() {
  const container = document.getElementById('root');
  if (!container) throw new Error('Elemento raiz não encontrado');
  root = createRoot(container);
  root.render(<HashRouter><ConnectedApp apiBaseUrl={base} allowLoopbackHttp sessionPort={sessionPort} /></HashRouter>);
}

const harness: SpaceHarness = {
  start: (apiBaseUrl) => { base = apiBaseUrl; mount(); },
  remount: () => { root?.unmount(); mount(); },
  setContext: (next) => {
    context = next && { principalKey: next.principalKey, sessionKey: next.sessionKey, spaceId: next.spaceId, accessToken: () => next.token };
    for (const listener of [...listeners]) listener();
  },
};
Object.assign(window, { spaceHarness: harness });
