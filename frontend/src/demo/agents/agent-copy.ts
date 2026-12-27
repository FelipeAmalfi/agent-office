/** A single pass treats a profile name as literal text, not a further template. */
export function formatAgentSelection(template: string, values: {
  readonly name: string;
  readonly ordinal: number;
  readonly total: number;
}): string {
  return template.replace(/\{(name|ordinal|total)\}/g, (_, token: keyof typeof values) => String(values[token]));
}
