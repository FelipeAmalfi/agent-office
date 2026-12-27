import { describe, expect, it } from 'vitest';
import { demoCatalogs, translateDemo, formatWhiteboardTitle } from './catalog';
import type { DemoNamespace } from './catalog';

describe('AO059 isolated demonstration translation catalog', () => {
  it('D01 has matching namespaces, keys and exact allowed placeholders in either locale', () => {
    const namespaces = Object.keys(demoCatalogs['pt-BR']) as DemoNamespace[];
    expect(namespaces.sort()).toEqual(['demoCommon', 'knowledge', 'whiteboard']);
    expect(Object.keys(demoCatalogs['en-US']).sort()).toEqual(namespaces);
    for (const ns of namespaces) {
      const pt: Record<string, string> = demoCatalogs['pt-BR'][ns];
      const en: Record<string, string> = demoCatalogs['en-US'][ns];
      expect(Object.keys(en).sort()).toEqual(Object.keys(pt).sort());
      for (const key of Object.keys(pt)) {
        expect(pt[key].trim()).not.toBe('');
        expect(en[key].trim()).not.toBe('');
        const allowed = ns === 'whiteboard' && key === 'title' ? ['{title}'] : [];
        for (const message of [pt[key], en[key]]) {
          expect(message.match(/\{[^{}]+\}/g) ?? []).toEqual(allowed);
          expect(message.replace(/\{[^{}]+\}/g, '')).not.toMatch(/[{}]/);
        }
      }
    }
  });

  it('D02 uses the existing controlled locale and Portuguese fallback', () => {
    for (const locale of [undefined, null, {}, '', 'en', 'PT-BR', 0, 'pt-BR']) {
      expect(translateDemo(locale, 'demoCommon', 'demoMode')).toBe('Modo demonstração');
      expect(translateDemo(locale, 'knowledge', 'emptyTitle')).toBe('Nenhuma fonte fictícia');
      expect(translateDemo(locale, 'whiteboard', 'emptyTitle')).toBe('Nenhum fluxo fictício');
    }
    expect(translateDemo('en-US', 'demoCommon', 'demoMode')).toBe('Demo mode');
    expect(translateDemo('en-US', 'knowledge', 'emptyTitle')).toBe('No fictitious sources');
    expect(translateDemo('en-US', 'whiteboard', 'emptyTitle')).toBe('No fictitious flow');
  });
});

describe('AO063 Whiteboard title template', () => {
  it.each(['pt-BR', 'en-US'])('inserts the fixture title literally in %s', locale => {
    const template = translateDemo(locale, 'whiteboard', 'title');
    expect(formatWhiteboardTitle(template, { title: 'Title {title} $& <example>' })).toBe('Whiteboard · Title {title} $& <example>');
  });
});
