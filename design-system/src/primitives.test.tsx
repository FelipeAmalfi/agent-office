import { createRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Badge, Eyebrow, Panel, PanelHeader, StatusDot } from './primitives';
import { Icon } from './Icon';
import type { IconName } from './Icon';
import { Field, Label, Input, Select, Textarea, Help, ErrorText } from './fields';
import { Feedback, EmptyState } from './feedback';
import { Facts, Grid, Stack } from './layout';
describe('AO-020 G2/G4 — reusable presentation', () => {
  it('Given native panel tags, then consumer controls landmarks, IDs and classes', () => {
    const ref = createRef<HTMLDivElement>();
    render(<><Panel id="named" aria-labelledby="heading" className="extra"><PanelHeader><Eyebrow>Contexto</Eyebrow><Badge tone="warn">Pendente</Badge></PanelHeader><h2 id="heading">Título</h2></Panel><Panel as="article" aria-label="Artigo"><Icon name="arrow" /><span>Conteúdo</span></Panel><Panel as="div" ref={ref}>Sem landmark</Panel><Panel>Seção sem nome</Panel></>);
    expect(screen.getByRole('region', { name: 'Título' })).toHaveClass('ao-ui-panel', 'extra');
    expect(screen.getByRole('region')).toHaveAttribute('id', 'named');
    expect(screen.getByRole('article', { name: 'Artigo' }).querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(ref.current?.tagName).toBe('DIV');
    expect(screen.getByText('Pendente')).toHaveClass('ao-ui-badge--warn');
    expect(screen.getByText('Pendente')).not.toHaveAttribute('role');
  });
  it('Given labels and descriptions, native controls preserve values, props, refs and events', () => {
    const input = createRef<HTMLInputElement>(); const select = createRef<HTMLSelectElement>(); const textarea = createRef<HTMLTextAreaElement>(); const change = vi.fn();
    render(<><Field><Label htmlFor="amount">Valor</Label><Input id="amount" ref={input} value="0" inputMode="decimal" autoComplete="off" aria-invalid="true" aria-describedby="help error" onChange={change} /><Help id="help">Ajuda</Help><ErrorText id="error">Inválido</ErrorText></Field><Field><Label htmlFor="color">Cor</Label><Select id="color" ref={select} defaultValue="blue" onChange={change}><option value="blue">Azul</option><option value="white">Branco</option></Select></Field><Field><Label htmlFor="draft">Rascunho</Label><Textarea id="draft" ref={textarea} defaultValue="Texto" spellCheck={false} disabled /></Field></>);
    expect(input.current).toBe(screen.getByRole('textbox', { name: 'Valor' }));
    expect(input.current).toHaveAccessibleDescription('Ajuda Inválido');
    expect(input.current).toHaveAttribute('inputmode', 'decimal');
    expect(input.current).toHaveAttribute('autocomplete', 'off');
    fireEvent.change(screen.getByRole('textbox', { name: 'Valor' }), { target: { value: '1' } });
    expect(select.current).toHaveValue('blue');
    fireEvent.change(screen.getByRole('combobox', { name: 'Cor' }), { target: { value: 'white' } });
    expect(change).toHaveBeenCalledTimes(2);
    expect(textarea.current).toBeDisabled();
    expect(textarea.current).toHaveAttribute('spellcheck', 'false');
  });
  it('Given feedback, info is static, status polite and error an alert', () => {
    render(<><Feedback kind="info">Informação</Feedback><Feedback kind="status">Carregando</Feedback><Feedback kind="error">Falha</Feedback><EmptyState title="Vazio" heading="h3">Nenhum item</EmptyState></>);
    expect(screen.getByText('Informação')).not.toHaveAttribute('role');
    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByRole('status')).toHaveAttribute('aria-atomic', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Falha');
    expect(screen.getByRole('heading', { level: 3, name: 'Vazio' })).toBeVisible();
    expect(screen.getByRole('region', { name: 'Vazio' })).toHaveTextContent('Nenhum item');
  });
  it('Given facts and layout, native descriptive structure and children remain visible', () => {
    render(<Stack gap="small"><Grid columns={3} gap="large"><Facts aria-label="Resumo" items={[{ label: 'Contagem', value: 0 }, { label: 'Texto', value: 'x'.repeat(400) }]} /></Grid></Stack>);
    expect(screen.getByText('Contagem').tagName).toBe('DT'); expect(screen.getByText('0').tagName).toBe('DD');
    expect(screen.getByText('x'.repeat(400))).toBeVisible(); expect(screen.getByLabelText('Resumo')).toHaveClass('ao-ui-facts');
  });
  it('Given all nine legacy icons, then each exact glyph is rendered and decorative', () => {
    const paths = {
      today:'M3 5h18v16H3z M7 3v4 M17 3v4 M3 10h18 M7 14h3 M14 14h3 M7 17h3',
      office:'M4 7h16v14H4z M9 7V4h6v3 M4 13h16 M10 12v3h4v-3',
      build:'M3 4h7v6H3z M14 14h7v6h-7z M10 7h7v7 M6 10v7h8',
      projects:'M3 7h7l2 2h9v12H3z M3 7V4h9l2 3h7v2',
      operate:'M3 12h4l3-7 4 14 3-7h4 M3 3h18v18H3z',
      knowledge:'M4 4h6v15H4z M10 6h6v13h-6z M17 5l4-1 3 14-4 1z',
      settings:'M4 7h16 M4 12h16 M4 17h16 M9 5v4 M15 10v4 M10 15v4',
      arrow:'M5 12h14 M13 6l6 6-6 6',
      empty:'M4 7h16v13H4z M8 7l2-3h4l2 3 M8 13h8 M8 16h5',
    } satisfies Record<IconName,string>;
    const names = Object.keys(paths) as IconName[];
    const {container} = render(<>{names.map((name) => <Icon key={name} name={name} size={22} />)}</>);
    expect(container.querySelectorAll('svg')).toHaveLength(9);
    expect([...container.querySelectorAll('path')].map(node => node.getAttribute('d'))).toEqual(names.map(name => paths[name]));
    for (const svg of container.querySelectorAll('svg')) { expect(svg).toHaveAttribute('aria-hidden','true'); expect(svg).toHaveAttribute('width','22'); }
  });
});

it('AO026 decorative status dot keeps the visible text as the sole status meaning', () => {
  const { container } = render(<Badge tone="good"><StatusDot tone="good" />API respondeu</Badge>);
  const dot = container.querySelector('.ao-ui-status-dot');
  expect(dot).toHaveClass('ao-ui-status-dot--good');
  expect(dot).toHaveAttribute('aria-hidden','true');
  expect(screen.getByText('API respondeu')).toBeVisible();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

it('AO028 list, tile facts, and subtle article preserve native semantics', async () => {
  const { ItemList } = await import('./index');
  render(<Panel as="article" appearance="subtle" aria-label="Resultado"><Facts layout="tiles" items={[{label:'Itens',value:0}]} /><ItemList aria-label="Lista"><li>Item</li></ItemList><ItemList ordered aria-label="Evidências"><li>Primeiro</li><li>Segundo</li></ItemList></Panel>);
  expect(screen.getByRole('article',{name:'Resultado'})).toHaveClass('ao-ui-panel--subtle');
  expect(screen.getByText('0').closest('dl')).toHaveClass('ao-ui-facts--tiles');
  expect(screen.getByRole('list',{name:'Lista'}).tagName).toBe('UL');
  expect(screen.getByRole('list',{name:'Evidências'}).tagName).toBe('OL');
});
