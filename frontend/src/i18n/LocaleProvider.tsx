import type { ReactNode } from 'react';
import { normalizeLocale } from './catalog';
import { LocaleContext } from './locale-context';

export function LocaleProvider({ locale, children }: { readonly locale: unknown; readonly children: ReactNode }) {
  return <LocaleContext.Provider value={normalizeLocale(locale)}>{children}</LocaleContext.Provider>;
}
