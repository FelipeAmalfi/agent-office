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

// Presentation-only limits, not an API contract.
const MAX_RUN_KEY = 128;
const MAX_RUN_NAME = 120;
const MAX_EVIDENCE = 1024;

function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** Only own data fields: inherited values, accessors and array holes are not data. */
function ownValue(value: object, key: PropertyKey): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return descriptor && 'value' in descriptor ? descriptor.value as unknown : undefined;
}

function boundedText(value: unknown, limit: number): value is string {
  return typeof value === 'string' && value.length <= limit && value.trim().length > 0;
}

/** Mirrors the AO-108 domain invariants and returns only validated presentation fields. */
function parseRun(input: unknown): RunView | null {
  if (!isRecord(input)) return null;
  const runKey = ownValue(input, 'runKey');
  const name = ownValue(input, 'name');
  const workflow = ownValue(input, 'workflow');
  const rawStatus = ownValue(input, 'status');
  const status = RUN_STATUSES.find((candidate) => candidate === rawStatus);
  const rawSteps = ownValue(input, 'steps');
  if (!boundedText(runKey, MAX_RUN_KEY) || !boundedText(name, MAX_RUN_NAME)
    || workflow !== 'synthetic-two-specialists@1' || status === undefined
    || !Array.isArray(rawSteps) || rawSteps.length > RUN_TASKS.length) return null;
  if (status === 'queued' && rawSteps.length !== 0) return null;
  if ((status === 'completed') !== (rawSteps.length === RUN_TASKS.length)) return null;

  const steps: RunStep[] = [];
  for (let index = 0; index < rawSteps.length; index++) {
    const step = ownValue(rawSteps, index);
    const task = RUN_TASKS[index];
    if (!isRecord(step) || ownValue(step, 'task') !== task) return null;
    const evidence = ownValue(step, 'evidence');
    if (!boundedText(evidence, MAX_EVIDENCE)) return null;
    steps.push({ task, evidence });
  }
  return { runKey, name, workflow, status, steps };
}

/** Scope is matched before any run data is read; invalid matched data rejects the whole list. */
export function resolveRuns(state: unknown, spaceKey: string): RunsState {
  let matched = false;
  const error: RunsState = { kind: 'error', scopeKey: spaceKey };
  try {
    if (!isRecord(state) || ownValue(state, 'scopeKey') !== spaceKey) return RUNS_UNAVAILABLE;
    matched = true;
    const kind = ownValue(state, 'kind');
    if (kind === 'unavailable') return RUNS_UNAVAILABLE;
    if (kind === 'empty' || kind === 'error') return { kind, scopeKey: spaceKey };
    if (kind !== 'ready') return error;

    const rawRuns = ownValue(state, 'runs');
    if (!Array.isArray(rawRuns)) return error;
    if (rawRuns.length === 0) return { kind: 'empty', scopeKey: spaceKey };
    const runs: RunView[] = [];
    const keys = new Set<string>();
    for (let index = 0; index < rawRuns.length; index++) {
      const run = parseRun(ownValue(rawRuns, index));
      if (run === null || keys.has(run.runKey)) return error;
      keys.add(run.runKey);
      runs.push(run);
    }
    return { kind: 'ready', scopeKey: spaceKey, runs };
  } catch {
    // Even an unexpected adapter shape cannot surface raw values or exceptions.
    return matched ? error : RUNS_UNAVAILABLE;
  }
}
