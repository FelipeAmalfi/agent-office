import { Link } from 'react-router-dom';
import { Badge, EmptyState, Eyebrow, Icon, Panel, PanelHeader } from '@agent-office/design-system';
import { useTranslation } from '../../i18n/locale-context';
import './home.css';

export function Home() {
  const t = useTranslation('home');
  const common = useTranslation('common');
  return (
    <>
      <Panel as="div" className="welcome">
        <Eyebrow>{t('office')}</Eyebrow>
        <h2 className="ao-ui-heading">{t('welcome')}</h2>
        <p className="ao-ui-description">{t('welcomeDetail')}</p>
        <Link className="ao-ui-button ao-ui-button--primary" to="/chat">{t('explore')} <Icon name="arrow" size={19} /></Link>
      </Panel>
      <div className="home-grid">
        <Panel>
          <PanelHeader><Eyebrow>{t('desk')}</Eyebrow><Badge>{t('visual')}</Badge></PanelHeader>
          <h2 className="ao-ui-heading">{t('priorities')}</h2>
          <EmptyState title={t('emptyPriorities')}>{t('prioritiesDetail')}</EmptyState>
        </Panel>
        <div className="secondary-grid">
          <Panel>
            <PanelHeader><Icon name="operate" size={24} /><Badge>{common('preparing')}</Badge></PanelHeader>
            <h2 className="ao-ui-heading">{t('runs')}</h2><p className="ao-ui-description">{t('runsDetail')}</p><Link className="ao-ui-link" to="/execucoes">{common('missionControl')} <Icon name="arrow" size={16} /></Link>
          </Panel>
          <Panel>
            <PanelHeader><Icon name="build" size={24} /><Badge>{common('preparing')}</Badge></PanelHeader>
            <h2 className="ao-ui-heading">{t('planning')}</h2><p className="ao-ui-description">{t('planningDetail')}</p><Link className="ao-ui-link" to="/whiteboard">{t('whiteboard')} <Icon name="arrow" size={16} /></Link>
          </Panel>
        </div>
      </div>
    </>
  );
}
