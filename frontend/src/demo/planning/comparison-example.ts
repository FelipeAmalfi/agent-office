import { atlas } from './planning-example';
import type { PlanningFixture } from './planning-example';

/** Second closed fictional snapshot; not a draft, patch, or executable workflow. */
export const atlasRevision4: PlanningFixture = Object.freeze({
  ...atlas,
  version: 'Revisão 4',
  description: 'Organizar as ideias da biblioteca fictícia e registrar sua revisão documental.',
  steps: Object.freeze([
    Object.freeze({ id: 'atlas-step-requirements', title: 'Organizar requisitos' }),
    Object.freeze({ id: 'atlas-step-objective', title: 'Refinar objetivo' }),
    Object.freeze({ id: 'atlas-step-summary', title: 'Registrar resumo' }),
  ]),
  openQuestion: Object.freeze({
    id: 'atlas-question-categories',
    text: 'Quais categorias de livros serão incluídas no exemplo?',
    stepId: 'atlas-step-requirements',
  }),
});
