export type RunStatus = 'queued' | 'running' | 'completed' | 'failed' | 'canceled';
export type RunTask = 'research' | 'analysis';

export interface RunStep {
  readonly task: RunTask;
  readonly evidence: string;
}

/** View model, not a contract type: the API has no run operation yet. */
export interface RunView {
  /** Opaque and unique only inside one scope; the same value may exist in another Space. */
  readonly runKey: string;
  readonly name: string;
  readonly workflow: 'synthetic-two-specialists@1';
  readonly status: RunStatus;
  /** Steps with recorded evidence, always a prefix of `RUN_TASKS`. */
  readonly steps: readonly RunStep[];
}

/** `scopeKey` is the `spaceKey` the state was read for; it is matched, never trusted as access. */
export type RunsState =
  | { readonly kind: 'unavailable' }
  | { readonly kind: 'empty'; readonly scopeKey: string }
  | { readonly kind: 'error'; readonly scopeKey: string }
  | { readonly kind: 'ready'; readonly scopeKey: string; readonly runs: readonly RunView[] };

/** There is no source of runs yet, so this is the only state the real app can claim. */
export const RUNS_UNAVAILABLE: RunsState = { kind: 'unavailable' };

export const RUN_TASKS: readonly RunTask[] = ['research', 'analysis'];
export const RUN_STATUSES: readonly RunStatus[] = ['queued', 'running', 'completed', 'failed', 'canceled'];

export function isTerminal(status: RunStatus): boolean {
  return status === 'completed' || status === 'failed' || status === 'canceled';
}

/** Mirrors the AO-108 domain invariants: only a completed run has evidence for every task. */
function isValidRun({ workflow, status, steps }: RunView): boolean {
  if ((workflow as string) !== 'synthetic-two-specialists@1' || !RUN_STATUSES.includes(status)) return false;
  if (!steps.every((step, index) => step.task === RUN_TASKS[index])) return false;
  if (status === 'queued') return steps.length === 0;
  return (status === 'completed') === (steps.length === RUN_TASKS.length);
}

/** Decides what one authorized Space may show. One invalid run rejects the list instead of hiding a row. */
export function resolveRuns(state: RunsState, spaceKey: string): RunsState {
  if (state.kind === 'unavailable' || state.scopeKey !== spaceKey) return RUNS_UNAVAILABLE;
  if (state.kind !== 'ready') return state;
  const { scopeKey, runs } = state;
  if (runs.length === 0) return { kind: 'empty', scopeKey };
  const uniqueKeys = new Set(runs.map((run) => run.runKey)).size === runs.length;
  return uniqueKeys && runs.every(isValidRun) ? state : { kind: 'error', scopeKey };
}
