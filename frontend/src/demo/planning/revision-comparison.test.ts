import { describe, expect, it } from 'vitest';
import { atlas } from './planning-example';
import type { PlanningFixture } from './planning-example';
import { atlasRevision4 } from './comparison-example';
import { comparePlanningRevisions } from './revision-comparison';

function next(changes: Partial<PlanningFixture> = {}): PlanningFixture {
  return { ...atlas, version: 'Revisão 4', ...changes };
}

const header = [
  'Fonte ilustrativa: atlas-example',
  'Versão anterior: Revisão 3',
  'Versão seguinte: Revisão 4',
];

const unavailable = { kind: 'unavailable' };

function expectLines(previous: unknown, current: unknown, changes: readonly string[]) {
  const result = comparePlanningRevisions(previous, current);
  expect(result).toEqual({ kind: 'available', lines: [...header, ...changes] });
  expect(Object.isFrozen(result)).toBe(true);
  if (result.kind === 'available') expect(Object.isFrozen(result.lines)).toBe(true);
  return result;
}

describe('AO045 isolated fictional documentary comparison', () => {
  it('C01 compares the fixed Atlas pair exactly, immutably and deterministically', () => {
    const previousBefore = JSON.stringify(atlas);
    const currentBefore = JSON.stringify(atlasRevision4);
    const lines = [
      'Objetivo anterior: Planejamento de uma biblioteca de livros fictícia: organizar as ideias antes de detalhar o projeto.',
      'Objetivo seguinte: Organizar as ideias da biblioteca fictícia e registrar sua revisão documental.',
      'Etapa removida: atlas-step-decisions — Documentar decisões',
      'Etapa alterada: atlas-step-objective — Definir objetivo → Refinar objetivo',
      'Etapa adicionada: atlas-step-summary — Registrar resumo',
      'Ordem relativa anterior: atlas-step-objective, atlas-step-requirements',
      'Ordem relativa seguinte: atlas-step-requirements, atlas-step-objective',
      'Pendência anterior: atlas-question-categories — Quais categorias de livros serão incluídas no exemplo? (Etapa: Não informada)',
      'Pendência seguinte: atlas-question-categories — Quais categorias de livros serão incluídas no exemplo? (Etapa: atlas-step-requirements)',
    ];
    const result = expectLines(atlas, atlasRevision4, lines);
    expect(comparePlanningRevisions(atlas, atlasRevision4)).toEqual(result);
    expect(JSON.stringify(atlas)).toBe(previousBefore);
    expect(JSON.stringify(atlasRevision4)).toBe(currentBefore);
    expect(Object.isFrozen(atlasRevision4)).toBe(true);
    expect(Object.isFrozen(atlasRevision4.steps)).toBe(true);
    expect(atlasRevision4.steps.every(Object.isFrozen)).toBe(true);
    expect(Object.isFrozen(atlasRevision4.openQuestion)).toBe(true);
  });

  it('C02 identifies no differences between consecutive identical content', () => {
    expectLines(atlas, next(), ['Sem diferenças']);
  });

  it('C03 preserves removal order and new order within each change group without treating index shifts as reorder', () => {
    const previous = {
      ...atlas,
      openQuestion: null,
      steps: [
        { id: 'step-a', title: 'Mesmo título' },
        { id: 'step-b', title: 'Mesmo título' },
        { id: 'step-c', title: 'Outro' },
        { id: 'step-d', title: 'Antigo' },
        { id: 'step-e', title: 'Remover' },
      ],
    };
    const current = {
      ...previous,
      version: 'Revisão 4',
      steps: [
        { id: 'step-new-a', title: 'Mesmo título' },
        { id: 'step-b', title: 'Renomeado' },
        { id: 'step-new-b', title: 'Mesmo título' },
        { id: 'step-c', title: 'Atual' },
        { id: 'step-d', title: 'Antigo' },
      ],
    };
    expectLines(previous, current, [
      'Etapa removida: step-a — Mesmo título',
      'Etapa removida: step-e — Remover',
      'Etapa alterada: step-b — Mesmo título → Renomeado',
      'Etapa alterada: step-c — Outro → Atual',
      'Etapa adicionada: step-new-a — Mesmo título',
      'Etapa adicionada: step-new-b — Mesmo título',
    ]);
  });

  it('C04 reports relative reorder even when labels coincide', () => {
    const a = { id: 'step-a', title: 'Mesmo título' };
    const b = { id: 'step-b', title: 'Mesmo título' };
    const previous = { ...atlas, openQuestion: null, steps: [a, b] };
    const current = { ...previous, version: 'Revisão 4', steps: [b, a] };
    expectLines(previous, current, [
      'Ordem relativa anterior: step-a, step-b',
      'Ordem relativa seguinte: step-b, step-a',
    ]);
  });

  it('C05 distinguishes title, absent objective and absent question without inventing content', () => {
    expectLines(atlas, next({ title: 'Outro título fictício', description: null, openQuestion: null }), [
      'Título anterior: Projeto Atlas fictício',
      'Título seguinte: Outro título fictício',
      'Objetivo anterior: Planejamento de uma biblioteca de livros fictícia: organizar as ideias antes de detalhar o projeto.',
      'Objetivo seguinte: Não informado',
      'Pendência anterior: atlas-question-categories — Quais categorias de livros serão incluídas no exemplo? (Etapa: Não informada)',
      'Pendência seguinte: Não informada',
    ]);
    const previous = { ...atlas, description: null, openQuestion: null, steps: [] };
    const current = next({
      steps: [{ id: 'new-step', title: 'Etapa fictícia' }],
      openQuestion: { id: 'new-question', text: 'Questão fictícia', stepId: 'new-step' },
    });
    expectLines(previous, current, [
      'Objetivo anterior: Não informado',
      'Objetivo seguinte: Planejamento de uma biblioteca de livros fictícia: organizar as ideias antes de detalhar o projeto.',
      'Etapa adicionada: new-step — Etapa fictícia',
      'Pendência anterior: Não informada',
      'Pendência seguinte: new-question — Questão fictícia (Etapa: new-step)',
    ]);
  });

  it('C06 compares question identities and references rather than labels alone', () => {
    const previous = {
      ...atlas,
      openQuestion: { id: 'old-question', text: 'Mesma questão', stepId: atlas.steps[0].id },
    };
    const current = next({
      openQuestion: { id: 'new-question', text: 'Mesma questão', stepId: atlas.steps[0].id },
    });
    expectLines(previous, current, [
      'Pendência anterior: old-question — Mesma questão (Etapa: atlas-step-objective)',
      'Pendência seguinte: new-question — Mesma questão (Etapa: atlas-step-objective)',
    ]);
    expectLines(previous, next({ openQuestion: { ...previous.openQuestion, stepId: null } }), [
      'Pendência anterior: old-question — Mesma questão (Etapa: atlas-step-objective)',
      'Pendência seguinte: old-question — Mesma questão (Etapa: Não informada)',
    ]);
  });

  it('C07 accepts valid consecutive canonical revisions, with no implicit version conversion', () => {
    const previous = { ...atlas, version: 'Revisão 9007199254740990' };
    const current = { ...atlas, version: 'Revisão 9007199254740991' };
    expect(comparePlanningRevisions(previous, current)).toEqual({
      kind: 'available',
      lines: [
        'Fonte ilustrativa: atlas-example',
        'Versão anterior: Revisão 9007199254740990',
        'Versão seguinte: Revisão 9007199254740991',
        'Sem diferenças',
      ],
    });
  });
});

