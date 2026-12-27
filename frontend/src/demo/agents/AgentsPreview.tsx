import { useState } from 'react';
import {
  Badge, Button, DARK_THEME, EmptyState, Eyebrow, Facts, Feedback, Grid,
  Label, LIGHT_THEME, Panel, PanelHeader, Select, Stack, ThemeScope,
} from '@agent-office/design-system';
import type { ThemeConfig } from '@agent-office/design-system';
import { agentExamplesFor, parseAgentsPreviewState, resolveAgentDetail } from './agents-example';
import type { AgentExample, AgentsPreviewState } from './agents-example';

const notInformed = 'Não informado';

function AgentDetail({ agent }: { readonly agent: AgentExample }) {
  return (
    <Panel aria-labelledby="agent-detail-title">
      <Stack>
        <PanelHeader>
          <h2 id="agent-detail-title" className="ao-ui-heading">Detalhe do agente fictício</h2>
          <Badge tone="neutral">Somente leitura</Badge>
        </PanelHeader>
        <h3 className="ao-ui-heading">{agent.name}</h3>
        <Facts items={[
          { label: 'Papel ilustrativo', value: agent.role },
          { label: 'Resumo', value: agent.summary },
          { label: 'Especialização textual', value: agent.specialization ?? notInformed },
          { label: 'Nota ilustrativa', value: agent.note ?? notInformed },
        ]} />
        <p>A descrição não representa uma capacidade operacional.</p>
      </Stack>
    </Panel>
  );
}

export function AgentContent({ examples, selectedId, onSelect }: {
  readonly examples: readonly AgentExample[];
  readonly selectedId: unknown;
  readonly onSelect: (id: string) => void;
}) {
  const selected = resolveAgentDetail(examples, selectedId);
  if (!selected) return <Feedback kind="error">Prévia indisponível</Feedback>;
  return (
    <Grid>
      <Panel aria-labelledby="agent-catalog-title">
        <Stack>
          <PanelHeader>
            <h2 id="agent-catalog-title" className="ao-ui-heading">Catálogo de agentes</h2>
            <Badge tone="neutral">Amostra</Badge>
          </PanelHeader>
          {examples.map((agent, index) => (
            <Panel key={agent.id} as="div" appearance="subtle">
              <Stack gap="small">
                <Button
                  variant="selection"
                  aria-label={`Selecionar ${agent.name} — agente ${String(index + 1)} de ${String(examples.length)}`}
                  aria-pressed={agent.id === selected.id}
                  onClick={() => { onSelect(agent.id); }}
                >
                  <span>{agent.name}</span>
                  <span>{agent.id === selected.id ? 'Selecionado' : 'Selecionar'}</span>
                </Button>
                <Facts items={[
                  { label: 'Papel ilustrativo', value: agent.role },
                  { label: 'Resumo', value: agent.summary },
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
  const [selectedTheme, setSelectedTheme] = useState(theme);
  const [state, setState] = useState<AgentsPreviewState>('populated');
  const [selectedId, setSelectedId] = useState<string | null>(() => initialSelection('populated'));

  function selectScenario(value: string) {
    const next = parseAgentsPreviewState(value);
    setState(next);
    setSelectedId(initialSelection(next));
  }

  function content() {
    if (state === 'loading') return <Feedback kind="status">Carregando prévia local</Feedback>;
    if (state === 'empty') return <EmptyState title="Nenhum agente fictício">Não há perfis nesta amostra local.</EmptyState>;
    if (state === 'unavailable') return <Feedback kind="error">Prévia indisponível</Feedback>;
    return <AgentContent examples={agentExamplesFor(state)} selectedId={selectedId} onSelect={setSelectedId} />;
  }

  return (
    <ThemeScope theme={selectedTheme}>
      <aside className="demo-banner" aria-label="Modo demonstração">
        <p><strong>Prévia local — agentes fictícios; sem configuração, execução ou acesso real.</strong></p>
        <Label>
          Cenário da prévia
          <Select name="agents-state" value={state} onChange={event => { selectScenario(event.target.value); }}>
            <option value="populated">Agentes de exemplo</option>
            <option value="duplicates">Nomes coincidentes</option>
            <option value="loading">Carregando</option>
            <option value="empty">Vazio</option>
            <option value="unavailable">Indisponível</option>
          </Select>
        </Label>
        <Label>
          Tema da prévia
          <Select name="agents-theme" value={selectedTheme.mode} onChange={event => {
            setSelectedTheme(event.target.value === 'dark' ? DARK_THEME : LIGHT_THEME);
          }}>
            <option value="light">Claro</option>
            <option value="dark">Escuro</option>
          </Select>
        </Label>
      </aside>
      <main className="main-content">
        <header className="page-heading">
          <Eyebrow>Agentes · prévia visual</Eyebrow>
          <h1>Agentes · demonstração</h1>
          <p>Catálogo estático de perfis inventados, exclusivamente para leitura local.</p>
        </header>
        {content()}
      </main>
    </ThemeScope>
  );
}
