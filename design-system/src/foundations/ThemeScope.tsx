import type { ReactNode } from 'react';
import { COLOR_ROLES, createTheme } from '../theme';
import type { ThemeConfig } from '../theme';

export function ThemeScope({theme,children}: {readonly theme:ThemeConfig;readonly children:ReactNode}) {
  const result=createTheme(theme);
  if(result.kind!=='valid') return null;
  const style:Record<string,string>={colorScheme:result.theme.mode};
  for(const role of COLOR_ROLES) {
    const property='--ao-ui-'+role.replace(/[A-Z]/g,match=>'-'+match.toLowerCase());
    style[property]=result.theme.colors[role];
  }
  return <div className="ao-ui" data-ao-theme={result.theme.mode} style={style}>{children}</div>;
}
