import type { ComponentPropsWithRef } from 'react';
export function Field({ className = '', ...props }: ComponentPropsWithRef<'div'>) {
  return <div {...props} className={`ao-ui-field ${className}`.trim()} />;
}
