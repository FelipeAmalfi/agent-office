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

function PlanningContent({ state }: { readonly state: PreviewState }) {
  if (state === 'empty') {
    return <EmptyState title="Nenhum fluxo fictício">Não há etapas nesta amostra local.</EmptyState>;
  }
  if (state === 'unavailable') {
    return <Feedback kind="error">Prévia indisponível. Nenhum dado está sendo carregado.</Feedback>;
  }
  const markdown = projectMarkdownPreview(atlas);
  if (markdown.kind === 'unavailable') return <Feedback kind="error">Prévia indisponível. Nenhum dado está sendo carregado.</Feedback>;
  const comparison = comparePlanningRevisions(atlas, atlasRevision4);
  if (comparison.kind === 'unavailable') return <Feedback kind="error">Prévia indisponível. Nenhum dado está sendo carregado.</Feedback>;
  return (
    <Stack>
      <Grid>
        <Panel aria-labelledby="planning-flow-title">
          <Stack>
            <PanelHeader>
              <h2 id="planning-flow-title" className="ao-ui-heading">Fluxo de planejamento</h2>
              <Badge tone="neutral">Somente leitura</Badge>
            </PanelHeader>
            <ItemList ordered aria-label="Fluxo de planejamento">
              {atlas.steps.map(step => <li key={step.id}><Panel as="div" appearance="subtle">{step.title}</Panel></li>)}
            </ItemList>
          </Stack>
        </Panel>
        <Stack>
          <Panel aria-labelledby="planning-description-title">
            <h2 id="planning-description-title" className="ao-ui-heading">Descrição</h2>
            <Facts items={[{label: 'Versão de exemplo', value: atlas.version}, {label: 'Objetivo', value: atlas.description ?? 'Não informado'}]} />
          </Panel>
          <Panel aria-labelledby="planning-question-title">
            <PanelHeader>
              <h2 id="planning-question-title" className="ao-ui-heading">Pendências</h2>
              <Badge tone="warn">Em aberto</Badge>
            </PanelHeader>
            <p>{atlas.openQuestion?.text ?? 'Nenhuma pendência informada'}</p>
          </Panel>
        </Stack>
      </Grid>
      <Panel aria-labelledby="planning-markdown-title">
        <Stack>
          <PanelHeader>
            <h2 id="planning-markdown-title" className="ao-ui-heading">Prévia de especificação Markdown</h2>
            <Badge tone="neutral">Somente leitura</Badge>
          </PanelHeader>
          <p>Amostra fictícia, não aprovada, somente leitura.</p>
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
            <h2 id="planning-comparison-title" className="ao-ui-heading">Comparação ilustrativa de revisões</h2>
            <Badge tone="neutral">Somente leitura</Badge>
          </PanelHeader>
          <p>Duas revisões fictícias, não aprovadas; não representa histórico real.</p>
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
  const [selectedTheme, setSelectedTheme] = useState(theme);
  const [state, setState] = useState<PreviewState>('populated');

  return (
    <ThemeScope theme={selectedTheme}>
      <aside className="demo-banner" aria-label="Modo demonstração">
        <p><strong>Prévia local — dados fictícios; sem editar ou executar.</strong></p>
        <Label>
          Cenário da prévia
          <Select name="planning-state" value={state} onChange={event => { setState(parsePreviewState(event.target.value)); }}>
            <option value="populated">Fluxo de exemplo</option>
            <option value="empty">Vazio</option>
            <option value="unavailable">Indisponível</option>
          </Select>
        </Label>
        <Label>
          Tema da prévia
          <Select name="planning-theme" value={selectedTheme.mode} onChange={event => {
            setSelectedTheme(event.target.value === 'dark' ? DARK_THEME : LIGHT_THEME);
          }}>
            <option value="light">Claro</option>
            <option value="dark">Escuro</option>
          </Select>
        </Label>
      </aside>
      <main className="main-content">
        <header className="page-heading">
          <Eyebrow>Construir · demonstração</Eyebrow>
          <h1>Whiteboard · Projeto Atlas fictício</h1>
          <p>Visão estática de planejamento. Não representa um quadro editável.</p>
        </header>
        <PlanningContent state={state} />
      </main>
    </ThemeScope>
  );
}
