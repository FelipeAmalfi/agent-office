import type { ComponentPropsWithRef, ReactNode } from 'react';
export type Gap = 'small' | 'medium' | 'large';
type StackProps = ComponentPropsWithRef<'div'> & { readonly gap?: Gap };
export function Stack({ gap = 'medium', className = '', ...props }: StackProps) {
  return <div {...props} className={`ao-ui-stack ao-ui-gap--${gap} ${className}`.trim()} />;
}
type GridProps = StackProps & { readonly columns?: 2 | 3 };
export function Grid({ columns = 2, gap = 'medium', className = '', ...props }: GridProps) {
  return <div {...props} className={`ao-ui-grid ao-ui-grid--${String(columns)} ao-ui-gap--${gap} ${className}`.trim()} />;
}
interface Fact { readonly label: string; readonly value: ReactNode }
type FactsProps = Omit<ComponentPropsWithRef<'dl'>, 'children'> & { readonly items: readonly Fact[]; readonly layout?: 'stack' | 'tiles' };
export function Facts({ items, className = '', layout = 'stack', ...props }: FactsProps) {
  return <dl {...props} className={`ao-ui-facts${layout === 'tiles' ? ' ao-ui-facts--tiles' : ''} ${className}`.trim()}>
    {items.map((item, index) => <div key={index}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}
  </dl>;
}

/** Native list semantics and markers; consumers compose each item. */
type ListProps = Omit<ComponentPropsWithRef<'ul'>, 'ref'> & { readonly ordered?: boolean };
export function ItemList({ ordered = false, className = '', ...props }: ListProps) {
  return ordered
    ? <ol {...props} className={`ao-ui-list ao-ui-list--ordered ${className}`.trim()} />
    : <ul {...props} role="list" className={`ao-ui-list ${className}`.trim()} />;
}
