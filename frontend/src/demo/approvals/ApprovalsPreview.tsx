import { useState } from 'react';
import {
  Badge, Button, DARK_THEME, EmptyState, Facts, Feedback, Grid,
  LIGHT_THEME, Panel, PanelHeader, Stack,
} from '@agent-office/design-system';
import type { ThemeConfig } from '@agent-office/design-system';
import { GalleryShell } from '../shared/GalleryShell';
import { approvalExamplesFor, parseApprovalsPreviewState, resolveApprovalDetail } from './approvals-example';
import type { ApprovalExample, ApprovalsPreviewState } from './approvals-example';

const notInformed = 'Não informado';

function ApprovalDetail({ request }: { readonly request: ApprovalExample }) {
  return (
    <Panel aria-labelledby="approval-detail-title">
      <Stack>
        <PanelHeader>
          <h2 id="approval-detail-title" className="ao-ui-heading">Detalhe da solicitação fictícia</h2>
          <Badge tone="neutral">Somente leitura</Badge>
        </PanelHeader>
        <h3 className="ao-ui-heading">{request.name}</h3>
        <Facts items={[
          { label: 'Estado ilustrativo', value: request.state },
          { label: 'Resumo', value: request.summary },
          { label: 'Contexto ilustrativo', value: request.context ?? notInformed },
          { label: 'Revisão ilustrativa', value: request.revision },
          { label: 'Nota ilustrativa', value: request.note ?? notInformed },
        ]} />
        <p>Nenhuma decisão pode ser registrada nesta prévia.</p>
      </Stack>
    </Panel>
  );
}

export function ApprovalContent({ examples, selectedId, onSelect }: {
  readonly examples: readonly ApprovalExample[];
  readonly selectedId: unknown;
  readonly onSelect: (id: string) => void;
}) {
  const selected = resolveApprovalDetail(examples, selectedId);
  if (!selected) return <Feedback kind="error">Prévia indisponível</Feedback>;
  return (
    <Grid>
      <Panel aria-labelledby="approval-catalog-title">
        <Stack>
          <PanelHeader>
            <h2 id="approval-catalog-title" className="ao-ui-heading">Solicitações fictícias</h2>
            <Badge tone="neutral">Amostra</Badge>
          </PanelHeader>
          {examples.map((request, index) => (
            <Panel key={request.id} as="div" appearance="subtle">
              <Stack gap="small">
                <Button
                  variant="selection"
                  aria-label={`Selecionar ${request.name} — solicitação ${String(index + 1)} de ${String(examples.length)}`}
                  aria-pressed={request.id === selected.id}
                  onClick={() => { onSelect(request.id); }}
                >
                  <span>{request.name}</span>
                  <span>{request.id === selected.id ? 'Selecionado' : 'Selecionar'}</span>
                </Button>
                <Facts items={[
                  { label: 'Estado ilustrativo', value: <Badge tone="neutral">{request.state}</Badge> },
                  { label: 'Resumo', value: request.summary },
                ]} />
              </Stack>
            </Panel>
          ))}
        </Stack>
      </Panel>
      <ApprovalDetail request={selected} />
    </Grid>
  );
}

function initialSelection(state: ApprovalsPreviewState): string | null {
  return approvalExamplesFor(state)[0]?.id ?? null;
}

/** Developer-only documentary descriptions and local reading selection. */
export function ApprovalsPreview({ theme }: { readonly theme: ThemeConfig }) {
  const [selectedTheme, setSelectedTheme] = useState(theme);
  const [state, setState] = useState<ApprovalsPreviewState>('populated');
  const [selectedId, setSelectedId] = useState<string | null>(() => initialSelection('populated'));

  function selectScenario(value: string) {
    const next = parseApprovalsPreviewState(value);
    setState(next);
    setSelectedId(initialSelection(next));
  }

  function content() {
    if (state === 'loading') return <Feedback kind="status">Carregando prévia local</Feedback>;
    if (state === 'empty') return <EmptyState title="Nenhuma solicitação fictícia">Não há registros nesta amostra local.</EmptyState>;
    if (state === 'unavailable') return <Feedback kind="error">Prévia indisponível</Feedback>;
    return <ApprovalContent examples={approvalExamplesFor(state)} selectedId={selectedId} onSelect={setSelectedId} />;
  }

  return (
    <GalleryShell
      selectedTheme={selectedTheme}
      themeControlName="approvals-theme"
      onThemeChange={value => { setSelectedTheme(value === 'dark' ? DARK_THEME : LIGHT_THEME); }}
      scenarioControlName="approvals-state"
      scenario={state}
      scenarioOptions={[
        { value: 'populated', label: 'Solicitações de exemplo' },
        { value: 'duplicates', label: 'Nomes coincidentes' },
        { value: 'loading', label: 'Carregando' },
        { value: 'empty', label: 'Vazio' },
        { value: 'unavailable', label: 'Indisponível' },
      ]}
      onScenarioChange={selectScenario}
      banner="Prévia local — solicitações fictícias; sem decisão, autorização ou ação real."
      eyebrow="Aprovações · prévia visual"
      title="Aprovações · demonstração"
      description="Catálogo estático de registros inventados, exclusivamente para leitura local."
    >
      {content()}
    </GalleryShell>
  );
}
