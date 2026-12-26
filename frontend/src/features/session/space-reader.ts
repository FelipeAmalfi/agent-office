import type { SpaceView } from './session';

export interface SpaceReadRequest {
  readonly spaceId: string;
  /** Lent for this one read. Never keep, log or return it. */
  readonly accessToken: string;
  /** Aborted when the answer no longer matters: superseded, timed out or unobserved. */
  readonly signal: AbortSignal;
}

/** What a read means to the session. Carries no server text, status, header or cause. */
export type SpaceReadOutcome =
  /** Exactly the requested Space, already validated. */
  | { readonly kind: 'available'; readonly space: Omit<SpaceView, 'spaceKey'> }
  /** The session was refused. `confirmed` is false when the refusal itself could not be verified. */
  | { readonly kind: 'session-rejected'; readonly confirmed: boolean }
  | { readonly kind: 'not-available' }
  | { readonly kind: 'failed' };

/** Reading port owned by the session feature; adapters live outside it. */
export interface SpaceReader {
  /** Whether the token could be sent at all. Local check: grants nothing and sends nothing. */
  readonly acceptsToken: (accessToken: unknown) => accessToken is string;
  /** One attempt, no retry. */
  readonly read: (request: SpaceReadRequest) => Promise<SpaceReadOutcome>;
}
