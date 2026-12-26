import { Badge, Eyebrow, Panel, PanelHeader } from '@agent-office/design-system';
import './session.css';
import type { BlockedSessionKind } from './session';

interface NoticeCopy {
  readonly badge: string;
  readonly tone: 'neutral' | 'warn' | 'bad';
  readonly title: string;
  readonly detail: string;
  readonly next: string;
}

const notices: Record<BlockedSessionKind, NoticeCopy> = {
  unavailable: {
    badge: 'Indisponível',
    tone: 'neutral',
    title: 'Sessão ainda indisponível',
    detail: 'Esta versão do Agent Office ainda não oferece acesso a contas nem a Spaces.',
    next: 'Você pode navegar pela estrutura do escritório. Não informe senhas ou chaves em nenhuma tela.',
  },
  unauthenticated: {
    badge: 'Não autenticada',
    tone: 'neutral',
    title: 'Você não está autenticado',
    detail: 'Nenhuma identidade foi confirmada, por isso nenhum Space foi carregado.',
    next: 'O acesso precisa ser iniciado pelo provedor de identidade, quando ele estiver disponível.',
  },
  'authorization-pending': {
    badge: 'Pendente',
    tone: 'warn',
    title: 'Autorização pendente',
    detail: 'Seu acesso ao Space ainda não foi confirmado.',
    next: 'Nenhum dado será exibido até a confirmação.',
  },
  // Absence, revocation and mismatch are indistinguishable by policy (ADR-0002): never say which.
  'authorization-denied': {
    badge: 'Negada',
    tone: 'bad',
    title: 'Acesso não autorizado',
    detail: 'Não foi possível liberar o Space solicitado para esta sessão.',
    next: 'Se você esperava ter acesso, fale com quem administra o Space.',
  },
  error: {
    badge: 'Erro',
    tone: 'bad',
    title: 'Não foi possível verificar a sessão',
    detail: 'Ocorreu uma falha na verificação. Isso não significa que seu acesso foi negado.',
    next: 'Recarregue a página para tentar novamente. Nenhum dado foi carregado.',
  },
};

export function SessionNotice({ kind }: { readonly kind: BlockedSessionKind }) {
  const notice = notices[kind];
  return (
    <Panel className="session-notice" aria-labelledby="session-notice-title" aria-live="polite">
      <PanelHeader>
        <Eyebrow>SESSÃO</Eyebrow>
        <Badge tone={notice.tone}>{notice.badge}</Badge>
      </PanelHeader>
      <h2 id="session-notice-title" className="ao-ui-heading">{notice.title}</h2>
      <p className="ao-ui-description">{notice.detail}</p>
      <p className="ao-ui-description session-notice__next">{notice.next}</p>
    </Panel>
  );
}
