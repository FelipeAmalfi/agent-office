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

/** Read-only comparison, not a parser, patch, authorization or persistence contract. */
export function compareWhiteboardContent(_before: WhiteboardContent, _after: WhiteboardContent): readonly WhiteboardChange[] {
  return Object.freeze([]);
}
