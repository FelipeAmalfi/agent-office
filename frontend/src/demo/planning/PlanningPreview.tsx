import { useState } from 'react';
import {
  Badge, DARK_THEME, EmptyState, Eyebrow, Facts, Feedback, Grid, ItemList,
  Label, LIGHT_THEME, Panel, PanelHeader, Select, Stack, ThemeScope,
} from '@agent-office/design-system';
import type { ThemeConfig } from '@agent-office/design-system';
import { atlas, parsePreviewState } from './planning-example';
import type { PreviewState } from './planning-example';
import { projectMarkdownPreview } from './markdown-preview';
import { atlasRevision4 } from './comparison-example';
import { comparePlanningRevisions } from './revision-comparison';
import { useDemoTranslation } from '../i18n/useDemoTranslation';
import { formatWhiteboardTitle } from '../i18n/catalog';

function PlanningContent({ state }: { readonly state: PreviewState }) {
  const t = useDemoTranslation('whiteboard');
  if (state === 'empty') {
    return <EmptyState title={t('emptyTitle')}>{t('emptyDescription')}</EmptyState>;
  }
  if (state === 'unavailable') {
    return <Feedback kind="error">{t('unavailableMessage')}</Feedback>;
  }
  const markdown = projectMarkdownPreview(atlas);
  if (markdown.kind === 'unavailable') return <Feedback kind="error">{t('unavailableMessage')}</Feedback>;
  const comparison = comparePlanningRevisions(atlas, atlasRevision4);
  if (comparison.kind === 'unavailable') return <Feedback kind="error">{t('unavailableMessage')}</Feedback>;
  return (
    <Stack>
      <Grid>
        <Panel aria-labelledby="planning-flow-title">
          <Stack>
            <PanelHeader>
              <h2 id="planning-flow-title" className="ao-ui-heading">{t('flowTitle')}</h2>
              <Badge tone="neutral">{t('readOnly')}</Badge>
            </PanelHeader>
            <ItemList ordered aria-label={t('flowTitle')}>
              {atlas.steps.map(step => <li key={step.id}><Panel as="div" appearance="subtle">{step.title}</Panel></li>)}
            </ItemList>
          </Stack>
        </Panel>
        <Stack>
          <Panel aria-labelledby="planning-description-title">
            <h2 id="planning-description-title" className="ao-ui-heading">{t('description')}</h2>
            <Facts items={[{label: t('exampleVersion'), value: atlas.version}, {label: t('objective'), value: atlas.description ?? t('objectiveAbsent')}]} />
          </Panel>
          <Panel aria-labelledby="planning-question-title">
            <PanelHeader>
              <h2 id="planning-question-title" className="ao-ui-heading">{t('openQuestions')}</h2>
              <Badge tone="warn">{t('openStatus')}</Badge>
            </PanelHeader>
            <p>{atlas.openQuestion?.text ?? t('questionAbsent')}</p>
          </Panel>
        </Stack>
      </Grid>
      <Panel aria-labelledby="planning-markdown-title">
        <Stack>
          <PanelHeader>
            <h2 id="planning-markdown-title" className="ao-ui-heading">{t('markdownTitle')}</h2>
            <Badge tone="neutral">{t('readOnly')}</Badge>
          </PanelHeader>
          <p>{t('markdownBoundary')}</p>
          <Panel as="div" appearance="subtle">
            <Stack gap="small">
              {markdown.lines.map((line, index) => <p key={index}>{line}</p>)}
            </Stack>
          </Panel>
        </Stack>
      </Panel>
      <Panel aria-labelledby="planning-comparison-title">
        <Stack>
          <PanelHeader>
            <h2 id="planning-comparison-title" className="ao-ui-heading">{t('comparisonTitle')}</h2>
            <Badge tone="neutral">{t('readOnly')}</Badge>
          </PanelHeader>
          <p>{t('comparisonBoundary')}</p>
          <Panel as="div" appearance="subtle">
            <Stack gap="small">
              {comparison.lines.map((line, index) => <p key={index}>{line}</p>)}
            </Stack>
          </Panel>
        </Stack>
      </Panel>
    </Stack>
  );
}

/** Presentation-only demo, with no application, browser storage or service effects. */
export function PlanningPreview({ theme }: { readonly theme: ThemeConfig }) {
  const t = useDemoTranslation('whiteboard');
  const common = useDemoTranslation('demoCommon');
  const [selectedTheme, setSelectedTheme] = useState(theme);
  const [state, setState] = useState<PreviewState>('populated');

  return (
    <ThemeScope theme={selectedTheme}>
      <aside className="demo-banner" aria-label={common('demoMode')}>
        <p><strong>{t('banner')}</strong></p>
        <Label>
          {common('previewScenario')}
          <Select name="planning-state" value={state} onChange={event => { setState(parsePreviewState(event.target.value)); }}>
            <option value="populated">{t('populated')}</option>
            <option value="empty">{t('empty')}</option>
            <option value="unavailable">{t('unavailable')}</option>
          </Select>
        </Label>
        <Label>
          {common('previewTheme')}
          <Select name="planning-theme" value={selectedTheme.mode} onChange={event => {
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
          <h1>{formatWhiteboardTitle(t('title'), { title: atlas.title })}</h1>
          <p>{t('subtitle')}</p>
        </header>
        <PlanningContent state={state} />
      </main>
    </ThemeScope>
  );
}
