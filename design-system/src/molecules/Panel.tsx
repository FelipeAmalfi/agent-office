import type { ComponentPropsWithRef } from 'react';

type PanelProps =
  | (ComponentPropsWithRef<'section'> & { readonly as?: 'section' | 'article'; readonly appearance?: 'default' | 'subtle' })
  | (ComponentPropsWithRef<'div'> & { readonly as: 'div'; readonly appearance?: 'default' | 'subtle' });
export function Panel(props: PanelProps) {
  if (props.as === 'div') {
    const { as: Tag, className = '', appearance = 'default', ...native } = props;
    return <Tag {...native} className={`ao-ui-panel${appearance === 'subtle' ? ' ao-ui-panel--subtle' : ''} ${className}`.trim()} />;
  }
  const { as: Tag = 'section', className = '', appearance = 'default', ...native } = props;
  return <Tag {...native} className={`ao-ui-panel${appearance === 'subtle' ? ' ao-ui-panel--subtle' : ''} ${className}`.trim()} />;
}
export function PanelHeader({ className = '', ...props }: ComponentPropsWithRef<'div'>) {
  return <div {...props} className={`ao-ui-panel-header ${className}`.trim()} />;
}