describe('AO045 validates both complete snapshots before comparison', () => {
  it('C08 rejects unrelated, reversed, equal, conflicting, skipped and invalid revisions with no partial output', () => {
    const invalidPairs = [
      [atlas, next({ id: 'other-example' })],
      [atlasRevision4, atlas],
      [atlas, atlas],
      [atlas, { ...atlas, description: 'Conflito fictício' }],
      [atlas, next({ version: 'Revisão 5' })],
      [atlas, next({ version: 'Revisão 0' })],
      [atlas, next({ version: 'Revisão 04' })],
      [atlas, next({ version: 'Revisão +4' })],
      [atlas, next({ version: 'Revisão 4.0' })],
      [atlas, next({ version: 'Revisão 4\n' })],
      [{ ...atlas, version: 'Revisão 9007199254740991' }, next({ version: 'Revisão 9007199254740992' })],
    ];
    for (const [previous, current] of invalidPairs) {
      expect(comparePlanningRevisions(previous, current)).toEqual(unavailable);
    }
  });

  it('C09 rejects malformed shapes, required fields, IDs, collisions and broken references in either revision', () => {
    const invalidChanges: readonly Record<string, unknown>[] = [
      { id: '' }, { id: 'atlas-example\n' }, { id: 5 }, { title: [] },
      { description: undefined }, { description: 5 }, { version: 3 },
      { steps: null }, { steps: {} }, { steps: [null] }, { steps: [5] },
      { steps: [{ id: 'step-a' }] }, { steps: [{ id: 'step-a', title: 5 }] },
      { steps: [{ id: '', title: 'Etapa' }] },
      { steps: [{ id: 'atlas-example', title: 'Colisão' }] },
      { steps: [...atlas.steps, { ...atlas.steps[0], title: 'Colisão' }] },
      { openQuestion: undefined }, { openQuestion: '' }, { openQuestion: [] },
      { openQuestion: { id: 'question-a', text: 'Questão' } },
      { openQuestion: { id: '', text: 'Questão', stepId: null } },
      { openQuestion: { id: atlas.steps[0].id, text: 'Colisão', stepId: null } },
      { openQuestion: { id: 'atlas-example', text: 'Colisão', stepId: null } },
      { openQuestion: { id: 'question-a', text: 'Questão', stepId: 5 } },
      { openQuestion: { id: 'question-a', text: 'Questão', stepId: 'missing-step' } },
      { openQuestion: { id: 'question-a', text: 'Questão', stepId: atlas.steps[0].title } },
    ];
    for (const value of [null, undefined, [], 5, 'texto', {}]) {
      expect(comparePlanningRevisions(value, atlasRevision4)).toEqual(unavailable);
      expect(comparePlanningRevisions(atlas, value)).toEqual(unavailable);
    }
    for (const changes of invalidChanges) {
      expect(comparePlanningRevisions({ ...atlas, ...changes }, atlasRevision4)).toEqual(unavailable);
      expect(comparePlanningRevisions(atlas, { ...next(), ...changes })).toEqual(unavailable);
    }
  });

  it.each(['', ' \t', 'Linha\rOutra', 'Linha\nOutra', 'Linha\u2028Outra', 'Linha\u2029Outra'])(
    'C10 rejects blank and multiline text in either snapshot (%j)',
    value => {
      const changes: Partial<PlanningFixture>[] = [
        { title: value }, { description: value },
        { steps: [{ id: 'step-a', title: value }] },
        { openQuestion: { id: 'question-a', text: value, stepId: null } },
      ];
      for (const change of changes) {
        expect(comparePlanningRevisions({ ...atlas, ...change }, atlasRevision4)).toEqual(unavailable);
        expect(comparePlanningRevisions(atlas, next(change))).toEqual(unavailable);
      }
    },
  );

  it('C11 rejects a dangling question in the next revision after its referenced step disappears', () => {
    const previous = {
      ...atlas,
      openQuestion: { id: 'question-a', text: 'Questão', stepId: atlas.steps[0].id },
    };
    const current = { ...previous, version: 'Revisão 4', steps: atlas.steps.slice(1) };
    expect(comparePlanningRevisions(previous, current)).toEqual(unavailable);
  });
});

