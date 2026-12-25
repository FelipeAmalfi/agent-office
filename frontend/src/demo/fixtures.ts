import type { SessionState } from '../features/session/session';

/** Synthetic states for tests and demo.html only. Never import from application code. */
export const demoSessions = {
  unavailable: { label: 'Sessão indisponível', session: { kind: 'unavailable' } },
  unauthenticated: { label: 'Não autenticada', session: { kind: 'unauthenticated' } },
  'authorization-pending': { label: 'Autorização pendente', session: { kind: 'authorization-pending' } },
  'authorization-denied': { label: 'Autorização negada', session: { kind: 'authorization-denied' } },
  error: { label: 'Erro de verificação', session: { kind: 'error' } },
  authorized: {
    label: 'Space sintético',
    session: { kind: 'authorized', space: { spaceKey: 'demo-a', displayName: 'Space fictício de demonstração', budget: { currency: 'BRL', limitMinor: 15_000 } } },
  },
  'authorized-second': {
    label: 'Space sintético alternativo',
    session: { kind: 'authorized', space: { spaceKey: 'demo-b', displayName: 'Space fictício de demonstração', budget: { currency: 'BRL', limitMinor: 15_000 } } },
  },
} as const satisfies Record<SessionState['kind'] | 'authorized-second', { readonly label: string; readonly session: SessionState }>;

export type DemoKey = keyof typeof demoSessions;

export function parseDemoKey(value: string | null): DemoKey {
  return value !== null && Object.hasOwn(demoSessions, value) ? value as DemoKey : 'unavailable';
}
