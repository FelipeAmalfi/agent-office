import type { PlanningFixture } from './planning-example';

type MarkdownPreviewResult =
  | { readonly kind: 'available'; readonly lines: readonly string[] }
  | { readonly kind: 'unavailable' };

function isID(value: unknown): value is string {
  return isLine(value) && /^[a-z][a-z0-9-]*$/.test(value);
}

function isLine(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && !/[\r\n\u2028\u2029]/.test(value);
}

function isVersion(value: unknown): value is string {
  return isLine(value) && /^Revisão [1-9][0-9]*$/.test(value);
}

/** Projects only the closed fictional fixture into inert, ordered text lines. */
export function projectMarkdownPreview(fixture: PlanningFixture): MarkdownPreviewResult {
  if (!isID(fixture.id) || !isLine(fixture.title) || !isVersion(fixture.version) ||
    (fixture.description !== null && !isLine(fixture.description))) return { kind: 'unavailable' };

  const ids = new Set([fixture.id]);
  const stepIds = new Set<string>();
  for (const step of fixture.steps) {
    if (!isID(step.id) || ids.has(step.id) || !isLine(step.title)) return { kind: 'unavailable' };
    ids.add(step.id);
    stepIds.add(step.id);
  }

  const question = fixture.openQuestion ?? null;
  if (question !== null && (!isID(question.id) || ids.has(question.id) || !isLine(question.text) ||
    (question.stepId !== null && !stepIds.has(question.stepId)))) return { kind: 'unavailable' };

  const stepLines = fixture.steps.length === 0
    ? ['Nenhuma etapa informada']
    : fixture.steps.map((step, index) => String(index + 1) + '. ' + step.id + ' — ' + step.title);
  const questionLine = question === null
    ? 'Nenhuma pendência informada'
    : '- ' + question.id + ' — ' + question.text + (question.stepId === null ? '' : ' (Etapa: ' + question.stepId + ')');

  return {
    kind: 'available',
    lines: Object.freeze([
      '# ' + fixture.title,
      'Fonte ilustrativa: ' + fixture.id,
      'Versão de origem: ' + fixture.version,
      '## Objetivo',
      fixture.description ?? 'Não informado',
      '## Etapas',
      ...stepLines,
      '## Pendências',
      questionLine,
    ]),
  };
}
