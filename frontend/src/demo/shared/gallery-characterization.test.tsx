import { fireEvent, render, screen, within } from '@testing-library/react';
import { DARK_THEME, LIGHT_THEME } from '@agent-office/design-system';
import { describe, expect, it } from 'vitest';
import { ProjectsPreview } from '../projects/ProjectsPreview';
import { AgentsPreview } from '../agents/AgentsPreview';
import { ApprovalsPreview } from '../approvals/ApprovalsPreview';
import { SettingsPreview } from '../settings/SettingsPreview';

const scenarios = [['loading', 'Carregando'], ['empty', 'Vazio'], ['unavailable', 'Indisponível']];

const galleries = [
  {
    name: 'projects', Preview: ProjectsPreview, title: 'Projetos',
    banner: 'Prévia local — projetos fictícios; sem acesso real.',
    description: 'Catálogo estático e detalhe de projetos inventados, sem acesso ou autorização.',
    options: [['populated', 'Projetos de exemplo'], ['duplicates', 'Títulos coincidentes'], ['no-milestones', 'Sem marcos']],
    detail: 'Detalhe do projeto fictício', first: 'Projeto Horizonte (exemplo)', second: 'Projeto Farol (exemplo)',
    firstDetail: 'Organizar os termos da biblioteca fictícia.', duplicateDetail: 'Classificar acervos fictícios por categoria.',
    secondDetail: 'Documentar tipos de eventos inventados.', empty: 'Nenhum projeto fictício', ordinal: 'projeto',
  },
  {
    name: 'agents', Preview: AgentsPreview, title: 'Agentes',
    banner: 'Prévia local — agentes fictícios; sem configuração, execução ou acesso real.',
    description: 'Catálogo estático de perfis inventados, exclusivamente para leitura local.',
    options: [['populated', 'Agentes de exemplo'], ['duplicates', 'Nomes coincidentes']],
    detail: 'Detalhe do agente fictício', first: 'Agente Aurora (exemplo)', second: 'Agente Brisa (exemplo)',
    firstDetail: 'Agrupamento de referências fictícias.', duplicateDetail: 'Ordenação de verbetes ilustrativos.',
    secondDetail: 'Catálogo de categorias inventadas.', empty: 'Nenhum agente fictício', ordinal: 'agente',
  },
  {
    name: 'approvals', Preview: ApprovalsPreview, title: 'Aprovações',
    banner: 'Prévia local — solicitações fictícias; sem decisão, autorização ou ação real.',
    description: 'Catálogo estático de registros inventados, exclusivamente para leitura local.',
    options: [['populated', 'Solicitações de exemplo'], ['duplicates', 'Nomes coincidentes']],
    detail: 'Detalhe da solicitação fictícia', first: 'Solicitação Aurora (exemplo)', second: 'Solicitação Brisa (exemplo)',
    firstDetail: 'Revisão de um índice inventado.', duplicateDetail: 'Catalogação de verbetes fictícios.',
    secondDetail: 'Conferência de categorias inventadas.', empty: 'Nenhuma solicitação fictícia', ordinal: 'solicitação',
  },
  {
    name: 'settings', Preview: SettingsPreview, title: 'Configurações',
    banner: 'Prévia local — categorias fictícias; sem alteração de configurações reais.',
    description: 'Catálogo estático de categorias inventadas, exclusivamente para leitura local.',
    options: [['populated', 'Categorias de exemplo'], ['duplicates', 'Títulos coincidentes']],
    detail: 'Detalhe da categoria fictícia', first: 'Categoria Aurora (exemplo)', second: 'Categoria Brisa (exemplo)',
    firstDetail: 'Descrição de um índice inventado.', duplicateDetail: 'Descrição de verbetes fictícios.',
    secondDetail: 'Descrição de categorias inventadas.', empty: 'Nenhuma categoria fictícia', ordinal: 'categoria',
  },
];

function optionPairs(control: HTMLElement) {
  return within(control).getAllByRole('option').map(option => [option.getAttribute('value'), option.textContent]);
}

