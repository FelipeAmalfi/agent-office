interface ScratchCount {
  readonly count: string;
  readonly limit: string;
}

/** Only the two formatted, derived display counts are inserted; the raw draft is never passed here. */
export function formatScratchCount(template: string, values: ScratchCount): string {
  const tokens = [...template.matchAll(/\{(count|limit)\}/g)];
  if (tokens.length !== 2 || !tokens.some(token => token[1] === 'count') || !tokens.some(token => token[1] === 'limit')) return '—';
  if (/[{}]/.test(template.replace(/\{(count|limit)\}/g, ''))) return '—';
  return template.replace(/\{(count|limit)\}/g, (_match, key: keyof ScratchCount) => values[key]);
}
