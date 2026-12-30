import type { BudgetPreference } from './budget';

export function formatBudget({ currency, limitMinor }: BudgetPreference): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency }).format(limitMinor / 100);
}
