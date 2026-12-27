import type { WhiteboardContent, WhiteboardQuestion, WhiteboardStep } from '../../domain/whiteboard/document';

export type PlanningStep = WhiteboardStep;
export type PlanningQuestion = WhiteboardQuestion;

/** Read-only, invented planning example. Never used in product routes. */
export interface PlanningFixture extends WhiteboardContent {
  readonly id: string;
  readonly version: string;
}

export const atlas: PlanningFixture = Object.freeze({
  id: 'atlas-example',
  title: 'Projeto Atlas fictício',
  version: 'Revisão 3',
  description: 'Planejamento de uma biblioteca de livros fictícia: organizar as ideias antes de detalhar o projeto.',
  steps: Object.freeze([
    Object.freeze({ id: 'atlas-step-objective', title: 'Definir objetivo' }),
    Object.freeze({ id: 'atlas-step-requirements', title: 'Organizar requisitos' }),
    Object.freeze({ id: 'atlas-step-decisions', title: 'Documentar decisões' }),
  ]),
  openQuestion: Object.freeze({
    id: 'atlas-question-categories',
    text: 'Quais categorias de livros serão incluídas no exemplo?',
    stepId: null,
  }),
});

export type PreviewState = 'populated' | 'empty' | 'unavailable';

export function parsePreviewState(value: string): PreviewState {
  if (value === 'empty' || value === 'unavailable') return value;
  return 'populated';
}
