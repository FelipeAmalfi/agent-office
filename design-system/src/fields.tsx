import type { ComponentPropsWithRef } from 'react';
export function Field({ className = '', ...props }: ComponentPropsWithRef<'div'>) {
  return <div {...props} className={`ao-ui-field ${className}`.trim()} />;
}
export function Label({ className = '', ...props }: ComponentPropsWithRef<'label'>) {
  return <label {...props} className={`ao-ui-label ${className}`.trim()} />;
}
export function Input({ className = '', ...props }: ComponentPropsWithRef<'input'>) {
  return <input {...props} className={`ao-ui-input ${className}`.trim()} />;
}
export function Select({ className = '', ...props }: ComponentPropsWithRef<'select'>) {
  return <select {...props} className={`ao-ui-select ${className}`.trim()} />;
}
export function Textarea({ className = '', ...props }: ComponentPropsWithRef<'textarea'>) {
  return <textarea {...props} className={`ao-ui-textarea ${className}`.trim()} />;
}
export function Help({ className = '', ...props }: ComponentPropsWithRef<'p'>) {
  return <p {...props} className={`ao-ui-help ${className}`.trim()} />;
}
export function ErrorText({ className = '', ...props }: ComponentPropsWithRef<'p'>) {
  return <p {...props} className={`ao-ui-error ${className}`.trim()} />;
}

/** Stable native polite message: changing validation tone does not replace the live region. */
type FieldMessageProps = ComponentPropsWithRef<'p'> & { readonly invalid: boolean };
export function FieldMessage({ invalid, className = '', ...props }: FieldMessageProps) {
  return <p {...props} className={`ao-ui-${invalid ? 'error' : 'help'} ${className}`.trim()} />;
}
