import type { ComponentPropsWithRef, ReactNode } from 'react';
import { Icon } from '../atoms/Icon';
type FeedbackKind = 'info' | 'status' | 'error';
type FeedbackProps = Omit<ComponentPropsWithRef<'div'>, 'role' | 'aria-live' | 'aria-atomic'> & { readonly kind: FeedbackKind };
export function Feedback({ kind, className = '', ...props }: FeedbackProps) {
  return <div {...props} role={kind === 'error' ? 'alert' : kind === 'status' ? 'status' : undefined}
    aria-live={kind === 'status' ? 'polite' : undefined} aria-atomic={kind === 'status' ? true : undefined}
    className={`ao-ui-feedback ao-ui-feedback--${kind} ${className}`.trim()} />;
}
interface EmptyStateProps { readonly title: string; readonly heading?: 'h2' | 'h3'; readonly children: ReactNode }
export function EmptyState({ title, heading: Heading = 'h2', children }: EmptyStateProps) {
  return <section className="ao-ui-empty" aria-label={title}>
    <div className="ao-ui-empty-icon"><Icon name="empty" size={32} /></div>
    <Heading className="ao-ui-heading">{title}</Heading>
    <div className="ao-ui-description">{children}</div>
  </section>;
}
