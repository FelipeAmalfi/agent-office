import type { ReactNode } from 'react';
import { Icon } from './Icon';

export function EmptyState({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <section className="empty-state" aria-label={title}>
      <div className="empty-state__icon"><Icon name="empty" size={29} /></div>
      <h2>{title}</h2>
      <p>{children}</p>
    </section>
  );
}
