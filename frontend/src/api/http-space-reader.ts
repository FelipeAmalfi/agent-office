import type { SpaceReader, SpaceReadOutcome } from '../features/session/space-reader';
import { isAccessToken, readSpace, type SpaceApiConfig, type SpaceResult } from './space';

function toOutcome(result: SpaceResult): SpaceReadOutcome {
  switch (result.kind) {
    case 'space': {
      const { displayName, budget } = result.space;
      return { kind: 'available', space: { displayName, budget } };
    }
    case 'rejected': return { kind: 'session-rejected', confirmed: result.conformant };
    case 'not-available': return { kind: 'not-available' };
    case 'failed': return { kind: 'failed' };
  }
}

/** Adapts the validated HTTP client to the session's reading port. Holds configuration, never a token. */
export function createHttpSpaceReader(config: SpaceApiConfig): SpaceReader {
  return {
    acceptsToken: isAccessToken,
    read: async (request) => toOutcome(await readSpace(config, request)),
  };
}
