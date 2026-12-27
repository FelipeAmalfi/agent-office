import { useState } from 'react';
import {
  Badge, Button, DARK_THEME, EmptyState, Facts, Feedback, Grid,
  LIGHT_THEME, Panel, PanelHeader, Stack,
} from '@agent-office/design-system';
import type { ThemeConfig } from '@agent-office/design-system';
import { useDemoTranslation } from '../i18n/useDemoTranslation';
import { formatAgentSelection } from './agent-copy';
import { GalleryShell } from '../shared/GalleryShell';
import { agentExamplesFor, parseAgentsPreviewState, resolveAgentDetail } from './agents-example';
import type { AgentExample, AgentsPreviewState } from './agents-example';

function AgentDetail({ agent }: { readonly agent: AgentExample }) {
  const t = useDemoTranslation('agents');
  return (
    <Panel aria-labelledby="agent-detail-title">
      <Stack>
        <PanelHeader>
          <h2 id="agent-detail-title" className="ao-ui-heading">{t('detail')}</h2>
          <Badge tone="neutral">{t('readOnly')}</Badge>
        </PanelHeader>
        <h3 className="ao-ui-heading">{agent.name}</h3>
        <Facts items={[
          { label: t('role'), value: agent.role },
          { label: t('summary'), value: agent.summary },
          { label: t('specialization'), value: agent.specialization ?? t('notInformed') },
          { label: t('note'), value: agent.note ?? t('notInformed') },
        ]} />
        <p>{t('detailDisclaimer')}</p>
      </Stack>
    </Panel>
  );
}

export function AgentContent({ examples, selectedId, onSelect }: {
  readonly examples: readonly AgentExample[];
  readonly selectedId: unknown;
  readonly onSelect: (id: string) => void;
}) {
  const t = useDemoTranslation('agents');
  const selected = resolveAgentDetail(examples, selectedId);
  if (!selected) return <Feedback kind="error">{t('unavailable')}</Feedback>;
  return (
    <Grid>
      <Panel aria-labelledby="agent-catalog-title">
        <Stack>
          <PanelHeader>
            <h2 id="agent-catalog-title" className="ao-ui-heading">{t('catalogue')}</h2>
            <Badge tone="neutral">{t('sample')}</Badge>
          </PanelHeader>
          {examples.map((agent, index) => (
            <Panel key={agent.id} as="div" appearance="subtle">
              <Stack gap="small">
                <Button
                  variant="selection"
                  aria-label={formatAgentSelection(t('selectionLabel'), { name: agent.name, ordinal: index + 1, total: examples.length })}
                  aria-pressed={agent.id === selected.id}
                  onClick={() => { onSelect(agent.id); }}
                >
                  <span>{agent.name}</span>
                  <span>{agent.id === selected.id ? t('selected') : t('select')}</span>
                </Button>
                <Facts items={[
                  { label: t('role'), value: agent.role },
                  { label: t('summary'), value: agent.summary },
                ]} />
              </Stack>
            </Panel>
          ))}
        </Stack>
      </Panel>
      <AgentDetail agent={selected} />
    </Grid>
  );
}

function initialSelection(state: AgentsPreviewState): string | null {
  return agentExamplesFor(state)[0]?.id ?? null;
}

/** Developer-only descriptions and local selection. No agent runtime or configuration. */
export function AgentsPreview({ theme }: { readonly theme: ThemeConfig }) {
  const t = useDemoTranslation('agents');
  const [selectedTheme, setSelectedTheme] = useState(theme);
  const [state, setState] = useState<AgentsPreviewState>('populated');
  const [selectedId, setSelectedId] = useState<string | null>(() => initialSelection('populated'));

  function selectScenario(value: string) {
    const next = parseAgentsPreviewState(value);
    setState(next);
    setSelectedId(initialSelection(next));
  }

  function content() {
    if (state === 'loading') return <Feedback kind="status">{t('loading')}</Feedback>;
    if (state === 'empty') return <EmptyState title={t('emptyTitle')}>{t('emptyDetail')}</EmptyState>;
    if (state === 'unavailable') return <Feedback kind="error">{t('unavailable')}</Feedback>;
    return <AgentContent examples={agentExamplesFor(state)} selectedId={selectedId} onSelect={setSelectedId} />;
  }

  return (
    <GalleryShell
      selectedTheme={selectedTheme}
      themeControlName="agents-theme"
      onThemeChange={value => { setSelectedTheme(value === 'dark' ? DARK_THEME : LIGHT_THEME); }}
      scenarioControlName="agents-state"
      scenario={state}
      scenarioOptions={[
        { value: 'populated', label: t('populatedScenario') },
        { value: 'duplicates', label: t('duplicatesScenario') },
        { value: 'loading', label: t('loadingScenario') },
        { value: 'empty', label: t('emptyScenario') },
        { value: 'unavailable', label: t('unavailableScenario') },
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
