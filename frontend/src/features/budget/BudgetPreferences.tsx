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
      <section className="panel" aria-labelledby="budget-current-title">
        <div className="panel__header"><p className="eyebrow">PREFERÊNCIA ATUAL</p></div>
        <h2 id="budget-current-title">Limite do Space</h2>
        <p className="budget-amount">{formatBudget(budget)}</p>
        <p>{budget.limitMinor === 0 ? 'Nenhum gasto é permitido neste Space.' : 'Preferência registrada. Não representa consumo nem cobrança.'}</p>
      </section>
      <section className="panel" aria-labelledby="budget-draft-title">
        <div className="panel__header"><p className="eyebrow">RASCUNHO</p><span className="badge badge--warn">Não será salvo</span></div>
        <h2 id="budget-draft-title">Simular outro limite</h2>
        <div className="form-grid">
          <label className="field">
            Moeda
            <select name="budget-currency" autoComplete="off" value={currency} onChange={(event) => { setCurrency(event.target.value as Currency); }}>
              {currencies.map((code) => <option key={code} value={code}>{currencyLabels[code]}</option>)}
            </select>
          </label>
          <label className="field">
            Limite
            <input name="budget-limit" type="text" inputMode="decimal" autoComplete="off" value={limit} aria-invalid={!parsed.ok} aria-describedby="budget-draft-message budget-draft-help" onChange={(event) => { setLimit(event.target.value); }} />
          </label>
        </div>
        <p id="budget-draft-message" className={parsed.ok ? 'field-message' : 'field-message field-message--error'} aria-live="polite">{describeDraft(parsed, currency)}</p>
        <p id="budget-draft-help" className="field-help">Trocar a moeda não converte o valor. A gravação ainda não está disponível: o rascunho é descartado ao sair desta tela.</p>
      </section>
    </div>
  );
}
