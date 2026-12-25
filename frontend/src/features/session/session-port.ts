/** One authenticated principal and session looking at one Space it already knows. */
export interface SpaceContext {
  /** Opaque keys that only detect a change of principal or session. They grant nothing. */
  readonly principalKey: string;
  readonly sessionKey: string;
  readonly spaceId: string;
  /** Ephemeral in-memory access token of this same session, or null when there is none. */
  readonly accessToken: () => string | null;
}

/**
 * Boundary for a future trusted session adapter. No adapter exists yet, so the real app has no port.
 * The adapter must notify on logout and on any principal, session or Space change, and must use a
 * new `sessionKey` after signing in again: a rejected session is never retried.
 */
export interface SessionPort {
  /** Null means signed out. */
  readonly getContext: () => SpaceContext | null;
  readonly subscribe: (listener: () => void) => () => void;
}
