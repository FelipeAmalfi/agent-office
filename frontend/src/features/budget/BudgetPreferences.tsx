import { Badge, Eyebrow, Field, FieldMessage, Help, Input, Label, Panel, PanelHeader, Select } from '@agent-office/design-system';
import './budget.css';
import { useState } from 'react';
import { currencies, formatBudget, formatLimitInput, MAX_BUDGET_MINOR, parseLimit } from './money';
import type { BudgetPreference, Currency, ParsedLimit } from './money';
import { useTranslation } from '../../i18n/locale-context';
import type { MessageKey } from '../../i18n/catalog';
import { formatBudgetMessage } from './budget-copy';

const currencyLabels: Record<Currency, MessageKey<'budget'>> = { BRL: 'real', USD: 'dollar' };

function describeDraft(parsed: ParsedLimit, currency: Currency, t: (key: MessageKey<'budget'>) => string): string {
  if (parsed.ok) {
    return parsed.limitMinor === 0
      ? t('zero')
      : formatBudgetMessage(t('draftLimit'), formatBudget({ currency, limitMinor: parsed.limitMinor }));
  }
  switch (parsed.reason) {
    case 'empty': return t('empty');
    case 'format': return t('invalidFormat');
    case 'too-large': return formatBudgetMessage(t('maximum'), formatBudget({ currency, limitMinor: MAX_BUDGET_MINOR }));
  }
}

/** Local draft only: there is no save control until the contract defines the operation. */
export function BudgetPreferences({ budget }: { readonly budget: BudgetPreference }) {
  const t = useTranslation('budget');
  const [currency, setCurrency] = useState(budget.currency);
  const [limit, setLimit] = useState(() => formatLimitInput(budget.limitMinor));
  const parsed = parseLimit(limit);

  return (
    <div className="budget-grid">
      <Panel aria-labelledby="budget-current-title">
        <PanelHeader><Eyebrow>{t('currentPreference')}</Eyebrow></PanelHeader>
        <h2 id="budget-current-title" className="ao-ui-heading">{t('spaceLimit')}</h2>
        <p className="budget-amount">{formatBudget(budget)}</p>
        <p className="ao-ui-description">{budget.limitMinor === 0 ? t('noSpending') : t('recordedPreference')}</p>
      </Panel>
      <Panel aria-labelledby="budget-draft-title">
        <PanelHeader><Eyebrow>{t('draft')}</Eyebrow><Badge tone="warn">{t('unsaved')}</Badge></PanelHeader>
        <h2 id="budget-draft-title" className="ao-ui-heading">{t('simulate')}</h2>
        <div className="form-grid">
          <Field><Label htmlFor="budget-currency">{t('currency')}</Label>
            <Select id="budget-currency" name="budget-currency" autoComplete="off" value={currency} onChange={(event) => { setCurrency(event.target.value as Currency); }}>
              {currencies.map((code) => <option key={code} value={code}>{t(currencyLabels[code])}</option>)}
            </Select></Field>
          <Field><Label htmlFor="budget-limit">{t('limit')}</Label>
            <Input id="budget-limit" name="budget-limit" type="text" inputMode="decimal" autoComplete="off" value={limit} aria-invalid={!parsed.ok} aria-describedby="budget-draft-message budget-draft-help" onChange={(event) => { setLimit(event.target.value); }} />
          </Field>
        </div>
        <FieldMessage invalid={!parsed.ok} id="budget-draft-message" className="budget-message" aria-live="polite">{describeDraft(parsed, currency, t)}</FieldMessage>
        <Help id="budget-draft-help" className="budget-help">{t('help')}</Help>
      </Panel>
    </div>
  );
}
