/** Entirely invented metadata, used only by the developer demonstration. */
interface KnowledgeExample {
  readonly title: string;
  readonly space: string;
  readonly version: string;
  readonly origin: string;
  readonly classification: string;
  readonly freshness: string;
  readonly anchor: string;
  readonly excerpt: string;
}

export const aurora: KnowledgeExample = {
  title: 'Guia da biblioteca Aurora fictícia',
  space: 'Space Aurora fictício',
  version: 'Revisão 2',
  origin: 'Documento local inventado',
  classification: 'Exemplo sintético',
  freshness: 'Amostra de atualização',
  anchor: 'Capítulo fictício 1, seção 2',
  excerpt: 'A biblioteca de exemplo agrupa livros por assunto.',
};

export type KnowledgePreviewState = 'populated' | 'empty' | 'unavailable';

export function parseKnowledgePreviewState(value: string): KnowledgePreviewState {
  if (value === 'empty' || value === 'unavailable') return value;
  return 'populated';
}
