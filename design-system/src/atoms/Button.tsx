import type { ComponentPropsWithRef } from 'react';

export type ButtonVariant = 'primary' | 'quiet' | 'text' | 'selection';
type ButtonProps = ComponentPropsWithRef<'button'> & { readonly variant?: ButtonVariant };

export function Button({ variant = 'primary', type = 'button', className = '', ...props }: ButtonProps) {
  return <button {...props} type={type} className={`ao-ui-button ao-ui-button--${variant} ${className}`.trim()} />;
}
