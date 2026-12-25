import type { SessionState } from './session';
import type { SessionPort, SpaceContext } from './session-port';

/** Reaching this many rejected sign-ins blocks the port until a page reload instead of forgetting one. */
export const MAX_REJECTED_SESSIONS = 64;

/** Scoped to the port instance, so it outlives remounts. Holds opaque keys, never a token. */
const rejectedByPort = new WeakMap<SessionPort, Map<string, SessionState>>();

type Identity = Pick<SpaceContext, 'principalKey' | 'sessionKey'>;
const keyOf = ({ principalKey, sessionKey }: Identity) => JSON.stringify([principalKey, sessionKey]);

export function rejectSession(port: SessionPort, identity: Identity, state: SessionState): void {
  const rejected = rejectedByPort.get(port) ?? new Map<string, SessionState>();
  rejectedByPort.set(port, rejected);
  if (rejected.size < MAX_REJECTED_SESSIONS) rejected.set(keyOf(identity), state);
}

/** The state to show for a rejected session, or undefined when it may still be used. */
export function rejectionOf(port: SessionPort, identity: Identity): SessionState | undefined {
  const rejected = rejectedByPort.get(port);
  if (!rejected) return undefined;
  return rejected.get(keyOf(identity)) ?? (rejected.size >= MAX_REJECTED_SESSIONS ? { kind: 'error' } : undefined);
}
