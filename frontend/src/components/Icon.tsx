import type { NavigationSection } from '../app/navigation';

type IconName = NavigationSection['icon'] | 'arrow' | 'empty';
const paths: Record<IconName, string> = {
  today: 'M3 5h18v16H3z M7 3v4 M17 3v4 M3 10h18 M7 14h3 M14 14h3 M7 17h3',
  office: 'M4 7h16v14H4z M9 7V4h6v3 M4 13h16 M10 12v3h4v-3',
  build: 'M3 4h7v6H3z M14 14h7v6h-7z M10 7h7v7 M6 10v7h8',
  projects: 'M3 7h7l2 2h9v12H3z M3 7V4h9l2 3h7v2',
  operate: 'M3 12h4l3-7 4 14 3-7h4 M3 3h18v18H3z',
  knowledge: 'M4 4h6v15H4z M10 6h6v13h-6z M17 5l4-1 3 14-4 1z',
  settings: 'M4 7h16 M4 12h16 M4 17h16 M9 5v4 M15 10v4 M10 15v4',
  arrow: 'M5 12h14 M13 6l6 6-6 6',
  empty: 'M4 7h16v13H4z M8 7l2-3h4l2 3 M8 13h8 M8 16h5',
};

export function Icon({ name, size = 24 }: { readonly name: IconName; readonly size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  );
}
