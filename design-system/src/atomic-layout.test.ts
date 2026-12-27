// @vitest-environment node
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSourceFile, ScriptTarget, isExportDeclaration, isImportDeclaration, isNamedExports, isStringLiteral } from 'typescript';
import { describe, expect, it } from 'vitest';

const root = dirname(fileURLToPath(import.meta.url));
const modules = {
  atoms: ['Button.tsx', 'Icon.tsx', 'BrandMark.tsx', 'primitives.tsx', 'fields.tsx'],
  molecules: ['Panel.tsx', 'Field.tsx', 'feedback.tsx', 'data.tsx'],
  foundations: ['ThemeScope.tsx', 'layout.tsx'],
};
const facade = [
  'BrandMark:./atoms/BrandMark', 'Button:./atoms/Button', 'type ButtonVariant:./atoms/Button',
  'Icon:./atoms/Icon', 'type IconName:./atoms/Icon', 'type IconSize:./atoms/Icon',
  'Eyebrow:./atoms/primitives', 'Badge:./atoms/primitives', 'StatusDot:./atoms/primitives',
  'type BadgeTone:./atoms/primitives',
  ...['Label', 'Input', 'Select', 'Textarea', 'Help', 'ErrorText', 'FieldMessage'].map(name => name + ':./atoms/fields'),
  'Panel:./molecules/Panel', 'PanelHeader:./molecules/Panel', 'Field:./molecules/Field',
  'Feedback:./molecules/feedback', 'EmptyState:./molecules/feedback',
  'Facts:./molecules/data', 'ItemList:./molecules/data',
  'Stack:./foundations/layout', 'Grid:./foundations/layout', 'type Gap:./foundations/layout',
  'ThemeScope:./foundations/ThemeScope',
  ...['createTheme', 'LIGHT_THEME', 'DARK_THEME', 'COLOR_ROLES'].map(name => name + ':./theme'),
  ...['ThemeConfig', 'ThemeColors', 'ColorRole', 'ThemeResult'].map(name => 'type ' + name + ':./theme'),
];

function parse(path: string) {
  return createSourceFile(path, readFileSync(path, 'utf8'), ScriptTarget.Latest, true);
}

describe('AO-038 — atomic internal organization', () => {
  it('Given the DS source, then reusable components occupy their named layers and public anchors remain', () => {
    for (const [layer, names] of Object.entries(modules)) {
      for (const name of names) expect(existsSync(join(root, layer, name)), layer + '/' + name).toBe(true);
    }
    for (const path of ['Button.tsx', 'Icon.tsx', 'BrandMark.tsx', 'primitives.tsx', 'fields.tsx', 'feedback.tsx', 'layout.tsx', 'ThemeScope.tsx']) {
      expect(existsSync(join(root, path)), path).toBe(false);
    }
    for (const path of ['index.ts', 'theme.ts', 'ui.css', 'brand/app.svg', 'brand/light.svg', 'brand/dark.svg', 'brand/lockup.svg']) {
      expect(existsSync(join(root, path)), path).toBe(true);
    }
  });

  it('Given the public facade, then every existing named value and type maps to its intended source', () => {
    const actual: string[] = [];
    for (const statement of parse(join(root, 'index.ts')).statements) {
      if (!isExportDeclaration(statement)) throw new Error('Expected an explicit export declaration');
      const { moduleSpecifier, exportClause } = statement;
      if (!moduleSpecifier || !isStringLiteral(moduleSpecifier) || !exportClause || !isNamedExports(exportClause)) {
        throw new Error('Expected named exports with explicit module path');
      }
      for (const element of exportClause.elements) {
        expect(element.propertyName).toBeUndefined();
        actual.push((statement.isTypeOnly || element.isTypeOnly ? 'type ' : '') + element.name.text + ':' + moduleSpecifier.text);
      }
    }
    expect(actual.sort()).toEqual([...facade].sort());
  });

  it('Given each organized layer, then static relative imports stay within or flow inward without the public facade', () => {
    for (const layer of Object.keys(modules)) {
      for (const name of readdirSync(join(root, layer)).filter(name => /\.tsx?$/.test(name))) {
        const file = join(root, layer, name);
        for (const statement of parse(file).statements) {
          if (!isImportDeclaration(statement) && !isExportDeclaration(statement)) continue;
          const specifier = statement.moduleSpecifier;
          if (!specifier || !isStringLiteral(specifier) || !specifier.text.startsWith('.')) continue;
          const target = relative(root, resolve(dirname(file), specifier.text));
          const targetLayer = target.split(/[\\/]/)[0];
          const allowed = layer === 'molecules' ? ['molecules', 'atoms', 'foundations'] : [layer];
          const isTheme = layer === 'foundations' && target === 'theme';
          expect(allowed.includes(targetLayer) || isTheme, name + ' → ' + target).toBe(true);
        }
      }
    }
  });
});
