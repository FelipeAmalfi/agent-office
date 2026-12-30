import { matchPath } from 'react-router-dom';
import type { IconName } from '@agent-office/design-system';

export interface NavigationSection {
  readonly id: string;
  readonly label: string;
  readonly icon: Exclude<IconName, 'arrow' | 'empty'>;
  readonly pages: readonly NavigationPage[];
}

export interface NavigationPage {
  readonly path: string;
  readonly label: string;
  readonly description: string;
}

export const sections: readonly NavigationSection[] = [
  { id: 'today', label: 'Hoje', icon: 'today', pages: [
    { path: '/', label: 'Mesa de prioridades', description: 'Acompanhe o que precisa da sua atenção.' },
    { path: '/feed', label: 'Feed', description: 'Consulte resultados concluídos neste Space. Nenhuma fonte de notícias está conectada.' },
  ] },
  { id: 'office', label: 'Escritório', icon: 'office', pages: [
    { path: '/chat', label: 'Chat', description: 'Rascunhe localmente e consulte o contexto do Space, sem enviar mensagens.' },
    { path: '/agentes', label: 'Agentes', description: 'Descubra e configure os agentes do escritório.' },
  ] },
  { id: 'build', label: 'Construir', icon: 'build', pages: [
    { path: '/whiteboard', label: 'Whiteboard', description: 'Explore ideias, diagramas e decisões.' },
    { path: '/specs', label: 'Especificações', description: 'Transforme decisões em requisitos verificáveis.' },
  ] },
  { id: 'projects', label: 'Projetos', icon: 'projects', pages: [
    { path: '/projetos', label: 'Projetos', description: 'Acompanhe o escopo e o andamento dos seus projetos.' },
  ] },
  { id: 'operate', label: 'Operar', icon: 'operate', pages: [
    { path: '/execucoes', label: 'Mission Control', description: 'Acompanhe o estado da execução e as evidências.' },
    { path: '/aprovacoes', label: 'Aprovações', description: 'Revise ações propostas que exigem autorização.' },
  ] },
  { id: 'knowledge', label: 'Conhecimento', icon: 'knowledge', pages: [
    { path: '/conhecimento', label: 'Biblioteca', description: 'Encontre documentos, fontes e artefatos.' },
  ] },
  { id: 'settings', label: 'Configurações', icon: 'settings', pages: [
    { path: '/configuracoes', label: 'Configurações gerais', description: 'Consulte preferências e integrações.' },
    { path: '/sessao', label: 'Sessão e Space', description: 'Confira o estado do seu acesso e o Space em uso.' },
    { path: '/orcamento', label: 'Orçamento', description: 'Consulte o limite de gastos definido para o Space.' },
  ] },
];

export interface NavigationMatch {
  readonly section: NavigationSection;
  readonly page: NavigationPage;
}

/** Use the same non-case-sensitive, trailing-slash-tolerant path semantics as Routes. */
export function findNavigationMatch(path: string): NavigationMatch | undefined {
  for (const section of sections) {
    const page = section.pages.find((candidate) => matchPath({ path: candidate.path, end: true }, path));
    if (page) return { section, page };
  }
  return undefined;
}
