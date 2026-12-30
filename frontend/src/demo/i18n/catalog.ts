import { DEFAULT_LOCALE, normalizeLocale, resolveMessage } from '../../i18n/catalog';
import ptDemoCommon from './locales/pt-BR/demoCommon.json';
import ptAgents from './locales/pt-BR/agents.json';
import enAgents from './locales/en-US/agents.json';
import ptKnowledge from './locales/pt-BR/knowledge.json';
import enDemoCommon from './locales/en-US/demoCommon.json';
import enKnowledge from './locales/en-US/knowledge.json';
import ptSettings from './locales/pt-BR/settings.json';
import enSettings from './locales/en-US/settings.json';

// Development gallery namespaces are intentionally independent of the application registry.
export const demoCatalogs = Object.freeze({
  'pt-BR': Object.freeze({ demoCommon: Object.freeze(ptDemoCommon), knowledge: Object.freeze(ptKnowledge), agents: Object.freeze(ptAgents), settings: Object.freeze(ptSettings) }),
  'en-US': Object.freeze({ demoCommon: Object.freeze(enDemoCommon), knowledge: Object.freeze(enKnowledge), agents: Object.freeze(enAgents), settings: Object.freeze(enSettings) }),
});
export type DemoNamespace = keyof typeof demoCatalogs['pt-BR'];
export type DemoMessageKey<N extends DemoNamespace> = keyof typeof demoCatalogs['pt-BR'][N] & string;

export function translateDemo<N extends DemoNamespace>(locale: unknown, namespace: N, key: DemoMessageKey<N>): string {
  return resolveMessage(demoCatalogs[normalizeLocale(locale)][namespace], demoCatalogs[DEFAULT_LOCALE][namespace], key);
}
