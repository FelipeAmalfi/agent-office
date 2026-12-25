import { readSpace, type SpaceApiConfig, type SpaceResult } from '../../api/space';
import type { SessionState } from './session';
import type { SessionPort, SpaceContext } from './session-port';

export const SPACE_TIMEOUT_MS = 5000;

const PENDING: SessionState = { kind: 'authorization-pending' };
const UNAUTHENTICATED: SessionState = { kind: 'unauthenticated' };
const DENIED: SessionState = { kind: 'authorization-denied' };
const FAILED: SessionState = { kind: 'error' };

export interface SpaceSession {
  readonly getState: () => SessionState;
  readonly subscribe: (listener: () => void) => () => void;
}

function isSameContext(a: SpaceContext | null, b: SpaceContext | null): boolean {
  if (!a || !b) return a === b;
  return a.principalKey === b.principalKey && a.sessionKey === b.sessionKey && a.spaceId === b.spaceId;
}

function toState(result: SpaceResult, load: number): SessionState {
  switch (result.kind) {
    case 'space': {
      const { id, displayName, budget } = result.space;
      // The load number keeps a draft from surviving a principal or session change on the same Space.
      return { kind: 'authorized', space: { spaceKey: `${String(load)}:${id}`, displayName, budget } };
    }
    case 'unauthenticated': return UNAUTHENTICATED;
    case 'not-available': return DENIED;
    case 'failed': return FAILED;
  }
}

/** Reads the Space of the current context while observed; keeps nothing once unobserved. */
export function createSpaceSession(port: SessionPort, config: SpaceApiConfig): SpaceSession {
  const listeners = new Set<() => void>();
  const restingState = () => (port.getContext() ? PENDING : UNAUTHENTICATED);
  let state = restingState();
  let context: SpaceContext | null = null;
  let loads = 0;
  let cancelLoad: (() => void) | undefined;
  let leavePort: (() => void) | undefined;

  function publish(next: SessionState) {
    if (next === state) return;
    state = next;
    for (const listener of [...listeners]) listener();
  }

  function startLoad(target: SpaceContext) {
    const load = ++loads;
    const controller = new AbortController();
    const finish = (next: SessionState) => {
      if (controller.signal.aborted) return;
      cancelLoad?.();
      // Also covers an adapter that changed context without notifying.
      if (isSameContext(port.getContext(), target)) publish(next);
      else sync();
    };
    const timeout = setTimeout(() => { finish(FAILED); }, SPACE_TIMEOUT_MS);
    cancelLoad = () => {
      cancelLoad = undefined;
      clearTimeout(timeout);
      controller.abort();
    };
    void readSpace(config, { spaceId: target.spaceId, accessToken: target.accessToken, signal: controller.signal })
      .then((result) => { finish(toState(result, load)); });
  }

  function sync() {
    const next = port.getContext();
    if (next && isSameContext(next, context)) return;
    cancelLoad?.();
    context = next && { ...next };
    if (context) startLoad(context);
    publish(context ? PENDING : UNAUTHENTICATED);
  }

  function stop() {
    leavePort?.();
    leavePort = undefined;
    cancelLoad?.();
    context = null;
    state = restingState();
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      if (listeners.size === 1) {
        leavePort = port.subscribe(sync);
        sync();
      }
      return () => {
        if (listeners.delete(listener) && listeners.size === 0) stop();
      };
    },
  };
}
