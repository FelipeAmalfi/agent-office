import { describe, expect, it } from 'vitest';
import { catalogs, normalizeLocale, resolveMessage, translate } from './catalog';
import type { Namespace } from './catalog';

describe('AO054 static translation catalog', () => {
  it('I01 has equal nonempty keys and matching placeholders in every locale/module', () => {
    const placeholders = (value: string) => [...value.matchAll(/\{([^}]+)\}/g)].map(match => match[1]).sort();
    const namespaces = Object.keys(catalogs['pt-BR']) as Namespace[];
    expect(Object.keys(catalogs['en-US']).sort()).toEqual(namespaces.sort());
    for (const ns of namespaces) {
      const pt: Record<string, string> = catalogs['pt-BR'][ns];
      const en: Record<string, string> = catalogs['en-US'][ns];
      expect(Object.keys(en).sort()).toEqual(Object.keys(pt).sort());
      for (const key of Object.keys(pt)) {
        expect(pt[key].trim()).not.toBe('');
        expect(en[key].trim()).not.toBe('');
        expect(placeholders(en[key])).toEqual(placeholders(pt[key]));
        const expected = ns === 'budget' && (key === 'draftLimit' || key === 'maximum')
          ? ['amount']
          : ns === 'settings' && key === 'selectAccessible'
            ? ['ordinal', 'title', 'total']
            : [];
        expect(placeholders(pt[key])).toEqual(expected);
      }
    }
  });

  it('I02 resolves exact supported locale and uses Portuguese for every invalid locale', () => {
    expect(normalizeLocale('en-US')).toBe('en-US');
    expect(normalizeLocale('pt-BR')).toBe('pt-BR');
    for (const locale of ['en', 'PT-BR', '', null, undefined, {}, 0]) {
      expect(normalizeLocale(locale)).toBe('pt-BR');
      expect(translate(locale, 'home', 'priorities')).toBe('Prioridades');
    }
    expect(translate('en-US', 'home', 'priorities')).toBe('Priorities');
  });

  it('I03 falls back from missing or empty primary, then to a neutral mark without exposing the key', () => {
    expect(resolveMessage({}, { known: 'Português' }, 'known')).toBe('Português');
    expect(resolveMessage({ known: ' ' }, { known: 'Português' }, 'known')).toBe('Português');
    expect(resolveMessage({ known: 'English' }, { known: 'Português' }, 'known')).toBe('English');
    expect(resolveMessage({}, {}, 'internal.secret')).toBe('—');
    expect(resolveMessage({}, {}, 'toString')).toBe('—');
    expect(resolveMessage({}, {}, '__proto__')).toBe('—');
  });
});
