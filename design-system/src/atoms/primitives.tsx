import type { ComponentPropsWithRef } from 'react';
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
