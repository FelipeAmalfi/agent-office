import type { PlanningFixture, PlanningQuestion, PlanningStep } from './planning-example';

export type RevisionComparisonResult =
  | { readonly kind: 'available'; readonly lines: readonly string[] }
  | { readonly kind: 'unavailable' };

const unavailable: RevisionComparisonResult = Object.freeze({ kind: 'unavailable' });

interface Snapshot {
  readonly fixture: PlanningFixture;
  readonly revision: number;
}

function isRecord(value: unknown): value is object {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function ownData(record: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(record, key);
  return descriptor && Object.hasOwn(descriptor, 'value') ? descriptor.value as unknown : undefined;
}

function isLine(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && !/[\r\n\u2028\u2029]/.test(value);
}

function isId(value: unknown): value is string {
  return isLine(value) && /^[a-z][a-z0-9-]*$/.test(value);
}

function revisionNumber(value: string): number | null {
  if (!isLine(value) || !/^Revisão [1-9][0-9]*$/.test(value)) return null;
  const revision = Number(value.slice('Revisão '.length));
  return Number.isSafeInteger(revision) ? revision : null;
}

function parseSteps(raw: unknown, sourceId: string): PlanningStep[] | null {
  if (!Array.isArray(raw)) return null;
  const ids = new Set([sourceId]);
  const steps: PlanningStep[] = [];
  for (let index = 0; index < raw.length; index++) {
    const item = ownData(raw, String(index));
    if (!isRecord(item)) return null;
    const id = ownData(item, 'id');
    const title = ownData(item, 'title');
    if (!isId(id) || ids.has(id) || !isLine(title)) return null;
    ids.add(id);
    steps.push({ id, title });
  }
  return steps;
}

function parseQuestion(raw: unknown, sourceId: string, steps: readonly PlanningStep[]): PlanningQuestion | null | undefined {
  if (raw === null) return null;
  if (!isRecord(raw)) return undefined;
  const id = ownData(raw, 'id');
  const text = ownData(raw, 'text');
  const stepId = ownData(raw, 'stepId');
  const stepIds = new Set(steps.map(step => step.id));
  if (!isId(id) || id === sourceId || stepIds.has(id) || !isLine(text)
    || (stepId !== null && (!isId(stepId) || !stepIds.has(stepId)))) return undefined;
  return { id, text, stepId };
}

/** Validate a complete closed demo snapshot before deriving any comparison lines. */
function parseSnapshot(raw: unknown): Snapshot | null {
  if (!isRecord(raw)) return null;
  const id = ownData(raw, 'id');
  const title = ownData(raw, 'title');
  const version = ownData(raw, 'version');
  const description = ownData(raw, 'description');
  if (!isId(id) || !isLine(title) || typeof version !== 'string'
    || (description !== null && !isLine(description))) return null;
  const revision = revisionNumber(version);
  if (revision === null) return null;
  const steps = parseSteps(ownData(raw, 'steps'), id);
  if (steps === null) return null;
  const openQuestion = parseQuestion(ownData(raw, 'openQuestion'), id, steps);
  if (openQuestion === undefined) return null;
  return { revision, fixture: { id, title, version, description, steps, openQuestion } };
}

function describeText(label: string, previous: string | null, next: string | null): string[] {
  if (previous === next) return [];
  return [
    label + ' anterior: ' + (previous ?? 'Não informado'),
    label + ' seguinte: ' + (next ?? 'Não informado'),
  ];
}

function describeSteps(previous: readonly PlanningStep[], next: readonly PlanningStep[]): string[] {
  const previousById = new Map(previous.map(step => [step.id, step.title]));
  const nextById = new Map(next.map(step => [step.id, step.title]));
  const removed = previous
    .filter(step => !nextById.has(step.id))
    .map(step => 'Etapa removida: ' + step.id + ' — ' + step.title);
  const changed: string[] = [];
  const added: string[] = [];
  for (const step of next) {
    const previousTitle = previousById.get(step.id);
    if (previousTitle === undefined) added.push('Etapa adicionada: ' + step.id + ' — ' + step.title);
    else if (previousTitle !== step.title) changed.push('Etapa alterada: ' + step.id + ' — ' + previousTitle + ' → ' + step.title);
  }

  const previousCommon = previous.filter(step => nextById.has(step.id)).map(step => step.id);
  const nextCommon = next.filter(step => previousById.has(step.id)).map(step => step.id);
  const reordered = previousCommon.some((id, index) => id !== nextCommon[index]);
  const order = reordered ? [
    'Ordem relativa anterior: ' + previousCommon.join(', '),
    'Ordem relativa seguinte: ' + nextCommon.join(', '),
  ] : [];
  return [...removed, ...changed, ...added, ...order];
}

function formatQuestion(question: PlanningQuestion | null): string {
  if (question === null) return 'Não informada';
  return question.id + ' — ' + question.text + ' (Etapa: ' + (question.stepId ?? 'Não informada') + ')';
}

function describeQuestion(previous: PlanningQuestion | null, next: PlanningQuestion | null): string[] {
  if (previous?.id === next?.id && previous?.text === next?.text && previous?.stepId === next?.stepId) return [];
  return ['Pendência anterior: ' + formatQuestion(previous), 'Pendência seguinte: ' + formatQuestion(next)];
}

/** Documentary text only: no edits, operations, patches, authority or I/O. */
export function comparePlanningRevisions(previous: unknown, next: unknown): RevisionComparisonResult {
  const before = parseSnapshot(previous);
  const after = parseSnapshot(next);
  if (before === null || after === null || before.fixture.id !== 'atlas-example'
    || after.fixture.id !== before.fixture.id || after.revision - before.revision !== 1) return unavailable;

  const oldFixture = before.fixture;
  const newFixture = after.fixture;
  const differences = [
    ...describeText('Título', oldFixture.title, newFixture.title),
    ...describeText('Objetivo', oldFixture.description, newFixture.description),
    ...describeSteps(oldFixture.steps, newFixture.steps),
    ...describeQuestion(oldFixture.openQuestion, newFixture.openQuestion),
  ];
  const lines = Object.freeze([
    'Fonte ilustrativa: ' + oldFixture.id,
    'Versão anterior: ' + oldFixture.version,
    'Versão seguinte: ' + newFixture.version,
    ...(differences.length === 0 ? ['Sem diferenças'] : differences),
  ]);
  return Object.freeze({ kind: 'available', lines });
}
