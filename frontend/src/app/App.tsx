import { useEffect, useRef } from 'react';
import { Link, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { findSection, sections, type NavigationPage } from './navigation';
import { Icon } from '../components/Icon';
import { ConnectionStatus } from '../components/ConnectionStatus';
import { EmptyState } from '../components/EmptyState';
import { Home } from '../features/home/Home';

function PagePlaceholder({ page }: { readonly page: NavigationPage }) {
  return (
    <EmptyState title={`${page.label} em preparação`}>
      Esta é a base de navegação do Agent Office. Esta área ainda não carrega dados nem executa ações.
    </EmptyState>
  );
}

export function App({ apiBaseUrl }: { readonly apiBaseUrl?: string }) {
  const { pathname } = useLocation();
  const section = findSection(pathname);
  const activeSection = section ?? sections[0];
  const page = section?.pages.find((candidate) => candidate.path === pathname);
  const heading = useRef<HTMLHeadingElement>(null);
  const previousPath = useRef(pathname);
  const title = page?.label ?? 'Página não encontrada';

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
              <NavLink key={item.path} to={item.path} end className={({ isActive }) => `sidebar-link${isActive ? ' sidebar-link--active' : ''}`}>{item.label}</NavLink>
            ))}
          </nav>
          <div className="sidebar-footer"><span className="badge">Fundação</span><p>Sem integrações ou ações externas.</p></div>
        </aside>
        <main id="main-content" className="main-content">
          <header className="topbar">
            <p className="breadcrumb">{activeSection.label} <span aria-hidden="true">/</span> {title}</p>
            <ConnectionStatus key={apiBaseUrl ?? ''} apiBaseUrl={apiBaseUrl} />
          </header>
          <div className="page-heading">
            <p className="eyebrow">WORKSPACE</p>
            <h1 ref={heading} tabIndex={-1}>{title}</h1>
            <p>{page?.description ?? 'O endereço não corresponde a uma página do escritório.'}</p>
          </div>
          <Routes>
            <Route path="/" element={<Home />} />
            {sections.flatMap((item) => item.pages).filter((item) => item.path !== '/').map((item) => (
              <Route key={item.path} path={item.path} element={<PagePlaceholder page={item} />} />
            ))}
            <Route path="*" element={<div className="panel"><EmptyState title="Endereço não encontrado">Selecione uma página do menu ou volte para Hoje.</EmptyState><Link className="button button--primary" to="/">Voltar para Hoje</Link></div>} />
          </Routes>
        </main>
      </div>
    </>
  );
}
