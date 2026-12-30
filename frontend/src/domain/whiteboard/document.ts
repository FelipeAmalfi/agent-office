/** Semantic content only, supplied by a caller that has already validated its own document. */
export interface WhiteboardStep {
  readonly id: string;
  readonly title: string;
}

export interface WhiteboardQuestion {
  readonly id: string;
  readonly text: string;
  readonly stepId: string | null;
}

export interface WhiteboardContent {
  readonly title: string;
  readonly description: string | null;
  readonly steps: readonly WhiteboardStep[];
  readonly openQuestion: WhiteboardQuestion | null;
}

export type WhiteboardChange =
  | { readonly kind: 'title'; readonly before: string; readonly after: string }
  | { readonly kind: 'description'; readonly before: string | null; readonly after: string | null }
  | { readonly kind: 'step-removed' | 'step-added'; readonly id: string; readonly title: string }
  | { readonly kind: 'step-changed'; readonly id: string; readonly before: string; readonly after: string }
  | { readonly kind: 'steps-reordered'; readonly before: readonly string[]; readonly after: readonly string[] }
  | { readonly kind: 'question'; readonly before: WhiteboardQuestion | null; readonly after: WhiteboardQuestion | null };

function compareSteps(before: readonly WhiteboardStep[], after: readonly WhiteboardStep[]): WhiteboardChange[] {
  const beforeById = new Map(before.map(step => [step.id, step.title]));
  const afterById = new Map(after.map(step => [step.id, step.title]));
  const removed: WhiteboardChange[] = before
    .filter(step => !afterById.has(step.id))
    .map(step => ({ kind: 'step-removed', id: step.id, title: step.title }));
  const changed: WhiteboardChange[] = [];
  const added: WhiteboardChange[] = [];

  for (const step of after) {
    const previousTitle = beforeById.get(step.id);
    if (previousTitle === undefined) added.push({ kind: 'step-added', id: step.id, title: step.title });
    else if (previousTitle !== step.title) changed.push({ kind: 'step-changed', id: step.id, before: previousTitle, after: step.title });
  }

  const beforeCommon = before.filter(step => afterById.has(step.id)).map(step => step.id);
  const afterCommon = after.filter(step => beforeById.has(step.id)).map(step => step.id);
  const order: WhiteboardChange[] = beforeCommon.some((id, index) => id !== afterCommon[index])
    ? [{ kind: 'steps-reordered', before: Object.freeze(beforeCommon), after: Object.freeze(afterCommon) }]
    : [];
  return [...removed, ...changed, ...added, ...order];
}

function copyQuestion(question: WhiteboardQuestion | null): WhiteboardQuestion | null {
  return question === null ? null : Object.freeze({ id: question.id, text: question.text, stepId: question.stepId });
}

/**
 * Read-only observations for comparable, validated content with unique stable IDs.
 * A caller owns identity, revision and input validation. This is not a parser,
 * executable patch, authorization or persistence contract.
 */
export function compareWhiteboardContent(before: WhiteboardContent, after: WhiteboardContent): readonly WhiteboardChange[] {
  const changes: WhiteboardChange[] = [];
  if (before.title !== after.title) changes.push({ kind: 'title', before: before.title, after: after.title });
  if (before.description !== after.description) changes.push({ kind: 'description', before: before.description, after: after.description });
  changes.push(...compareSteps(before.steps, after.steps));
  const oldQuestion = before.openQuestion;
  const newQuestion = after.openQuestion;
  if (oldQuestion?.id !== newQuestion?.id || oldQuestion?.text !== newQuestion?.text || oldQuestion?.stepId !== newQuestion?.stepId) {
    changes.push({ kind: 'question', before: copyQuestion(oldQuestion), after: copyQuestion(newQuestion) });
  }
  return Object.freeze(changes.map(change => Object.freeze(change)));
}

export interface WhiteboardOutline {
  readonly title: string;
  readonly objective: { readonly kind: 'missing' } | { readonly kind: 'present'; readonly text: string };
  readonly steps: readonly { readonly id: string; readonly title: string; readonly ordinal: number }[];
  readonly question: { readonly kind: 'missing' } |
    { readonly kind: 'present'; readonly id: string; readonly text: string; readonly stepId: string | null };
}

/** Documentary outline of validated content; not a parser, renderer or export. */
export function projectWhiteboardOutline(content: WhiteboardContent): WhiteboardOutline {
  const objective: WhiteboardOutline['objective'] = content.description === null
    ? { kind: 'missing' }
    : { kind: 'present', text: content.description };
  const steps = content.steps.map((step, index) => Object.freeze({
    id: step.id,
    title: step.title,
    ordinal: index + 1,
  }));
  const pending = content.openQuestion;
  const question: WhiteboardOutline['question'] = pending === null
    ? { kind: 'missing' }
    : { kind: 'present', id: pending.id, text: pending.text, stepId: pending.stepId };
  return Object.freeze({
    title: content.title,
    objective: Object.freeze(objective),
    steps: Object.freeze(steps),
    question: Object.freeze(question),
  });
}
