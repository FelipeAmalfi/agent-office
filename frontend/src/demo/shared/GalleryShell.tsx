import type { ReactNode } from 'react';
import { Eyebrow, Label, Select, ThemeScope } from '@agent-office/design-system';
import type { ThemeConfig } from '@agent-office/design-system';
import { useDemoTranslation } from '../i18n/useDemoTranslation';

interface ScenarioOption {
  readonly value: string;
  readonly label: string;
}

interface GalleryShellProps {
  readonly selectedTheme: ThemeConfig;
  readonly themeControlName: string;
  readonly onThemeChange: (value: string) => void;
  readonly scenarioControlName: string;
  readonly scenario: string;
  readonly scenarioOptions: readonly ScenarioOption[];
  readonly onScenarioChange: (value: string) => void;
  readonly banner: string;
  readonly eyebrow: string;
  readonly title: string;
  readonly description: string;
  readonly children: ReactNode;
}

/** Stateless presentation shared by the local catalogue previews. */
export function GalleryShell({
  selectedTheme, themeControlName, onThemeChange,
  scenarioControlName, scenario, scenarioOptions, onScenarioChange,
  banner, eyebrow, title, description, children,
}: GalleryShellProps) {
  const common = useDemoTranslation('demoCommon');
  return (
    <ThemeScope theme={selectedTheme}>
      <aside className="demo-banner" aria-label={common('demoMode')}>
        <p><strong>{banner}</strong></p>
        <Label>
          {common('previewScenario')}
          <Select name={scenarioControlName} value={scenario} onChange={event => { onScenarioChange(event.target.value); }}>
            {scenarioOptions.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </Select>
        </Label>
        <Label>
          {common('previewTheme')}
          <Select name={themeControlName} value={selectedTheme.mode} onChange={event => { onThemeChange(event.target.value); }}>
            <option value="light">{common('lightTheme')}</option>
            <option value="dark">{common('darkTheme')}</option>
          </Select>
        </Label>
      </aside>
      <main className="main-content">
        <header className="page-heading">
          <Eyebrow>{eyebrow}</Eyebrow>
          <h1>{title}</h1>
          <p>{description}</p>
        </header>
        {children}
      </main>
    </ThemeScope>
  );
}
