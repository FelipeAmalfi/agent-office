import ptBudget from './locales/pt-BR/budget.json';
import enBudget from './locales/en-US/budget.json';
import ptCommon from './locales/pt-BR/common.json';
import ptHome from './locales/pt-BR/home.json';
import ptConnectivity from './locales/pt-BR/connectivity.json';
import ptFeed from './locales/pt-BR/feed.json';
import ptKnowledge from './locales/pt-BR/knowledge.json';
import enCommon from './locales/en-US/common.json';
import enHome from './locales/en-US/home.json';
import enConnectivity from './locales/en-US/connectivity.json';
import enFeed from './locales/en-US/feed.json';
import enKnowledge from './locales/en-US/knowledge.json';

export const DEFAULT_LOCALE = 'pt-BR';
export type Locale = 'pt-BR' | 'en-US';
export const catalogs = Object.freeze({
  'pt-BR': Object.freeze({ common: Object.freeze(ptCommon), home: Object.freeze(ptHome), connectivity: Object.freeze(ptConnectivity), feed: Object.freeze(ptFeed), budget: Object.freeze(ptBudget), knowledge: Object.freeze(ptKnowledge) }),
  'en-US': Object.freeze({ common: Object.freeze(enCommon), home: Object.freeze(enHome), connectivity: Object.freeze(enConnectivity), feed: Object.freeze(enFeed), budget: Object.freeze(enBudget), knowledge: Object.freeze(enKnowledge) }),
});
export type Namespace = keyof typeof catalogs['pt-BR'];
export type MessageKey<N extends Namespace> = keyof typeof catalogs['pt-BR'][N] & string;

export function normalizeLocale(locale: unknown): Locale {
  return locale === 'en-US' ? locale : DEFAULT_LOCALE;
}

function knownMessage(catalog: Readonly<Record<string, string>>, key: string): string | undefined {
  if (!Object.hasOwn(catalog, key)) return undefined;
  const value = catalog[key];
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined;
}

/** Resolve static presentation strings, with explicit fallback and no raw-key display. */
export function resolveMessage(primary: Readonly<Record<string, string>>, fallback: Readonly<Record<string, string>>, key: string): string {
  return knownMessage(primary, key) ?? knownMessage(fallback, key) ?? '—';
}

export function translate<N extends Namespace>(locale: unknown, namespace: N, key: MessageKey<N>): string {
  return resolveMessage(catalogs[normalizeLocale(locale)][namespace], catalogs[DEFAULT_LOCALE][namespace], key);
}