describe.each(galleries)('AO043 $name gallery baseline', gallery => {
  const { Preview } = gallery;
  const scenario = () => screen.getByRole('combobox', { name: 'Cenário da prévia' });
  const theme = () => screen.getByRole('combobox', { name: 'Tema da prévia' });
  const detail = () => within(screen.getByRole('region', { name: gallery.detail }));
  const selection = (name: string, position: number) => screen.getByRole('button', {
    name: `Selecionar ${name} — ${gallery.ordinal} ${String(position)} de 2`,
  });

  it('R01/R02 keeps exact banner, heading, copy and ordered named controls without extra controls', () => {
    render(<Preview theme={LIGHT_THEME} />);
    const banner = screen.getByRole('complementary', { name: 'Modo demonstração' });
    expect(within(banner).getByText(gallery.banner)).toBeVisible();
    expect(screen.getByRole('main')).toHaveTextContent(gallery.description);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(`${gallery.title} · demonstração`);
    expect(screen.getByText(`${gallery.title} · prévia visual`)).toBeVisible();
    expect(screen.getAllByRole('combobox')).toEqual([scenario(), theme()]);
    expect(scenario()).toHaveAttribute('name', `${gallery.name}-state`);
    expect(theme()).toHaveAttribute('name', `${gallery.name}-theme`);
    expect(optionPairs(scenario())).toEqual([...gallery.options, ...scenarios]);
    expect(optionPairs(theme())).toEqual([['light', 'Claro'], ['dark', 'Escuro']]);
    expect(screen.getAllByRole('button')).toHaveLength(2);
    for (const role of ['textbox', 'link', 'switch', 'checkbox', 'form']) {
      expect(screen.queryByRole(role)).not.toBeInTheDocument();
    }
  });

  it('R03 selects both examples and R04 resets selection after non-content scenarios', () => {
    render(<Preview theme={LIGHT_THEME} />);
    for (const [state] of scenarios) {
      expect(selection(gallery.first, 1)).toHaveAttribute('aria-pressed', 'true');
      expect(detail().getByText(gallery.firstDetail)).toBeVisible();
      fireEvent.click(selection(gallery.second, 2));
      expect(selection(gallery.first, 1)).toHaveAttribute('aria-pressed', 'false');
      expect(selection(gallery.second, 2)).toHaveAttribute('aria-pressed', 'true');
      expect(detail().getByText(gallery.secondDetail)).toBeVisible();
      expect(detail().queryByText(gallery.firstDetail)).not.toBeInTheDocument();
      fireEvent.change(scenario(), { target: { value: state } });
      if (state === 'loading') expect(screen.getByRole('status')).toHaveTextContent('Carregando prévia local');
      if (state === 'empty') expect(screen.getByRole('heading', { name: gallery.empty })).toBeVisible();
      if (state === 'unavailable') expect(screen.getByRole('alert')).toHaveTextContent('Prévia indisponível');
      expect(screen.queryByRole('region', { name: gallery.detail })).not.toBeInTheDocument();
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
      fireEvent.change(scenario(), { target: { value: 'populated' } });
    }
    expect(selection(gallery.first, 1)).toHaveAttribute('aria-pressed', 'true');
  });

  it('R05 preserves duplicate-label identity and R06 changes theme without resetting selection or scenario', () => {
    const { container } = render(<Preview theme={DARK_THEME} />);
    expect(theme()).toHaveValue('dark');
    expect(container.firstElementChild).toHaveAttribute('data-ao-theme', 'dark');
    fireEvent.change(scenario(), { target: { value: 'duplicates' } });
    expect(selection(gallery.first, 1)).toHaveAttribute('aria-pressed', 'true');
    expect(detail().getByText(gallery.firstDetail)).toBeVisible();
    fireEvent.click(selection(gallery.first, 2));
    expect(detail().getByText(gallery.duplicateDetail)).toBeVisible();
    expect(detail().queryByText(gallery.firstDetail)).not.toBeInTheDocument();
    fireEvent.change(theme(), { target: { value: 'light' } });
    expect(container.firstElementChild).toHaveAttribute('data-ao-theme', 'light');
    expect(scenario()).toHaveValue('duplicates');
    expect(selection(gallery.first, 2)).toHaveAttribute('aria-pressed', 'true');
    expect(detail().getByText(gallery.duplicateDetail)).toBeVisible();
    if (gallery.name === 'projects') {
      fireEvent.change(scenario(), { target: { value: 'no-milestones' } });
      expect(screen.getByText('Nenhum marco informado')).toBeVisible();
      expect(screen.getAllByRole('button')).toHaveLength(1);
    }
    fireEvent.change(scenario(), { target: { value: 'populated' } });
    expect(theme()).toHaveValue('light');
    expect(selection(gallery.first, 1)).toHaveAttribute('aria-pressed', 'true');
  });
});
