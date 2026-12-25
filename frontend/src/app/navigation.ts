export interface NavigationSection {
  readonly id: string;
  readonly label: string;
  readonly icon: 'today' | 'office' | 'build' | 'projects' | 'operate' | 'knowledge' | 'settings';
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
    { path: '/feed', label: 'Feed', description: 'Resultados e notícias de fontes autorizadas.' },
  ] },
  { id: 'office', label: 'Escritório', icon: 'office', pages: [
    { path: '/chat', label: 'Chat', description: 'Converse com o orquestrador e acompanhe suas solicitações.' },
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
  ] },
];

export function findSection(path: string): NavigationSection | undefined {
  return sections.find((section) => section.pages.some((page) => page.path === path));
}
