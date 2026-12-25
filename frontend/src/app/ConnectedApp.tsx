import { useMemo, useSyncExternalStore } from 'react';
import { App } from './App';
import type { SessionPort } from '../features/session/session-port';
import { createSpaceSession } from '../features/session/space-session';

interface ConnectedAppProps {
  readonly apiBaseUrl: string;
  readonly allowLoopbackHttp?: boolean;
  readonly sessionPort: SessionPort;
}

/** Composition for a trusted session adapter. `main.tsx` keeps using `App` until one exists. */
export function ConnectedApp({ apiBaseUrl, allowLoopbackHttp = false, sessionPort }: ConnectedAppProps) {
  const spaceSession = useMemo(
    () => createSpaceSession(sessionPort, { baseUrl: apiBaseUrl, allowLoopbackHttp }),
    [apiBaseUrl, allowLoopbackHttp, sessionPort],
  );
  const session = useSyncExternalStore(spaceSession.subscribe, spaceSession.getState);
  return <App apiBaseUrl={apiBaseUrl} session={session} />;
}
