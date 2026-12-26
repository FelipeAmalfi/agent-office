import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import {
  Badge, BrandMark, Button, DARK_THEME, EmptyState, ErrorText, Eyebrow, Facts, Feedback,
  Field, Grid, Help, Icon, Input, Label, LIGHT_THEME, Panel, PanelHeader, Select, Stack,
  Textarea, ThemeScope,
} from '@agent-office/design-system';
import type { IconName } from '@agent-office/design-system';
import lockup from '@agent-office/design-system/brand/lockup.svg';
import '@agent-office/design-system/styles.css';
import '../../src/document.css';

const icons: readonly IconName[] = [
  'today', 'office', 'build', 'projects', 'operate', 'knowledge', 'settings', 'arrow', 'empty',
];

function GalleryActions() {
  const [actions, setActions] = useState(0);
  const [submissions, setSubmissions] = useState(0);
  return <Panel aria-labelledby="actions-title">
    <PanelHeader><Eyebrow>AÇÕES</Eyebrow><Badge>Exemplo</Badge></PanelHeader>
    <h2 id="actions-title" className="ao-ui-heading">Ações nativas</h2>
    <form onSubmit={event => { event.preventDefault(); setSubmissions(value => value + 1); }}>
      <Stack gap="small">
        <Button onClick={() => { setActions(value => value + 1); }}>Primário <Icon name="arrow" size={20}/></Button>
        <Button variant="quiet">Secundário</Button>
        <Button variant="text">Texto</Button>
        <Button disabled>Desativado</Button>
        <Button type="submit">Envio local</Button>
        <Feedback kind="status">Ações: {actions}; envios: {submissions}</Feedback>
        <a className="ao-ui-link" href="#states-title">Ir para estados</a>
      </Stack>
    </form>
  </Panel>;
}

function GalleryStates() {
  return <Panel aria-labelledby="states-title">
    <h2 id="states-title" className="ao-ui-heading">Estados</h2>
    <Stack gap="small">
      <Badge tone="accent">Em execução</Badge>
      <Badge tone="neutral">Indisponível</Badge>
      <Badge tone="good">Concluído</Badge>
      <Badge tone="warn">Pendente</Badge>
      <Badge tone="bad">Falhou</Badge>
      <Feedback kind="info">Informação: conteúdo demonstrativo.</Feedback>
      <Feedback kind="status">Carregando exemplo</Feedback>
      <Feedback kind="error">Erro recuperável de exemplo</Feedback>
      <EmptyState title="Sem itens" heading="h3">Esta lista sintética está vazia.</EmptyState>
      <p className="ao-ui-description">Acesso negado (exemplo). Nenhuma informação disponível.</p>
      <p className="ao-ui-description">Modo offline (exemplo).</p>
    </Stack>
  </Panel>;
}

function GalleryFields() {
  return <Panel as="article" aria-labelledby="fields-title">
    <h2 id="fields-title" className="ao-ui-heading">Campos nativos</h2>
    <Stack gap="small">
      <Field>
        <Label htmlFor="gallery-input">Valor</Label>
        <Input id="gallery-input" inputMode="decimal" autoComplete="off" defaultValue="0" aria-describedby="gallery-help"/>
        <Help id="gallery-help">Informe um número.</Help>
      </Field>
      <Field>
        <Label htmlFor="gallery-select">Cor</Label>
        <Select id="gallery-select" defaultValue="blue">
          <option value="blue">Azul</option><option value="white">Branco</option>
        </Select>
      </Field>
      <Field>
        <Label htmlFor="gallery-textarea">Texto inválido</Label>
        <Textarea id="gallery-textarea" defaultValue="Exemplo" spellCheck={false} aria-invalid="true" aria-describedby="gallery-error"/>
        <ErrorText id="gallery-error">Erro de exemplo.</ErrorText>
      </Field>
      <Field>
        <Label htmlFor="disabled-input">Campo desativado</Label>
        <Input id="disabled-input" disabled value="Desativado"/>
      </Field>
    </Stack>
  </Panel>;
}

function GalleryData() {
  return <Panel as="div">
    <h2 className="ao-ui-heading">Dados e layout</h2>
    <Grid columns={3} gap="large">
      <Facts items={[{label:'Itens', value:0}, {label:'Estado', value:'Não medido'}]}/>
      <Facts items={[{label:'Texto longo', value:'exemplo'.repeat(45)}]}/>
      <div data-testid="icon-gallery">
        <Eyebrow>ÍCONES</Eyebrow>
        {icons.map(name => <div key={name}><Icon name={name}/><span>{name}</span></div>)}
      </div>
    </Grid>
  </Panel>;
}

function GalleryBrand() {
  return <Panel>
    <h2 className="ao-ui-heading">Marca aprovada</h2>
    <Grid columns={3}>
      <div><BrandMark size={96} label="Ícone Agent Office"/><p>Ícone do aplicativo</p></div>
      <div className="ao-ui-brand-light"><BrandMark variant="light" size={96} label="Marca clara"/><p>Marca clara</p></div>
      <div className="ao-ui-brand-dark"><BrandMark variant="dark" size={96} label="Marca escura"/><p>Marca escura</p></div>
    </Grid>
    <div className="ao-ui-brand-light"><img src={lockup} alt="Agent Office" style={{maxWidth:'100%', width:260}}/></div>
  </Panel>;
}

export function Gallery() {
  const [dark, setDark] = useState(false);
  return <ThemeScope theme={dark ? DARK_THEME : LIGHT_THEME}>
    <main style={{padding:16, minHeight:'100vh'}}>
      <h1>Galeria de componentes</h1>
      <p>AO-020 · demonstração sintética para desenvolvimento. Nenhuma operação real.</p>
      <Stack gap="large">
        <GalleryActions/>
        <Grid columns={2}><GalleryStates/><GalleryFields/></Grid>
        <GalleryData/>
        <GalleryBrand/>
        <Panel>
          <h2 className="ao-ui-heading">Temas</h2>
          <Button variant="quiet" aria-pressed={dark} onClick={() => {setDark(value=>!value);}}>Alternar tema escuro</Button>
          <p>{dark ? 'Tema escuro' : 'Tema claro'}</p>
          <ThemeScope theme={dark ? LIGHT_THEME : DARK_THEME}>
            <Panel><Badge tone="good">Tema aninhado isolado</Badge></Panel>
          </ThemeScope>
        </Panel>
      </Stack>
    </main>
  </ThemeScope>;
}
const root = document.getElementById('root');
if (root) createRoot(root).render(<Gallery/>);
