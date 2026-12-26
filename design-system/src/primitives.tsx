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
export function Eyebrow({ className = '', ...props }: ComponentPropsWithRef<'p'>) {
  return <p {...props} className={`ao-ui-eyebrow ${className}`.trim()} />;
}
export type BadgeTone = 'accent' | 'neutral' | 'good' | 'warn' | 'bad';
type BadgeProps = ComponentPropsWithRef<'span'> & { readonly tone?: BadgeTone };
export function Badge({ tone = 'accent', className = '', ...props }: BadgeProps) {
  return <span {...props} className={`ao-ui-badge ao-ui-badge--${tone} ${className}`.trim()} />;
}

/** Small decorative status marker; a visible status label must accompany it. */
export function StatusDot({ tone }: { readonly tone: BadgeTone }) {
  return <span className={`ao-ui-status-dot ao-ui-status-dot--${tone}`} aria-hidden="true" />;
}
