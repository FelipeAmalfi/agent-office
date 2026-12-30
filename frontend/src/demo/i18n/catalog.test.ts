import { describe, expect, it } from 'vitest';
import { demoCatalogs, translateDemo } from './catalog';
import type { DemoNamespace } from './catalog';

describe('AO059 isolated demonstration translation catalog', () => {
  it('D01 has matching namespaces, keys and only declared placeholders in either locale', () => {
    const namespaces = Object.keys(demoCatalogs['pt-BR']) as DemoNamespace[];
    expect(namespaces.sort()).toEqual(['agents', 'demoCommon', 'knowledge', 'settings']);
    expect(Object.keys(demoCatalogs['en-US']).sort()).toEqual(namespaces);
    for (const ns of namespaces) {
      const pt: Record<string, string> = demoCatalogs['pt-BR'][ns];
      const en: Record<string, string> = demoCatalogs['en-US'][ns];
      expect(Object.keys(en).sort()).toEqual(Object.keys(pt).sort());
      for (const key of Object.keys(pt)) {
        expect(pt[key].trim()).not.toBe('');
        expect(en[key].trim()).not.toBe('');
        const expectedTokens = ns === 'agents' && key === 'selectionLabel'
          ? ['{name}', '{ordinal}', '{total}']
          : ns === 'settings' && key === 'selectAria' ? ['{ordinal}', '{title}', '{total}'] : [];
        for (const message of [pt[key], en[key]]) {
          const tokens = message.match(/\{[^{}]+\}/g) ?? [];
          expect(tokens.sort()).toEqual(expectedTokens);
          expect(message.replace(/\{[^{}]+\}/g, '')).not.toMatch(/[{}]/);
        }
      }
    }
  });

  it('D02 uses the existing controlled locale and Portuguese fallback', () => {
    for (const locale of [undefined, null, {}, '', 'en', 'PT-BR', 0, 'pt-BR']) {
      expect(translateDemo(locale, 'demoCommon', 'demoMode')).toBe('Modo demonstração');
      expect(translateDemo(locale, 'knowledge', 'emptyTitle')).toBe('Nenhuma fonte fictícia');
      expect(translateDemo(locale, 'agents', 'emptyTitle')).toBe('Nenhum agente fictício');
      expect(translateDemo(locale, 'settings', 'title')).toBe('Configurações · demonstração');
    }
    expect(translateDemo('en-US', 'demoCommon', 'demoMode')).toBe('Demo mode');
    expect(translateDemo('en-US', 'knowledge', 'emptyTitle')).toBe('No fictitious sources');
    expect(translateDemo('en-US', 'agents', 'emptyTitle')).toBe('No fictitious agents');
    expect(translateDemo('en-US', 'settings', 'title')).toBe('Settings · demonstration');
  });
});
