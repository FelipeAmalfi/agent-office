// Compile-only contracts. Never imported into production.
import { createRef } from 'react';
import { Button } from './index';
import { Badge, Panel } from './index';
import { Icon } from './index';
import { BrandMark } from './index';
import { Grid, Stack } from './index';
import { EmptyState, Feedback } from './index';
import { Input, Select, Textarea, ThemeScope, LIGHT_THEME } from './index';
export function ValidContracts() {
  return <Panel as="div" ref={createRef<HTMLDivElement>()}><Stack gap="large"><Grid columns={3}><Button variant="quiet" type="submit" ref={createRef<HTMLButtonElement>()}>Ação</Button><Badge tone="good">Sucesso</Badge><Icon name="today" size={22} /><BrandMark variant="light" /><Input ref={createRef<HTMLInputElement>()} /><Select ref={createRef<HTMLSelectElement>()} /><Textarea ref={createRef<HTMLTextAreaElement>()} /><Feedback kind="info">Informação</Feedback><EmptyState title="Vazio" heading="h3">Sem itens</EmptyState></Grid></Stack></Panel>;
}
export function InvalidContracts() {
  // @ts-expect-error unsupported panel element
  const panel = <Panel as="a" />;
  // @ts-expect-error unsupported badge tone
  const badge = <Badge tone="pink" />;
  // @ts-expect-error unsupported button variant
  const button = <Button variant="danger" />;
  // @ts-expect-error unsupported stack gap
  const stack = <Stack gap="huge" />;
  // @ts-expect-error unsupported grid columns
  const grid = <Grid columns={7} />;
  // @ts-expect-error unsupported icon
  const icon = <Icon name="custom" />;
  // @ts-expect-error unsupported heading
  const empty = <EmptyState title="Vazio" heading="h1">Sem itens</EmptyState>;
  // @ts-expect-error unsupported feedback kind
  const feedback = <Feedback kind="warning" />;
  // @ts-expect-error unsupported brand variant
  const brand = <BrandMark variant="other" />;
  // @ts-expect-error unknown theme mode
  const theme = <ThemeScope theme={{...LIGHT_THEME,mode:'sepia'}}>Inválido</ThemeScope>;
  // @ts-expect-error incomplete semantic roles
  const incomplete = <ThemeScope theme={{mode:'light',colors:{primary:'#245FD7'}}}>Inválido</ThemeScope>;
  return <>{panel}{badge}{button}{stack}{grid}{icon}{empty}{feedback}{brand}{theme}{incomplete}</>;
}
