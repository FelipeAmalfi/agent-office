import type { SpaceResponse } from '../api/space';
import type { SessionPort, SpaceContext } from '../features/session/session-port';

/** Synthetic values for tests only. The tokens have the right shape and no signature or meaning. */
export const SPACE_A = '11111111-1111-4111-8111-111111111111';
export const SPACE_B = '22222222-2222-4222-9222-222222222222';
export const TOKEN_A = 'synthetic.token.a';
export const API = 'https://api.example.test';

export function spaceBody(id = SPACE_A, overrides: Partial<SpaceResponse> = {}): SpaceResponse {
  return { id, displayName: 'Space sintético', budget: { currency: 'BRL', limitMinor: 15_000 }, ...overrides };
}

export function jsonResponse(body: unknown, init: { status?: number; headers?: Record<string, string> } = {}) {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...init.headers },
  });
}

/** Contract headers for an error; override them to build violations. */
export function problemResponse(status: number, headers: Record<string, string> = {}) {
  return jsonResponse({ type: 'about:blank', title: 'server detail', status, code: 'X' }, {
    status,
    headers: { 'Content-Type': 'application/problem+json', ...(status === 401 ? { 'WWW-Authenticate': 'Bearer' } : {}), ...headers },
  });
}

export function contextFor(overrides: Partial<SpaceContext> = {}): SpaceContext {
  return { principalKey: 'principal-a', sessionKey: 'session-a', spaceId: SPACE_A, accessToken: () => TOKEN_A, ...overrides };
}

export function fakePort(initial: SpaceContext | null) {
  let context = initial;
  const listeners = new Set<() => void>();
  const port: SessionPort = {
    getContext: () => context,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
  return {
    port,
    listeners,
    setSilently: (next: SpaceContext | null) => { context = next; },
    set: (next: SpaceContext | null) => {
      context = next;
      for (const listener of [...listeners]) listener();
    },
  };
}
