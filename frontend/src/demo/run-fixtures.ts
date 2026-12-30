import type { RunView, RunsState } from '../features/mission-control/model';

/** Synthetic runs for tests and demo.html only. Never import from application code. */
const workflow = 'synthetic-two-specialists@1';

const runsA: readonly RunView[] = [
  {
    runKey: 'demo-run-1', name: 'Execução fictícia 1', workflow, status: 'completed',
    steps: [
      { task: 'research', evidence: 'Evidência fictícia A de pesquisa' },
      { task: 'analysis', evidence: 'Evidência fictícia A de análise' },
    ],
  },
  { runKey: 'demo-run-2', name: 'Execução fictícia 2', workflow, status: 'running', steps: [{ task: 'research', evidence: 'Evidência fictícia A parcial' }] },
  { runKey: 'demo-run-3', name: 'Execução fictícia 3', workflow, status: 'queued', steps: [] },
  { runKey: 'demo-run-4', name: 'Execução fictícia 4', workflow, status: 'failed', steps: [{ task: 'research', evidence: 'Evidência fictícia A antes da falha' }] },
  { runKey: 'demo-run-5', name: 'Execução fictícia 5', workflow, status: 'canceled', steps: [] },
];

/** Same run keys and names as Space A on purpose: only the scope and the evidence differ. */
const runsB: readonly RunView[] = [
  { runKey: 'demo-run-1', name: 'Execução fictícia 1', workflow, status: 'running', steps: [{ task: 'research', evidence: 'Evidência fictícia B de pesquisa' }] },
  { runKey: 'demo-run-2', name: 'Execução fictícia 2', workflow, status: 'queued', steps: [] },
];

export const demoReadyA = { kind: 'ready', scopeKey: 'demo-a', runs: runsA } as const satisfies RunsState;
export const demoReadyB = { kind: 'ready', scopeKey: 'demo-b', runs: runsB } as const satisfies RunsState;

export const demoRunsLabels = {
  unavailable: 'Indisponíveis',
  empty: 'Lista vazia',
  error: 'Erro de leitura',
  ready: 'Lista sintética',
  mismatch: 'Lista de outro Space',
} as const;

export type DemoRunsKey = keyof typeof demoRunsLabels;

export function parseDemoRunsKey(value: string | null): DemoRunsKey {
  return value !== null && Object.hasOwn(demoRunsLabels, value) ? value as DemoRunsKey : 'unavailable';
}

/** `scopeKey` is the Space on screen; `mismatch` deliberately answers with the other one. */
export function demoRunsFor(key: DemoRunsKey, scopeKey: 'demo-a' | 'demo-b'): RunsState {
  const [own, other] = scopeKey === 'demo-a' ? [demoReadyA, demoReadyB] : [demoReadyB, demoReadyA];
  switch (key) {
    case 'unavailable': return { kind: 'unavailable' };
    case 'empty': return { kind: 'empty', scopeKey };
    case 'error': return { kind: 'error', scopeKey };
    case 'ready': return own;
    case 'mismatch': return other;
  }
}
