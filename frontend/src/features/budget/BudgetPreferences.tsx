import { Badge, Eyebrow, Field, FieldMessage, Help, Input, Label, Panel, PanelHeader, Select } from '@agent-office/design-system';
import './budget.css';
import { useState } from 'react';
import { currencies, formatBudget, formatLimitInput, MAX_BUDGET_MINOR, parseLimit } from './money';
import type { BudgetPreference, Currency, ParsedLimit } from './money';

const currencyLabels: Record<Currency, string> = { BRL: 'Real (BRL)', USD: 'Dólar americano (USD)' };

function describeDraft(parsed: ParsedLimit, currency: Currency): string {
  if (parsed.ok) {
    return parsed.limitMinor === 0
      ? 'Zero bloqueia qualquer gasto. Não significa sem limite.'
      : `Limite do rascunho: ${formatBudget({ currency, limitMinor: parsed.limitMinor })}.`;
  }
  switch (parsed.reason) {
    case 'empty': return 'Informe um valor. Use 0 para não permitir gastos.';
    case 'format': return 'Use apenas números, com vírgula para os centavos. Exemplo: 1.250,50.';
    case 'too-large': return `O valor máximo é ${formatBudget({ currency, limitMinor: MAX_BUDGET_MINOR })}.`;
  }
}

/** Local draft only: there is no save control until the contract defines the operation. */
export function BudgetPreferences({ budget }: { readonly budget: BudgetPreference }) {
  const [currency, setCurrency] = useState(budget.currency);
  const [limit, setLimit] = useState(() => formatLimitInput(budget.limitMinor));
  const parsed = parseLimit(limit);

  return (
    <div className="budget-grid">
      <Panel aria-labelledby="budget-current-title">
        <PanelHeader><Eyebrow>PREFERÊNCIA ATUAL</Eyebrow></PanelHeader>
        <h2 id="budget-current-title" className="ao-ui-heading">Limite do Space</h2>
        <p className="budget-amount">{formatBudget(budget)}</p>
        <p className="ao-ui-description">{budget.limitMinor === 0 ? 'Nenhum gasto é permitido neste Space.' : 'Preferência registrada. Não representa consumo nem cobrança.'}</p>
      </Panel>
      <Panel aria-labelledby="budget-draft-title">
        <PanelHeader><Eyebrow>RASCUNHO</Eyebrow><Badge tone="warn">Não será salvo</Badge></PanelHeader>
        <h2 id="budget-draft-title" className="ao-ui-heading">Simular outro limite</h2>
        <div className="form-grid">
          <Field><Label htmlFor="budget-currency">Moeda</Label>
            <Select id="budget-currency" name="budget-currency" autoComplete="off" value={currency} onChange={(event) => { setCurrency(event.target.value as Currency); }}>
              {currencies.map((code) => <option key={code} value={code}>{currencyLabels[code]}</option>)}
            </Select></Field>
          <Field><Label htmlFor="budget-limit">Limite</Label>
            <Input id="budget-limit" name="budget-limit" type="text" inputMode="decimal" autoComplete="off" value={limit} aria-invalid={!parsed.ok} aria-describedby="budget-draft-message budget-draft-help" onChange={(event) => { setLimit(event.target.value); }} />
          </Field>
        </div>
        <FieldMessage invalid={!parsed.ok} id="budget-draft-message" className="budget-message" aria-live="polite">{describeDraft(parsed, currency)}</FieldMessage>
        <Help id="budget-draft-help" className="budget-help">Trocar a moeda não converte o valor. A gravação ainda não está disponível: o rascunho é descartado ao sair desta tela.</Help>
      </Panel>
    </div>
  );
}
