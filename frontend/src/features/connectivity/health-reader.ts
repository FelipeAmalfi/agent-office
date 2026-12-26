export type HealthStatus = 'available' | 'configuration' | 'response' | 'unavailable';

/** What a liveness read means to the screen. Carries no URL, HTTP detail or cause. */
export interface HealthOutcome {
  readonly status: HealthStatus;
}

/** Reading port owned by the connectivity feature; adapters live outside it. */
export interface HealthReader {
  /** One anonymous attempt, no retry. The signal aborts once the answer no longer matters. */
  readonly read: (signal: AbortSignal) => Promise<HealthOutcome>;
}

/** The `status` a plain record itself holds as data. Reads its descriptor, so no getter ever runs. */
function ownStatus(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return undefined;
  return Object.getOwnPropertyDescriptor(value, 'status')?.value;
}

/**
 * Rebuilds an outcome from what an adapter really resolved, since types do not hold at run time.
 * Anything outside the port is a plain `unavailable`.
 */
function parseOutcome(value: unknown): HealthOutcome {
  const status = ownStatus(value);
  switch (status) {
    case 'available':
    case 'configuration':
    case 'response': return { status };
    default: return { status: 'unavailable' };
  }
}

/** Never throws. The error of a reader that breaks its contract is dropped: it may quote the URL. */
export async function readHealth(reader: HealthReader, signal: AbortSignal): Promise<HealthOutcome> {
  try {
    return parseOutcome(await reader.read(signal));
  } catch {
    return { status: 'unavailable' };
  }
}
