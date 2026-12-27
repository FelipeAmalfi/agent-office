/** Invented descriptive profiles, confined to the development gallery. */
export interface AgentExample {
  readonly id: string;
  readonly name: string;
  readonly role: string;
  readonly summary: string;
  readonly specialization: string | null;
  readonly note: string | null;
}

const aurora: AgentExample = {
  id: 'example-agent-a',
  name: 'Agente Aurora (exemplo)',
  role: 'Organização de referências',
  summary: 'Exemplo de perfil para documentação.',
  specialization: 'Agrupamento de referências fictícias.',
  note: 'Vocabulário de uma biblioteca inventada.',
};

const brisa: AgentExample = {
  id: 'example-agent-b',
  name: 'Agente Brisa (exemplo)',
  role: 'Organização de categorias',
  summary: 'Exemplo de perfil para curadoria textual.',
  specialization: 'Catálogo de categorias inventadas.',
  note: null,
};

const alternate: AgentExample = {
  ...aurora,
  id: 'example-agent-c',
  specialization: 'Ordenação de verbetes ilustrativos.',
  note: 'Glossário de outro acervo inventado.',
};

function immutableAgent(agent: AgentExample): AgentExample {
  return Object.freeze({ ...agent });
}

export const agentExamples: readonly AgentExample[] = Object.freeze([aurora, brisa].map(immutableAgent));
export const duplicateAgentExamples: readonly AgentExample[] = Object.freeze([aurora, alternate].map(immutableAgent));

export type AgentsPreviewState = 'populated' | 'duplicates' | 'loading' | 'empty' | 'unavailable';

export function parseAgentsPreviewState(value: string): AgentsPreviewState {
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

export function agentExamplesFor(state: AgentsPreviewState): readonly AgentExample[] {
  switch (state) {
    case 'populated': return agentExamples;
    case 'duplicates': return duplicateAgentExamples;
    default: return [];
  }
}

/** Exact local identity lookup; no permission, capability or access decision. */
export function resolveAgentDetail(examples: readonly AgentExample[], id: unknown): AgentExample | undefined {
  if (typeof id !== 'string' || id.length === 0) return undefined;
  const ids = examples.map(example => example.id);
  if (ids.some(value => value.length === 0) || new Set(ids).size !== ids.length) return undefined;
  return examples.find(example => example.id === id);
}
