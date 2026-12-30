export const COLOR_ROLES = Object.freeze([
  'primary','onPrimary','primaryContainer','onPrimaryContainer',
  'secondary','onSecondary','secondaryContainer','onSecondaryContainer',
  'tertiary','onTertiary','tertiaryContainer','onTertiaryContainer',
  'surface','onSurface','surfaceVariant','onSurfaceVariant',
  'background','onBackground','outline','outlineVariant','focus',
  'error','onError','errorContainer','onErrorContainer',
  'successContainer','onSuccessContainer','warningContainer','onWarningContainer',
] as const);
export type ColorRole = typeof COLOR_ROLES[number];
export type ThemeColors = Readonly<Record<ColorRole,string>>;
export interface ThemeConfig { readonly mode: 'light' | 'dark'; readonly colors: ThemeColors }
export type ThemeResult = {readonly kind:'valid';readonly theme:ThemeConfig}|{readonly kind:'invalid'};
const INVALID = Object.freeze({kind:'invalid'} as const);

export const LIGHT_THEME: ThemeConfig = Object.freeze({mode:'light',colors:Object.freeze({
  primary:'#245FD7',onPrimary:'#FFFFFF',primaryContainer:'#E6EFFD',onPrimaryContainer:'#1E4D9D',
  secondary:'#1E4D9D',onSecondary:'#FFFFFF',secondaryContainer:'#EEF0F1',onSecondaryContainer:'#4B5A6E',
  tertiary:'#142A4C',onTertiary:'#FFFFFF',tertiaryContainer:'#E1EBFC',onTertiaryContainer:'#142A4C',
  surface:'#FFFFFF',onSurface:'#172A43',surfaceVariant:'#F4F6FA',onSurfaceVariant:'#52647E',
  background:'#F4F6FA',onBackground:'#172A43',outline:'#73849A',outlineVariant:'#DBE3EF',focus:'#245FD7',
  error:'#994131',onError:'#FFFFFF',errorContainer:'#FBE9E5',onErrorContainer:'#994131',
  successContainer:'#E0F3EA',onSuccessContainer:'#14613F',warningContainer:'#FFF0DB',onWarningContainer:'#8A4A0C',
})});
export const DARK_THEME: ThemeConfig = Object.freeze({mode:'dark',colors:Object.freeze({
  primary:'#97BBFF',onPrimary:'#142A4C',primaryContainer:'#243D6A',onPrimaryContainer:'#E6EFFF',
  secondary:'#A7C4FF',onSecondary:'#142A4C',secondaryContainer:'#263A53',onSecondaryContainer:'#E4EDFC',
  tertiary:'#C7D8F9',onTertiary:'#142A4C',tertiaryContainer:'#35485B',onTertiaryContainer:'#F1F5FC',
  surface:'#142A4C',onSurface:'#F4F6FA',surfaceVariant:'#253A55',onSurfaceVariant:'#D4E1FA',
  background:'#101F34',onBackground:'#F4F6FA',outline:'#97A9C2',outlineVariant:'#405673',focus:'#97BBFF',
  error:'#FFB4A5',onError:'#501A12',errorContainer:'#4A2723',onErrorContainer:'#FFD1C6',
  successContainer:'#163D32',onSuccessContainer:'#A8E8CD',warningContainer:'#4A3517',onWarningContainer:'#FFE0AA',
})});

/** Copy only exact own data properties; never invoke accessors or echo malformed input. */
function closedRecord(input:unknown, keys:readonly string[]): Record<string,unknown> | null {
  if (typeof input !== 'object' || input === null) return null;
  const prototype:unknown = Object.getPrototypeOf(input);
  if (prototype !== Object.prototype && prototype !== null) return null;
  const own = Reflect.ownKeys(input);
  if (own.length !== keys.length || own.some(key=>typeof key !== 'string' || !keys.includes(key))) return null;
  const result:Record<string,unknown> = {};
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(input,key);
    if (!descriptor || !Object.hasOwn(descriptor,'value')) return null;
    const value:unknown = descriptor.value;
    result[key] = value;
  }
  return result;
}

function luminance(color:string):number {
  const r = Number.parseInt(color.slice(1,3),16), g = Number.parseInt(color.slice(3,5),16), b = Number.parseInt(color.slice(5,7),16);
  const linear = (value:number) => {const s = value/255;return s<=.04045?s/12.92:((s+.055)/1.055)**2.4;};
  return .2126*linear(r)+.7152*linear(g)+.0722*linear(b);
}
function contrast(a:string,b:string):number {
  const x=luminance(a),y=luminance(b);
  return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
}
const TEXT_PAIRS:readonly (readonly [ColorRole,ColorRole])[] = [
  ['onPrimary','primary'],['onPrimaryContainer','primaryContainer'],
  ['onSecondary','secondary'],['onSecondaryContainer','secondaryContainer'],
  ['onTertiary','tertiary'],['onTertiaryContainer','tertiaryContainer'],
  ['onSurface','surface'],['onSurfaceVariant','surfaceVariant'],['onBackground','background'],
  ['onError','error'],['onErrorContainer','errorContainer'],
  ['onSuccessContainer','successContainer'],['onWarningContainer','warningContainer'],
  // Actual link, muted text, error text and hover/background use in the components.
  ['primary','surface'],['primary','background'],['primary','surfaceVariant'],
  ['onSurfaceVariant','surface'],['onSurfaceVariant','background'],
  ['onSurface','surfaceVariant'],['error','surface'],['error','background'],
];
const CONTROL_PAIRS:readonly (readonly [ColorRole,ColorRole])[] = [
  ['outline','surface'],['outline','background'],['outline','surfaceVariant'],
  ['focus','surface'],['focus','background'],['focus','surfaceVariant'],['focus','primaryContainer'],
];

/** Deliberately no automatic fallback or partial theme. Only opaque canonical #RRGGBB is applied. */
export function createTheme(input:unknown):ThemeResult {
  try {
    const config=closedRecord(input,['mode','colors']);
    if (!config || (config.mode !== 'light' && config.mode !== 'dark')) return INVALID;
    const raw=closedRecord(config.colors,COLOR_ROLES);
    if (!raw) return INVALID;
    const values:Partial<Record<ColorRole,string>>={};
    for (const role of COLOR_ROLES) {
      const color=raw[role];
      if (typeof color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(color)) return INVALID;
      values[role]=color.toUpperCase();
    }
    const colors=Object.freeze(values as ThemeColors);
    if (TEXT_PAIRS.some(([a,b])=>contrast(colors[a],colors[b])<4.5)
      || CONTROL_PAIRS.some(([a,b])=>contrast(colors[a],colors[b])<3)) return INVALID;
    return Object.freeze({kind:'valid',theme:Object.freeze({mode:config.mode,colors})});
  } catch {
    return INVALID;
  }
}
