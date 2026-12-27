/** Invented descriptive categories, confined to the development gallery. */
export interface SettingsExample {
  readonly id: string;
  readonly title: string;
  readonly category: string;
  readonly summary: string;
  readonly topic: string | null;
  readonly note: string | null;
}

const aurora: SettingsExample = {
  id: 'example-category-a',
  title: 'Categoria Aurora (exemplo)',
  category: 'Organização ilustrativa',
  summary: 'Exemplo de registro descritivo.',
  topic: 'Descrição de um índice inventado.',
  note: 'Nota de uma biblioteca fictícia.',
};

const brisa: SettingsExample = {
  id: 'example-category-b',
  title: 'Categoria Brisa (exemplo)',
  category: 'Classificação ilustrativa',
  summary: 'Exemplo de anotação textual.',
  topic: 'Descrição de categorias inventadas.',
  note: null,
};

const alternate: SettingsExample = {
  ...aurora,
  id: 'example-category-c',
  topic: 'Descrição de verbetes fictícios.',
  note: 'Nota de outro acervo inventado.',
};

function immutableCategory(example: SettingsExample): SettingsExample {
  return Object.freeze({ ...example });
}

export const settingsExamples: readonly SettingsExample[] = Object.freeze([aurora, brisa].map(immutableCategory));
export const duplicateSettingsExamples: readonly SettingsExample[] = Object.freeze([aurora, alternate].map(immutableCategory));

export type SettingsPreviewState = 'populated' | 'duplicates' | 'loading' | 'empty' | 'unavailable';

export function parseSettingsPreviewState(value: string): SettingsPreviewState {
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

export function settingsExamplesFor(state: SettingsPreviewState): readonly SettingsExample[] {
  switch (state) {
    case 'populated': return settingsExamples;
    case 'duplicates': return duplicateSettingsExamples;
    default: return [];
  }
}

/** Exact identity lookup confined to the local fictional catalogue. */
export function resolveSettingsDetail(examples: readonly SettingsExample[], id: unknown): SettingsExample | undefined {
  if (typeof id !== 'string' || id.length === 0) return undefined;
  const ids = examples.map(example => example.id);
  if (ids.some(value => value.length === 0) || new Set(ids).size !== ids.length) return undefined;
  return examples.find(example => example.id === id);
}
