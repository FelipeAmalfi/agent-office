import { useState } from 'react';
import {
  Badge, Button, DARK_THEME, EmptyState, Eyebrow, Facts, Feedback, Grid,
  Label, LIGHT_THEME, Panel, PanelHeader, Select, Stack, ThemeScope,
} from '@agent-office/design-system';
import type { ThemeConfig } from '@agent-office/design-system';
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
    <ThemeScope theme={selectedTheme}>
      <aside className="demo-banner" aria-label="Modo demonstração">
        <p><strong>Prévia local — categorias fictícias; sem alteração de configurações reais.</strong></p>
        <Label>
          Cenário da prévia
          <Select name="settings-state" value={state} onChange={event => { selectScenario(event.target.value); }}>
            <option value="populated">Categorias de exemplo</option>
            <option value="duplicates">Títulos coincidentes</option>
            <option value="loading">Carregando</option>
            <option value="empty">Vazio</option>
            <option value="unavailable">Indisponível</option>
          </Select>
        </Label>
        <Label>
          Tema da prévia
          <Select name="settings-theme" value={selectedTheme.mode} onChange={event => {
            setSelectedTheme(event.target.value === 'dark' ? DARK_THEME : LIGHT_THEME);
          }}>
            <option value="light">Claro</option>
            <option value="dark">Escuro</option>
          </Select>
        </Label>
      </aside>
      <main className="main-content">
        <header className="page-heading">
          <Eyebrow>Configurações · prévia visual</Eyebrow>
          <h1>Configurações · demonstração</h1>
          <p>Catálogo estático de categorias inventadas, exclusivamente para leitura local.</p>
        </header>
        {content()}
      </main>
    </ThemeScope>
  );
}
