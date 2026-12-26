import { parseSpaceDetails } from '../../domain/space';
import type { SpaceDetails } from '../../domain/space';
import { isDataRecord, ownData } from '../../domain/data-record';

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
  | { readonly kind: 'available'; readonly space: SpaceDetails }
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

/**
 * Rebuilds an outcome from what an adapter really resolved, since types do not hold at run time.
 * Corrupt data is a plain failure: it proves nothing about the session, so it never rejects one.
 */
export function parseOutcome(value: unknown): SpaceReadOutcome {
  if (!isDataRecord(value)) return { kind: 'failed' };
  const kind = ownData(value, 'kind');
  if (kind === 'available') {
    const space = parseSpaceDetails(ownData(value, 'space'));
    if (space) return { kind: 'available', space };
  }
  if (kind === 'session-rejected') {
    const confirmed = ownData(value, 'confirmed');
    if (typeof confirmed === 'boolean') return { kind: 'session-rejected', confirmed };
  }
  return { kind: kind === 'not-available' ? 'not-available' : 'failed' };
}
