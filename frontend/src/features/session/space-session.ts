import { rejectionOf, rejectSession } from './rejected-sessions';
import type { SessionState } from './session';
import type { SessionPort, SpaceContext } from './session-port';
import { parseOutcome } from './space-reader';
import type { SpaceReader, SpaceReadOutcome, SpaceReadRequest } from './space-reader';

export const SPACE_TIMEOUT_MS = 5000;

const PENDING: SessionState = { kind: 'authorization-pending' };
const UNAUTHENTICATED: SessionState = { kind: 'unauthenticated' };
const DENIED: SessionState = { kind: 'authorization-denied' };
const FAILED: SessionState = { kind: 'error' };

export interface SpaceSession {
  readonly getState: () => SessionState;
  readonly subscribe: (listener: () => void) => () => void;
}

type Target = Omit<SpaceContext, 'accessToken'>;
type Access =
  | { readonly usable: true; readonly target: Target; readonly accessToken: string }
  | { readonly usable: false; readonly state: SessionState };

/** Asks the port afresh. A missing or malformed token and a failing callback all mean signed out. */
function readAccess(port: SessionPort, reader: SpaceReader): Access {
  try {
    const context = port.getContext();
    if (!context) return { usable: false, state: UNAUTHENTICATED };
    const { principalKey, sessionKey, spaceId } = context;
    const target = { principalKey, sessionKey, spaceId };
    const rejection = rejectionOf(port, target);
    if (rejection) return { usable: false, state: rejection };
    const accessToken = context.accessToken();
    return reader.acceptsToken(accessToken) ? { usable: true, target, accessToken } : { usable: false, state: UNAUTHENTICATED };
  } catch {
    // Dropped on purpose: an adapter error may quote the token.
    return { usable: false, state: UNAUTHENTICATED };
  }
}

/** A reader that breaks its contract is a plain failure. Its error is dropped: it may quote the token. */
async function readOnce(reader: SpaceReader, request: SpaceReadRequest): Promise<SpaceReadOutcome> {
  try {
    return parseOutcome(await reader.read(request));
  } catch {
    return { kind: 'failed' };
  }
}

function isSameTarget(a: Target, b: Target | null): boolean {
  return b !== null && a.principalKey === b.principalKey && a.sessionKey === b.sessionKey && a.spaceId === b.spaceId;
}

function toState(outcome: SpaceReadOutcome, spaceId: string, load: number): SessionState {
  switch (outcome.kind) {
    case 'available': {
      const { displayName, budget } = outcome.space;
      // The load number keeps a draft from surviving a principal or session change on the same Space.
      return { kind: 'authorized', space: { spaceKey: `${String(load)}:${spaceId}`, displayName, budget } };
    }
    case 'session-rejected': return outcome.confirmed ? UNAUTHENTICATED : FAILED;
    case 'not-available': return DENIED;
    case 'failed': return FAILED;
  }
}

/** Reads the Space of the current context while observed; keeps no Space data once unobserved. */
export function createSpaceSession(port: SessionPort, reader: SpaceReader): SpaceSession {
  const listeners = new Set<() => void>();
  const restingState = () => {
    const access = readAccess(port, reader);
    return access.usable ? PENDING : access.state;
  };
  let state = restingState();
  let current: Target | null = null;
  let loads = 0;
  // An adapter whose subscribe or unsubscribe failed may still call back; those calls are ignored.
  let observing = false;
  let cancelLoad: (() => void) | undefined;
  let leavePort: (() => void) | undefined;

  function publish(next: SessionState) {
    if (next === state) return;
    state = next;
    for (const listener of [...listeners]) listener();
  }

  function startLoad(target: Target, accessToken: string) {
    const load = ++loads;
    const controller = new AbortController();
    const finish = (outcome: SpaceReadOutcome) => {
      // Superseded reads change nothing, not even with a late 401.
      if (controller.signal.aborted) return;
      cancelLoad?.();
      const next = toState(outcome, target.spaceId, load);
      if (outcome.kind === 'session-rejected') rejectSession(port, target, next);
      // Asking again also covers an adapter that changed context or lost the token without notifying.
      const access = readAccess(port, reader);
      if (access.usable && isSameTarget(access.target, target)) publish(next);
      else sync();
    };
    const timeout = setTimeout(() => { finish({ kind: 'failed' }); }, SPACE_TIMEOUT_MS);
    cancelLoad = () => {
      cancelLoad = undefined;
      clearTimeout(timeout);
      controller.abort();
    };
    void readOnce(reader, { spaceId: target.spaceId, accessToken, signal: controller.signal }).then(finish);
  }

  function sync() {
    if (!observing) return;
    const access = readAccess(port, reader);
    if (access.usable && isSameTarget(access.target, current)) return;
    cancelLoad?.();
    if (access.usable) {
      current = access.target;
      startLoad(access.target, access.accessToken);
      publish(PENDING);
    } else {
      current = null;
      publish(access.state);
    }
  }

  function start() {
    try {
      leavePort = port.subscribe(sync);
    } catch {
      // Without notifications a logout could go unseen, so nothing is read.
      publish(FAILED);
      return;
    }
    observing = true;
    sync();
  }

  function stop() {
    observing = false;
    cancelLoad?.();
    current = null;
    try { leavePort?.(); } catch { /* Everything was already purged above. */ }
    leavePort = undefined;
    state = restingState();
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      if (listeners.size === 1) start();
      return () => {
        if (listeners.delete(listener) && listeners.size === 0) stop();
      };
    },
  };
}
