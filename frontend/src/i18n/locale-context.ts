import { createContext, useContext } from 'react';
import { DEFAULT_LOCALE, translate } from './catalog';
import type { Locale, Namespace, MessageKey } from './catalog';

export const LocaleContext = createContext<Locale>(DEFAULT_LOCALE);

export function useTranslation<N extends Namespace>(namespace: N): (key: MessageKey<N>) => string {
  const locale = useContext(LocaleContext);
  return key => translate(locale, namespace, key);
}
