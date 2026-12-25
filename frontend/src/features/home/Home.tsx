import { Link } from 'react-router-dom';
import { EmptyState } from '../../components/EmptyState';
import { Icon } from '../../components/Icon';

export function Home() {
  return (
    <>
      <div className="welcome">
        <p className="eyebrow">SEU ESCRITÓRIO</p>
        <h2>Organize, acompanhe e construa.</h2>
        <p>Um espaço para trabalhar com agentes de IA, mantendo suas decisões e aprovações no centro.</p>
        <Link className="button button--primary" to="/chat">Explorar escritório <Icon name="arrow" size={19} /></Link>
      </div>
      <div className="home-grid">
        <section className="panel">
          <div className="panel__header"><p className="eyebrow">MESA</p><span className="badge">Base visual</span></div>
          <h2>Prioridades</h2>
          <EmptyState title="Nenhuma prioridade carregada">As prioridades serão exibidas quando o domínio de execução estiver disponível.</EmptyState>
        </section>
        <div className="secondary-grid">
          <section className="panel">
            <div className="panel__header"><Icon name="operate" size={24} /><span className="badge">Em preparação</span></div>
            <h2>Execuções</h2><p>O painel de acompanhamento ainda não está conectado.</p><Link className="card-link" to="/execucoes">Ver Mission Control <Icon name="arrow" size={16} /></Link>
          </section>
          <section className="panel">
            <div className="panel__header"><Icon name="build" size={24} /><span className="badge">Em preparação</span></div>
            <h2>Planejamento</h2><p>Explore o espaço reservado ao whiteboard e às especificações.</p><Link className="card-link" to="/whiteboard">Ver whiteboard <Icon name="arrow" size={16} /></Link>
          </section>
        </div>
      </div>
    </>
  );
}
