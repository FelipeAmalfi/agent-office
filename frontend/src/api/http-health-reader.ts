import type { HealthOutcome, HealthReader } from '../features/connectivity/health-reader';
import { fetchHealth, HealthError } from './health';

/** Adapts the HTTP health client to the connectivity port. The URL comes from trusted configuration. */
export function createHttpHealthReader(baseUrl: string): HealthReader {
  return {
    async read(signal): Promise<HealthOutcome> {
      try {
        await fetchHealth(baseUrl, signal);
        return { status: 'available' };
      } catch (error) {
        return { status: error instanceof HealthError ? error.kind : 'unavailable' };
      }
    },
  };
}
