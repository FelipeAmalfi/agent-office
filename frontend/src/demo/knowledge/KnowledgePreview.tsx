import { useState } from 'react';
import {
  Badge, DARK_THEME, EmptyState, Eyebrow, Facts, Feedback, Grid,
  Label, LIGHT_THEME, Panel, PanelHeader, Select, Stack, ThemeScope,
} from '@agent-office/design-system';
import type { ThemeConfig } from '@agent-office/design-system';
import { aurora, parseKnowledgePreviewState } from './knowledge-example';
import type { KnowledgePreviewState } from './knowledge-example';

function KnowledgeContent({ state }: { readonly state: KnowledgePreviewState }) {
  if (state === 'empty') {
    return <EmptyState title="Nenhuma fonte fictícia">Não há documentos nesta amostra local.</EmptyState>;
  }
  if (state === 'unavailable') {
    return <Feedback kind="error">Prévia indisponível. Nenhum dado está sendo carregado.</Feedback>;
  }
  return (
    <Grid>
      <Panel aria-labelledby="knowledge-catalog-title">
        <Stack>
          <PanelHeader>
            <h2 id="knowledge-catalog-title" className="ao-ui-heading">Catálogo de fontes</h2>
            <Badge tone="neutral">Amostra</Badge>
          </PanelHeader>
          <Panel as="div" appearance="subtle">
            <Stack>
              <h3 className="ao-ui-heading">{aurora.title}</h3>
              <Facts items={[
                { label: 'Space de exemplo', value: aurora.space },
                { label: 'Origem fictícia', value: aurora.origin },
                { label: 'Classificação de exemplo', value: aurora.classification },
                { label: 'Atualização ilustrativa', value: aurora.freshness },
              ]} />
            </Stack>
          </Panel>
        </Stack>
      </Panel>
      <Panel aria-labelledby="knowledge-reference-title">
        <Stack>
          <PanelHeader>
            <h2 id="knowledge-reference-title" className="ao-ui-heading">Detalhe de referência fictícia</h2>
            <Badge tone="neutral">Somente leitura</Badge>
          </PanelHeader>
          <Facts items={[
            { label: 'Versão de exemplo', value: aurora.version },
            { label: 'Localização ilustrativa', value: aurora.anchor },
            { label: 'Trecho ilustrativo', value: aurora.excerpt },
          ]} />
          <p>Referência inventada, não verificada e sem fonte externa.</p>
        </Stack>
      </Panel>
    </Grid>
  );
}

/** Developer-only static catalogue sample. No retrieval, persistence or authorization. */
export function KnowledgePreview({ theme }: { readonly theme: ThemeConfig }) {
  const [selectedTheme, setSelectedTheme] = useState(theme);
  const [state, setState] = useState<KnowledgePreviewState>('populated');

  return (
    <ThemeScope theme={selectedTheme}>
      <aside className="demo-banner" aria-label="Modo demonstração">
        <p><strong>Prévia local — fontes fictícias; sem busca ou acesso real.</strong></p>
        <Label>
          Cenário da prévia
          <Select name="knowledge-state" value={state} onChange={event => { setState(parseKnowledgePreviewState(event.target.value)); }}>
            <option value="populated">Fonte de exemplo</option>
            <option value="empty">Vazio</option>
            <option value="unavailable">Indisponível</option>
          </Select>
        </Label>
        <Label>
          Tema da prévia
          <Select name="knowledge-theme" value={selectedTheme.mode} onChange={event => {
            setSelectedTheme(event.target.value === 'dark' ? DARK_THEME : LIGHT_THEME);
          }}>
            <option value="light">Claro</option>
            <option value="dark">Escuro</option>
          </Select>
        </Label>
      </aside>
      <main className="main-content">
        <header className="page-heading">
          <Eyebrow>Biblioteca · prévia visual</Eyebrow>
          <h1>Conhecimento · demonstração</h1>
          <p>Catálogo estático de fontes inventadas. Não representa uma busca, acesso ou autorização.</p>
        </header>
        <KnowledgeContent state={state} />
        <Panel aria-labelledby="knowledge-boundaries-title">
          <Stack>
            <h2 id="knowledge-boundaries-title" className="ao-ui-heading">Limites do conhecimento</h2>
            <p>Conhecimento informa; memória sugere; propostas não autorizam ações.</p>
            <p>Esta amostra não contém memória de experiências, regras vigentes ou resultados de recuperação.</p>
          </Stack>
        </Panel>
      </main>
    </ThemeScope>
  );
}
