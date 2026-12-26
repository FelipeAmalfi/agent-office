import { useEffect, useMemo, useRef } from 'react';
import { Link, Route, Routes, useLocation } from 'react-router-dom';
import { findNavigationMatch, sections, type NavigationPage } from './navigation';
import { createHttpHealthReader } from '../api/http-health-reader';
import { Icon } from '../components/Icon';
import { EmptyState } from '../components/EmptyState';
import { BudgetPage } from '../features/budget/BudgetPage';
import { ChatPage } from '../features/chat/ChatPage';
import { ConnectionMonitor } from '../features/connectivity/ConnectionMonitor';
import { FeedPage } from '../features/feed/FeedPage';
import { Home } from '../features/home/Home';
import { MissionControlPage } from '../features/mission-control/MissionControlPage';
import { RUNS_UNAVAILABLE, type RunsState } from '../features/mission-control/runs';
import { SessionPage } from '../features/session/SessionPage';
import { SESSION_UNAVAILABLE, type SessionState } from '../features/session/session';

function PagePlaceholder({ page }: { readonly page: NavigationPage }) {
  return (
    <EmptyState title={`${page.label} em preparação`}>
      Esta é a base de navegação do Agent Office. Esta área ainda não carrega dados nem executa ações.
    </EmptyState>
  );
}

interface AppProps {
  readonly apiBaseUrl?: string;
  readonly session?: SessionState;
  readonly runs?: RunsState;
}

interface PageContentProps {
  readonly page: NavigationPage;
  readonly session: SessionState;
  readonly runs: RunsState;
}

function PageContent({ page, session, runs }: PageContentProps) {
  switch (page.path) {
    case '/': return <Home />;
    case '/feed': return <FeedPage session={session} runs={runs} />;
    case '/chat': return <ChatPage session={session} runs={runs} />;
    case '/execucoes': return <MissionControlPage session={session} runs={runs} />;
    case '/sessao': return <SessionPage session={session} />;
    case '/orcamento': return <BudgetPage session={session} />;
    default: return <PagePlaceholder page={page} />;
  }
}

export function App({ apiBaseUrl, session = SESSION_UNAVAILABLE, runs = RUNS_UNAVAILABLE }: AppProps) {
  const { pathname } = useLocation();
  const match = findNavigationMatch(pathname);
  const section = match?.section;
  const activeSection = section ?? sections[0];
  const page = match?.page;
  const heading = useRef<HTMLHeadingElement>(null);
  const previousPath = useRef(pathname);
  const title = page?.label ?? 'Página não encontrada';
  const healthReader = useMemo(() => (apiBaseUrl?.trim() ? createHttpHealthReader(apiBaseUrl) : null), [apiBaseUrl]);

  useEffect(() => {
    document.title = `${title} | Agent Office`;
    if (previousPath.current !== pathname) {
      heading.current?.focus();
      previousPath.current = pathname;
    }
  }, [pathname, title]);

  return (
    <>
      <a className="skip-link" href="#main-content" onClick={(event) => { event.preventDefault(); heading.current?.focus(); }}>Ir para o conteúdo</a>
      <div className="shell">
        <aside className="rail">
          <Link to="/" className="brand" aria-label="Agent Office — início"><span>AO</span></Link>
          <nav className="rail-nav" aria-label="Seções principais">
            {sections.map((item) => (
              <Link key={item.id} to={item.pages[0].path} className={`rail-link${section?.id === item.id ? ' rail-link--active' : ''}`} aria-current={section?.id === item.id ? 'true' : undefined}>
                <Icon name={item.icon} size={22} /> <span>{item.label}</span>
              </Link>
            ))}
          </nav>
          <span className="rail-footer">DEMO</span>
        </aside>
        <aside className="sidebar">
          <p className="workspace-label">AGENT OFFICE</p>
          <h2>{activeSection.label}</h2>
          <nav aria-label={`Páginas de ${activeSection.label}`}>
            {activeSection.pages.map((item) => (
              <Link key={item.path} to={item.path} className={`sidebar-link${page?.path === item.path ? ' sidebar-link--active' : ''}`} aria-current={page?.path === item.path ? 'page' : undefined}>{item.label}</Link>
            ))}
          </nav>
          <div className="sidebar-footer"><span className="badge">Fundação</span><p>Sem integrações ou ações externas.</p></div>
        </aside>
        <main id="main-content" className="main-content">
          <header className="topbar">
            <p className="breadcrumb">{activeSection.label} <span aria-hidden="true">/</span> {title}</p>
            <ConnectionMonitor key={apiBaseUrl ?? ''} reader={healthReader} />
          </header>
          <div className="page-heading">
            <p className="eyebrow">WORKSPACE</p>
            <h1 ref={heading} tabIndex={-1}>{title}</h1>
            <p>{page?.description ?? 'O endereço não corresponde a uma página do escritório.'}</p>
          </div>
          <Routes>
            {sections.flatMap((item) => item.pages).map((item) => (
              <Route key={item.path} path={item.path} element={<PageContent page={item} session={session} runs={runs} />} />
            ))}
            <Route path="*" element={<div className="panel"><EmptyState title="Endereço não encontrado">Selecione uma página do menu ou volte para Hoje.</EmptyState><Link className="button button--primary" to="/">Voltar para Hoje</Link></div>} />
          </Routes>
        </main>
      </div>
    </>
  );
}
