import type { ComponentPropsWithRef } from 'react';
export type Gap = 'small' | 'medium' | 'large';
type StackProps = ComponentPropsWithRef<'div'> & { readonly gap?: Gap };
export function Stack({ gap = 'medium', className = '', ...props }: StackProps) {
  return <div {...props} className={`ao-ui-stack ao-ui-gap--${gap} ${className}`.trim()} />;
}
type GridProps = StackProps & { readonly columns?: 2 | 3 };
export function Grid({ columns = 2, gap = 'medium', className = '', ...props }: GridProps) {
  return <div {...props} className={`ao-ui-grid ao-ui-grid--${String(columns)} ao-ui-gap--${gap} ${className}`.trim()} />;
}