describe('AO045 closed Atlas scope regression and characterization', () => {
  it('C12 rejects two consecutive snapshots of the same unfamiliar source', () => {
    const previous = { ...atlas, id: 'other-example' };
    const current = { ...atlasRevision4, id: 'other-example' };
    expect(comparePlanningRevisions(previous, current)).toEqual(unavailable);
  });

  it('C13 reports a question text-only change without altering its identity or reference', () => {
    expectLines(atlas, next({
      openQuestion: {
        id: 'atlas-question-categories',
        text: 'Qual categoria fictícia será escolhida?',
        stepId: null,
      },
    }), [
      'Pendência anterior: atlas-question-categories — Quais categorias de livros serão incluídas no exemplo? (Etapa: Não informada)',
      'Pendência seguinte: atlas-question-categories — Qual categoria fictícia será escolhida? (Etapa: Não informada)',
    ]);
  });

  it('C14 rejects an accessor without running it and rejects an array hole', () => {
    let reads = 0;
    const withAccessor = {
      ...atlas,
      get title() {
        reads++;
        return atlas.title;
      },
    };
    expect(comparePlanningRevisions(withAccessor, atlasRevision4)).toEqual(unavailable);
    expect(reads).toBe(0);
    const sparseSteps = atlas.steps.slice();
    expect(Reflect.deleteProperty(sparseSteps, '1')).toBe(true);
    expect(sparseSteps).toHaveLength(3);
    expect(comparePlanningRevisions(atlas, next({ steps: sparseSteps }))).toEqual(unavailable);
  });
});
