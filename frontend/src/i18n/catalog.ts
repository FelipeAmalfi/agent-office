import ptCommon from './locales/pt-BR/common.json';
import ptHome from './locales/pt-BR/home.json';
import ptConnectivity from './locales/pt-BR/connectivity.json';
import enCommon from './locales/en-US/common.json';
import enHome from './locales/en-US/home.json';
import enConnectivity from './locales/en-US/connectivity.json';

export const DEFAULT_LOCALE = 'pt-BR';
export type Locale = 'pt-BR' | 'en-US';
export const catalogs = {
  'pt-BR': { common: ptCommon, home: ptHome, connectivity: ptConnectivity },
  'en-US': { common: enCommon, home: enHome, connectivity: enConnectivity },
} as const;
export type Namespace = keyof typeof catalogs['pt-BR'];
export type MessageKey<N extends Namespace> = keyof typeof catalogs['pt-BR'][N] & string;

export function normalizeLocale(_locale: unknown): Locale {
  return DEFAULT_LOCALE;
}

export function resolveMessage(_primary: Readonly<Record<string, string>>, _fallback: Readonly<Record<string, string>>, _key: string): string {
  return '—';
}

export function translate<N extends Namespace>(_locale: unknown, _namespace: N, _key: MessageKey<N>): string {
  return '—';
}
