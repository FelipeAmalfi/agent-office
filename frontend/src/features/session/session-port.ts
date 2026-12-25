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
 *
 * - Notify on logout and on any principal, session, Space or token change, including token loss.
 * - Use a new, never reused `sessionKey` for every sign-in. A 401 rejects that principal and session
 *   for as long as this port instance lives, across Spaces, token rotation and remounts.
 * - Keep one port instance per page: a new instance starts with no memory of rejected sessions.
 * - Rotating to another valid token under the same keys keeps the current data and any read in
 *   flight; the new token is used by the next read.
 */
export interface SessionPort {
  /** Null means signed out. */
  readonly getContext: () => SpaceContext | null;
  readonly subscribe: (listener: () => void) => () => void;
}
