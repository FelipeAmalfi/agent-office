import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { createTheme, LIGHT_THEME, DARK_THEME, ThemeScope, COLOR_ROLES } from './index';

it('W3 valid custom themes copy, normalize and freeze without partial fallback', () => {
  const colors = { ...LIGHT_THEME.colors, primary: '#194dab' };
  const result = createTheme({ mode: 'light', colors });
  expect(result.kind).toBe('valid');
  if (result.kind !== 'valid') throw new Error('Expected valid theme');
  expect(result.theme.colors.primary).toBe('#194DAB');
  colors.primary = '#000000';
  expect(result.theme.colors.primary).toBe('#194DAB');
  expect(Object.isFrozen(result.theme)).toBe(true);
  expect(Object.isFrozen(result.theme.colors)).toBe(true);
  for (const theme of [LIGHT_THEME, DARK_THEME]) expect(createTheme(theme).kind).toBe('valid');
});

it('W3 rejects low contrast, malformed and CSS-like values without echo', () => {
  for (const colors of [
    { ...LIGHT_THEME.colors, primary: '#FFFFFF' },
    { ...LIGHT_THEME.colors, outline: '#FFFFFF' },
    { ...LIGHT_THEME.colors, focus: '#FFFFFF' },
    { ...LIGHT_THEME.colors, primary: 'url(https://example.test)' },
    { ...LIGHT_THEME.colors, primary: '#12345678' },
    { ...LIGHT_THEME.colors, primary: '#123' },
    { ...LIGHT_THEME.colors, primary: null },
    { ...LIGHT_THEME.colors, extra: '#112233' },
  ]) expect(createTheme({ mode: 'light', colors })).toEqual({ kind: 'invalid' });
  expect(createTheme({ mode: 'other', colors: LIGHT_THEME.colors })).toEqual({ kind: 'invalid' });
  expect(createTheme({ mode: 'light', colors: {}, extra: 'x' })).toEqual({ kind: 'invalid' });
});

it('W3 exact plain data record, no inherited/accessor or proxy error, null prototype accepted', () => {
  const getter = vi.fn(() => '#245FD7');
  const accessor = { ...LIGHT_THEME.colors };
  Object.defineProperty(accessor, 'primary', { get: getter, enumerable: true });
  const inherited = Object.create(LIGHT_THEME.colors) as unknown;
  const trap = new Proxy({ ...LIGHT_THEME.colors }, { ownKeys() { throw new Error('private marker'); } });
  for (const colors of [accessor, inherited, trap, [], null, { ...LIGHT_THEME.colors, [Symbol()]: '#112233' }]) {
    expect(createTheme({ mode: 'light', colors })).toEqual({ kind: 'invalid' });
  }
  expect(getter).not.toHaveBeenCalled();
  const plain = Object.assign(Object.create(null) as object, LIGHT_THEME.colors);
  expect(createTheme({ mode: 'light', colors: plain }).kind).toBe('valid');
});

it('W3 theme scope is explicit, nested themes independent, invalid never renders children', () => {
  const { container } = render(<><ThemeScope theme={LIGHT_THEME}><span>Claro</span><ThemeScope theme={DARK_THEME}><span>Escuro</span></ThemeScope></ThemeScope><span>Fora</span></>);
  const light = screen.getByText('Claro').closest('.ao-ui');
  const dark = screen.getByText('Escuro').closest('.ao-ui');
  expect(light).toHaveAttribute('data-ao-theme', 'light');
  expect(dark).toHaveAttribute('data-ao-theme', 'dark');
  expect(light).not.toBe(dark);
  expect(light?.getAttribute('style')).toContain('--ao-ui-primary: #245FD7');
  expect(dark?.getAttribute('style')).toContain('--ao-ui-primary: #97BBFF');
  expect(screen.getByText('Fora').closest('.ao-ui')).toBeNull();
  expect(container.querySelectorAll('.ao-ui')).toHaveLength(2);
  render(<ThemeScope theme={{...LIGHT_THEME, colors:{...LIGHT_THEME.colors,primary:'#FFFFFF'}}}><span>Não renderizar</span></ThemeScope>);
  expect(screen.queryByText('Não renderizar')).toBeNull();
});


it('W3 public role whitelist cannot be mutated to accept an unknown key', () => {
  const roles = COLOR_ROLES as unknown as string[];
  const index = roles.indexOf('outlineVariant');
  const original = roles[index];
  let changed: boolean;
  let attack: ReturnType<typeof createTheme>;
  try {
    changed = Reflect.set(roles, index, 'unknownRole');
    const { outlineVariant, ...other } = LIGHT_THEME.colors;
    attack = createTheme({mode:'light',colors:{...other,unknownRole:outlineVariant}});
  } finally {
    if (roles[index] !== original) Reflect.set(roles, index, original);
  }
  expect(attack).toEqual({kind:'invalid'});
  expect(changed).toBe(false);
  expect(Object.isFrozen(COLOR_ROLES)).toBe(true);
  expect(COLOR_ROLES).toHaveLength(29);
  expect(createTheme(LIGHT_THEME).kind).toBe('valid');
});

it('W3 rejects trailing line terminators rather than normalizing a noncanonical hex', () => {
  for (const ending of ['\n','\r','\r\n','\u2028','\u2029']) {
    expect(createTheme({mode:'light',colors:{...LIGHT_THEME.colors,primary:'#245FD7'+ending}})).toEqual({kind:'invalid'});
  }
});

it('AO026 rejects custom theme whose Home CTA focus disappears against primaryContainer', () => {
  const colors = { ...LIGHT_THEME.colors, primaryContainer: LIGHT_THEME.colors.focus, onPrimaryContainer: '#FFFFFF' };
  expect(createTheme({ mode:'light', colors })).toEqual({kind:'invalid'});
  expect(createTheme(LIGHT_THEME).kind).toBe('valid');
  expect(createTheme(DARK_THEME).kind).toBe('valid');
});
