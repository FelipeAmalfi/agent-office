import { Link } from 'react-router-dom';
import { Badge, EmptyState, Eyebrow, Icon, Panel, PanelHeader } from '@agent-office/design-system';
import './home.css';

export function Home() {
  return (
    <>
      <Panel as="div" className="welcome">
        <Eyebrow>SEU ESCRITÓRIO</Eyebrow>
        <h2 className="ao-ui-heading">Organize, acompanhe e construa.</h2>
        <p className="ao-ui-description">Um espaço para trabalhar com agentes de IA, mantendo suas decisões e aprovações no centro.</p>
        <Link className="ao-ui-button ao-ui-button--primary" to="/chat">Explorar escritório <Icon name="arrow" size={19} /></Link>
      </Panel>
      <div className="home-grid">
        <Panel>
          <PanelHeader><Eyebrow>MESA</Eyebrow><Badge>Base visual</Badge></PanelHeader>
          <h2 className="ao-ui-heading">Prioridades</h2>
          <EmptyState title="Nenhuma prioridade carregada">As prioridades serão exibidas quando o domínio de execução estiver disponível.</EmptyState>
        </Panel>
        <div className="secondary-grid">
          <Panel>
            <PanelHeader><Icon name="operate" size={24} /><Badge>Em preparação</Badge></PanelHeader>
            <h2 className="ao-ui-heading">Execuções</h2><p className="ao-ui-description">O painel de acompanhamento ainda não está conectado.</p><Link className="ao-ui-link" to="/execucoes">Ver Mission Control <Icon name="arrow" size={16} /></Link>
          </Panel>
          <Panel>
            <PanelHeader><Icon name="build" size={24} /><Badge>Em preparação</Badge></PanelHeader>
            <h2 className="ao-ui-heading">Planejamento</h2><p className="ao-ui-description">Explore o espaço reservado ao whiteboard e às especificações.</p><Link className="ao-ui-link" to="/whiteboard">Ver whiteboard <Icon name="arrow" size={16} /></Link>
          </Panel>
        </div>
      </div>
    </>
  );
}
