import type { BudgetPreference } from '../../domain/budget';

/** What the UI needs from one Space the backend already authorized. View model, not a contract type. */
export interface SpaceView {
  /** Opaque, stable presentation identity, unique per Space; never a credential or display name. */
  readonly spaceKey: string;
  readonly displayName: string;
  readonly budget: BudgetPreference;
}

/**
 * Presentation state only: holding `authorized` grants nothing. The backend decides access on
 * every request, and Space data exists only in that variant so no other state can render it.
 */
export type SessionState =
  | { readonly kind: 'unavailable' }
  | { readonly kind: 'unauthenticated' }
  | { readonly kind: 'authorization-pending' }
  | { readonly kind: 'authorization-denied' }
  | { readonly kind: 'error' }
  | { readonly kind: 'authorized'; readonly space: SpaceView };

export type BlockedSessionKind = Exclude<SessionState['kind'], 'authorized'>;

/** The contract has no session operation yet, so this is the only state the real app can claim. */
export const SESSION_UNAVAILABLE: SessionState = { kind: 'unavailable' };
