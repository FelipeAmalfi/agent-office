/** Read-only, invented planning example. Never used in product routes. */
interface PlanningFixture {
  readonly version: string;
  readonly description: string;
  readonly steps: readonly string[];
  readonly openQuestion: string;
}

export const atlas: PlanningFixture = {
  version: 'Revisão 3',
  description: 'Planejamento de uma biblioteca de livros fictícia: organizar as ideias antes de detalhar o projeto.',
  steps: ['Definir objetivo', 'Organizar requisitos', 'Documentar decisões'],
  openQuestion: 'Quais categorias de livros serão incluídas no exemplo?',
};

export type PreviewState = 'populated' | 'empty' | 'unavailable';

export function parsePreviewState(value: string): PreviewState {
  if (value === 'empty' || value === 'unavailable') return value;
  return 'populated';
}
