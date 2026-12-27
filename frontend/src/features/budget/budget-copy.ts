/** The amount comes only from the existing formatter; the result is plain UI text. */
export function formatBudgetMessage(template: string, amount: string): string {
  if (!/^[^{}]*\{amount\}[^{}]*$/.test(template)) return '—';
  return template.replace('{amount}', () => amount);
}
