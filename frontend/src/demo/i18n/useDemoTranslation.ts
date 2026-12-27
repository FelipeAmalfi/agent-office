import { useContext } from 'react';
import { LocaleContext } from '../../i18n/locale-context';
import { translateDemo } from './catalog';
import type { DemoNamespace, DemoMessageKey } from './catalog';

export function useDemoTranslation<N extends DemoNamespace>(namespace: N): (key: DemoMessageKey<N>) => string {
  const locale = useContext(LocaleContext);
  return key => translateDemo(locale, namespace, key);
}
