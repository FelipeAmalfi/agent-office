import { useState } from 'react';
import {
  Badge, Button, DARK_THEME, EmptyState, Facts, Feedback, Grid,
  LIGHT_THEME, Panel, PanelHeader, Stack,
} from '@agent-office/design-system';
import type { ThemeConfig } from '@agent-office/design-system';
import { GalleryShell } from '../shared/GalleryShell';
import { settingsExamplesFor, parseSettingsPreviewState, resolveSettingsDetail } from './settings-example';
import type { SettingsExample, SettingsPreviewState } from './settings-example';

const notInformed = 'Não informado';

function SettingsDetail({ example }: { readonly example: SettingsExample }) {
  return (
    <Panel aria-labelledby="settings-detail-title">
      <Stack>
        <PanelHeader>
          <h2 id="settings-detail-title" className="ao-ui-heading">Detalhe da categoria fictícia</h2>
          <Badge tone="neutral">Somente leitura</Badge>
        </PanelHeader>
        <h3 className="ao-ui-heading">{example.title}</h3>
        <Facts items={[
          { label: 'Categoria ilustrativa', value: example.category },
          { label: 'Resumo', value: example.summary },
          { label: 'Tópico ilustrativo', value: example.topic ?? notInformed },
          { label: 'Nota ilustrativa', value: example.note ?? notInformed },
        ]} />
        <p>Nenhuma configuração pode ser alterada nesta prévia.</p>
      </Stack>
    </Panel>
  );
}

export function SettingsContent({ examples, selectedId, onSelect }: {
  readonly examples: readonly SettingsExample[];
  readonly selectedId: unknown;
  readonly onSelect: (id: string) => void;
}) {
  const selected = resolveSettingsDetail(examples, selectedId);
  if (!selected) return <Feedback kind="error">Prévia indisponível</Feedback>;
  return (
    <Grid>
      <Panel aria-labelledby="settings-catalog-title">
        <Stack>
          <PanelHeader>
            <h2 id="settings-catalog-title" className="ao-ui-heading">Categorias fictícias</h2>
            <Badge tone="neutral">Amostra</Badge>
          </PanelHeader>
          {examples.map((example, index) => (
            <Panel key={example.id} as="div" appearance="subtle">
              <Stack gap="small">
                <Button
                  variant="selection"
                  aria-label={`Selecionar ${example.title} — categoria ${String(index + 1)} de ${String(examples.length)}`}
                  aria-pressed={example.id === selected.id}
                  onClick={() => { onSelect(example.id); }}
                >
                  <span>{example.title}</span>
                  <span>{example.id === selected.id ? 'Selecionado' : 'Selecionar'}</span>
                </Button>
                <Facts items={[
                  { label: 'Categoria ilustrativa', value: example.category },
                  { label: 'Resumo', value: example.summary },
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
  const [selectedTheme, setSelectedTheme] = useState(theme);
  const [state, setState] = useState<SettingsPreviewState>('populated');
  const [selectedId, setSelectedId] = useState<string | null>(() => initialSelection('populated'));

  function selectScenario(value: string) {
    const next = parseSettingsPreviewState(value);
    setState(next);
    setSelectedId(initialSelection(next));
  }

  function content() {
    if (state === 'loading') return <Feedback kind="status">Carregando prévia local</Feedback>;
    if (state === 'empty') return <EmptyState title="Nenhuma categoria fictícia">Não há categorias nesta amostra local.</EmptyState>;
    if (state === 'unavailable') return <Feedback kind="error">Prévia indisponível</Feedback>;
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
        { value: 'populated', label: 'Categorias de exemplo' },
        { value: 'duplicates', label: 'Títulos coincidentes' },
        { value: 'loading', label: 'Carregando' },
        { value: 'empty', label: 'Vazio' },
        { value: 'unavailable', label: 'Indisponível' },
      ]}
      onScenarioChange={selectScenario}
      banner="Prévia local — categorias fictícias; sem alteração de configurações reais."
      eyebrow="Configurações · prévia visual"
      title="Configurações · demonstração"
      description="Catálogo estático de categorias inventadas, exclusivamente para leitura local."
    >
      {content()}
    </GalleryShell>
  );
}
