import { useState } from 'react';
import {
  Badge, Button, DARK_THEME, EmptyState, Facts, Feedback, Grid,
  LIGHT_THEME, Panel, PanelHeader, Stack,
} from '@agent-office/design-system';
import type { ThemeConfig } from '@agent-office/design-system';
import { GalleryShell } from '../shared/GalleryShell';
import { useDemoTranslation } from '../i18n/useDemoTranslation';
import { formatSettingsSelection } from './settings-copy';
import { settingsExamplesFor, parseSettingsPreviewState, resolveSettingsDetail } from './settings-example';
import type { SettingsExample, SettingsPreviewState } from './settings-example';

function SettingsDetail({ example }: { readonly example: SettingsExample }) {
  const t = useDemoTranslation('settings');
  return (
    <Panel aria-labelledby="settings-detail-title">
      <Stack>
        <PanelHeader>
          <h2 id="settings-detail-title" className="ao-ui-heading">{t('detailTitle')}</h2>
          <Badge tone="neutral">{t('readOnly')}</Badge>
        </PanelHeader>
        <h3 className="ao-ui-heading">{example.title}</h3>
        <Facts items={[
          { label: t('category'), value: example.category },
          { label: t('summary'), value: example.summary },
          { label: t('topic'), value: example.topic ?? t('notInformed') },
          { label: t('note'), value: example.note ?? t('notInformed') },
        ]} />
        <p>{t('noChanges')}</p>
      </Stack>
    </Panel>
  );
}

export function SettingsContent({ examples, selectedId, onSelect }: {
  readonly examples: readonly SettingsExample[];
  readonly selectedId: unknown;
  readonly onSelect: (id: string) => void;
}) {
  const t = useDemoTranslation('settings');
  const selected = resolveSettingsDetail(examples, selectedId);
  if (!selected) return <Feedback kind="error">{t('unavailable')}</Feedback>;
  return (
    <Grid>
      <Panel aria-labelledby="settings-catalog-title">
        <Stack>
          <PanelHeader>
            <h2 id="settings-catalog-title" className="ao-ui-heading">{t('catalogTitle')}</h2>
            <Badge tone="neutral">{t('sample')}</Badge>
          </PanelHeader>
          {examples.map((example, index) => (
            <Panel key={example.id} as="div" appearance="subtle">
              <Stack gap="small">
                <Button
                  variant="selection"
                  aria-label={formatSettingsSelection(t('selectAria'), { title: example.title, ordinal: index + 1, total: examples.length })}
                  aria-pressed={example.id === selected.id}
                  onClick={() => { onSelect(example.id); }}
                >
                  <span>{example.title}</span>
                  <span>{example.id === selected.id ? t('selected') : t('select')}</span>
                </Button>
                <Facts items={[
                  { label: t('category'), value: example.category },
                  { label: t('summary'), value: example.summary },
                ]} />
              </Stack>
            </Panel>
          ))}
        </Stack>
      </Panel>
      <SettingsDetail example={selected} />
    </Grid>
  );
}

function initialSelection(state: SettingsPreviewState): string | null {
  return settingsExamplesFor(state)[0]?.id ?? null;
}

/** Developer-only descriptions and local viewing selection. */
export function SettingsPreview({ theme }: { readonly theme: ThemeConfig }) {
  const t = useDemoTranslation('settings');
  const [selectedTheme, setSelectedTheme] = useState(theme);
  const [state, setState] = useState<SettingsPreviewState>('populated');
  const [selectedId, setSelectedId] = useState<string | null>(() => initialSelection('populated'));

  function selectScenario(value: string) {
    const next = parseSettingsPreviewState(value);
    setState(next);
    setSelectedId(initialSelection(next));
  }

  function content() {
    if (state === 'loading') return <Feedback kind="status">{t('loading')}</Feedback>;
    if (state === 'empty') return <EmptyState title={t('emptyTitle')}>{t('emptyDetail')}</EmptyState>;
    if (state === 'unavailable') return <Feedback kind="error">{t('unavailable')}</Feedback>;
    return <SettingsContent examples={settingsExamplesFor(state)} selectedId={selectedId} onSelect={setSelectedId} />;
  }

  return (
    <GalleryShell
      selectedTheme={selectedTheme}
      themeControlName="settings-theme"
      onThemeChange={value => { setSelectedTheme(value === 'dark' ? DARK_THEME : LIGHT_THEME); }}
      scenarioControlName="settings-state"
      scenario={state}
      scenarioOptions={[
        { value: 'populated', label: t('exampleCategories') },
        { value: 'duplicates', label: t('duplicates') },
        { value: 'loading', label: t('loadingOption') },
        { value: 'empty', label: t('emptyOption') },
        { value: 'unavailable', label: t('unavailableOption') },
      ]}
      onScenarioChange={selectScenario}
      banner={t('banner')}
      eyebrow={t('eyebrow')}
      title={t('title')}
      description={t('description')}
    >
      {content()}
    </GalleryShell>
  );
}
