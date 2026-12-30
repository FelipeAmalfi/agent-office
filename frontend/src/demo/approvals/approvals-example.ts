/** Fictitious documentary records for a development-only, read-only gallery. */
export interface ApprovalExample {
  readonly id: string;
  readonly name: string;
  readonly state: string;
  readonly summary: string;
  readonly context: string | null;
  readonly revision: string;
  readonly note: string | null;
}

const aurora: ApprovalExample = {
  id: 'example-request-a',
  name: 'Solicitação Aurora (exemplo)',
  state: 'Em revisão textual',
  summary: 'Exemplo de registro documental.',
  context: 'Revisão de um índice inventado.',
  revision: 'Revisão 1 (exemplo)',
  note: 'Nota de uma biblioteca fictícia.',
};

const brisa: ApprovalExample = {
  id: 'example-request-b',
  name: 'Solicitação Brisa (exemplo)',
  state: 'Rascunho ilustrativo',
  summary: 'Exemplo de anotação textual.',
  context: 'Conferência de categorias inventadas.',
  revision: 'Revisão 1 (exemplo)',
  note: null,
};

const alternate: ApprovalExample = {
  ...aurora,
  id: 'example-request-c',
  context: 'Catalogação de verbetes fictícios.',
  revision: 'Revisão 2 (exemplo)',
  note: 'Nota de outro acervo inventado.',
};

function immutableApproval(example: ApprovalExample): ApprovalExample {
  return Object.freeze({ ...example });
}

export const approvalExamples: readonly ApprovalExample[] = Object.freeze([aurora, brisa].map(immutableApproval));
export const duplicateApprovalExamples: readonly ApprovalExample[] = Object.freeze([aurora, alternate].map(immutableApproval));

export type ApprovalsPreviewState = 'populated' | 'duplicates' | 'loading' | 'empty' | 'unavailable';

export function parseApprovalsPreviewState(value: string): ApprovalsPreviewState {
  switch (value) {
    case 'populated':
    case 'duplicates':
    case 'loading':
    case 'empty':
    case 'unavailable':
      return value;
    default:
      return 'unavailable';
  }
}

export function approvalExamplesFor(state: ApprovalsPreviewState): readonly ApprovalExample[] {
  switch (state) {
    case 'populated': return approvalExamples;
    case 'duplicates': return duplicateApprovalExamples;
    default: return [];
  }
}

/** Resolves only local display identity; not an approval or authorization check. */
export function resolveApprovalDetail(examples: readonly ApprovalExample[], id: unknown): ApprovalExample | undefined {
  if (typeof id !== 'string' || id.length === 0) return undefined;
  const ids = examples.map(example => example.id);
  if (ids.some(value => value.length === 0) || new Set(ids).size !== ids.length) return undefined;
  return examples.find(example => example.id === id);
}
