type BrandProps = { readonly variant?: 'app' | 'light' | 'dark'; readonly size?: 24 | 32 | 48 | 96 | 190; readonly label?: string };

export function BrandMark({ variant = 'app', size = 48, label }: BrandProps) {
  const app = variant === 'app';
  const onLight = variant === 'light';
  return <svg width={size} height={size} viewBox={app ? '0 0 190 190' : '0 0 200 200'}
    role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} focusable="false">
    {app && <rect width="190" height="190" rx="42" fill="#142A4C" />}
    <g transform={app ? 'translate(26 26) scale(.69)' : undefined}>
      <path d="M100 38 L167 151 H33 Z" fill="none" stroke={onLight ? '#142A4C' : '#FFFFFF'} strokeWidth="21" strokeLinejoin="round" />
      <g fill="#245FD7" stroke={onLight ? '#FFFFFF' : '#142A4C'} strokeWidth="8">
        <circle cx="100" cy="38" r="29" /><circle cx="167" cy="151" r="29" /><circle cx="33" cy="151" r="29" />
      </g>
    </g>
  </svg>;
}
