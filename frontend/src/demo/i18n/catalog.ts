import { DEFAULT_LOCALE, normalizeLocale, resolveMessage } from '../../i18n/catalog';
import ptDemoCommon from './locales/pt-BR/demoCommon.json';
import ptKnowledge from './locales/pt-BR/knowledge.json';
import enDemoCommon from './locales/en-US/demoCommon.json';
import enKnowledge from './locales/en-US/knowledge.json';
import ptWhiteboard from './locales/pt-BR/whiteboard.json';
import enWhiteboard from './locales/en-US/whiteboard.json';

// Development gallery namespaces are intentionally independent of the application registry.
export const demoCatalogs = Object.freeze({
  'pt-BR': Object.freeze({ demoCommon: Object.freeze(ptDemoCommon), knowledge: Object.freeze(ptKnowledge), whiteboard: Object.freeze(ptWhiteboard) }),
  'en-US': Object.freeze({ demoCommon: Object.freeze(enDemoCommon), knowledge: Object.freeze(enKnowledge), whiteboard: Object.freeze(enWhiteboard) }),
});
export type DemoNamespace = keyof typeof demoCatalogs['pt-BR'];
export type DemoMessageKey<N extends DemoNamespace> = keyof typeof demoCatalogs['pt-BR'][N] & string;

export function translateDemo<N extends DemoNamespace>(locale: unknown, namespace: N, key: DemoMessageKey<N>): string {
  return resolveMessage(demoCatalogs[normalizeLocale(locale)][namespace], demoCatalogs[DEFAULT_LOCALE][namespace], key);
}

/** One literal substitution; values are rendered as React text, never as markup. */
export function formatWhiteboardTitle(template: string, values: Readonly<{ title: string }>): string {
  return template.replace('{title}', () => values.title);
}
