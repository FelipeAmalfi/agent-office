export interface SettingsSelectionCopy {
  readonly title: string;
  readonly ordinal: number;
  readonly total: number;
}

/** Render existing fixture data as literal accessible text, never as markup. */
export function formatSettingsSelection(template: string, values: SettingsSelectionCopy): string {
  const pattern = /\{(title|ordinal|total)\}/g;
  const placeholders = [...template.matchAll(pattern)].map(match => match[1]).sort();
  if (placeholders.join(',') !== 'ordinal,title,total' || /[{}]/.test(template.replace(pattern, ''))) {
    return '—';
  }
  const substitutions = { '{title}': values.title, '{ordinal}': String(values.ordinal), '{total}': String(values.total) };
  return template.replace(pattern, token => substitutions[token as keyof typeof substitutions]);
}
