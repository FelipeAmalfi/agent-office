import { useState } from 'react';
import {
  Badge, DARK_THEME, EmptyState, Eyebrow, Facts, Feedback, Grid,
  Label, LIGHT_THEME, Panel, PanelHeader, Select, Stack, ThemeScope,
} from '@agent-office/design-system';
import type { ThemeConfig } from '@agent-office/design-system';
import { useDemoTranslation } from '../i18n/useDemoTranslation';
import { aurora, parseKnowledgePreviewState } from './knowledge-example';
import type { KnowledgePreviewState } from './knowledge-example';

function KnowledgeContent({ state }: { readonly state: KnowledgePreviewState }) {
  const t = useDemoTranslation('knowledge');
  if (state === 'empty') {
    return <EmptyState title={t('emptyTitle')}>{t('emptyDetail')}</EmptyState>;
  }
  if (state === 'unavailable') {
    return <Feedback kind="error">{t('unavailable')}</Feedback>;
  }
  return (
    <Grid>
      <Panel aria-labelledby="knowledge-catalog-title">
        <Stack>
          <PanelHeader>
            <h2 id="knowledge-catalog-title" className="ao-ui-heading">{t('catalogTitle')}</h2>
            <Badge tone="neutral">{t('sample')}</Badge>
          </PanelHeader>
          <Panel as="div" appearance="subtle">
            <Stack>
              <h3 className="ao-ui-heading">{aurora.title}</h3>
              <Facts items={[
                { label: t('exampleSpace'), value: aurora.space },
                { label: t('fictitiousOrigin'), value: aurora.origin },
                { label: t('exampleClassification'), value: aurora.classification },
                { label: t('illustrativeUpdate'), value: aurora.freshness },
              ]} />
            </Stack>
          </Panel>
        </Stack>
      </Panel>
      <Panel aria-labelledby="knowledge-reference-title">
        <Stack>
          <PanelHeader>
            <h2 id="knowledge-reference-title" className="ao-ui-heading">{t('referenceTitle')}</h2>
            <Badge tone="neutral">{t('readOnly')}</Badge>
          </PanelHeader>
          <Facts items={[
            { label: t('exampleVersion'), value: aurora.version },
            { label: t('illustrativeLocation'), value: aurora.anchor },
            { label: t('illustrativeExcerpt'), value: aurora.excerpt },
          ]} />
          <p>{t('referenceDisclaimer')}</p>
        </Stack>
      </Panel>
    </Grid>
  );
}

/** Developer-only static catalogue sample. No retrieval, persistence or authorization. */
export function KnowledgePreview({ theme }: { readonly theme: ThemeConfig }) {
  const common = useDemoTranslation('demoCommon');
  const t = useDemoTranslation('knowledge');
  const [selectedTheme, setSelectedTheme] = useState(theme);
  const [state, setState] = useState<KnowledgePreviewState>('populated');

  return (
    <ThemeScope theme={selectedTheme}>
      <aside className="demo-banner" aria-label={common('demoMode')}>
        <p><strong>{t('banner')}</strong></p>
        <Label>
          {common('previewScenario')}
          <Select name="knowledge-state" value={state} onChange={event => { setState(parseKnowledgePreviewState(event.target.value)); }}>
            <option value="populated">{t('scenarioPopulated')}</option>
            <option value="empty">{t('scenarioEmpty')}</option>
            <option value="unavailable">{t('scenarioUnavailable')}</option>
          </Select>
        </Label>
        <Label>
          {common('previewTheme')}
          <Select name="knowledge-theme" value={selectedTheme.mode} onChange={event => {
            setSelectedTheme(event.target.value === 'dark' ? DARK_THEME : LIGHT_THEME);
          }}>
            <option value="light">{common('lightTheme')}</option>
            <option value="dark">{common('darkTheme')}</option>
          </Select>
        </Label>
      </aside>
      <main className="main-content">
        <header className="page-heading">
          <Eyebrow>{t('eyebrow')}</Eyebrow>
          <h1>{t('title')}</h1>
          <p>{t('description')}</p>
        </header>
        <KnowledgeContent state={state} />
        <Panel aria-labelledby="knowledge-boundaries-title">
          <Stack>
            <h2 id="knowledge-boundaries-title" className="ao-ui-heading">{t('boundariesTitle')}</h2>
            <p>{t('boundariesDisclaimer')}</p>
            <p>{t('boundariesDetail')}</p>
          </Stack>
        </Panel>
      </main>
    </ThemeScope>
  );
}
