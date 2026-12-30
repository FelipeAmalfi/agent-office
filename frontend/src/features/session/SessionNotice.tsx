import { Badge, Eyebrow, Panel, PanelHeader } from '@agent-office/design-system';
import './session.css';
import type { BlockedSessionKind } from './session';
import type { MessageKey } from '../../i18n/catalog';
import { useTranslation } from '../../i18n/locale-context';

interface NoticeCopy {
  readonly badge: MessageKey<'session'>;
  readonly tone: 'neutral' | 'warn' | 'bad';
  readonly title: MessageKey<'session'>;
  readonly detail: MessageKey<'session'>;
  readonly next: MessageKey<'session'>;
}

const notices: Record<BlockedSessionKind, NoticeCopy> = {
  unavailable: {
    badge: 'unavailableBadge',
    tone: 'neutral',
    title: 'unavailableTitle',
    detail: 'unavailableDetail',
    next: 'unavailableNext',
  },
  unauthenticated: {
    badge: 'unauthenticatedBadge',
    tone: 'neutral',
    title: 'unauthenticatedTitle',
    detail: 'unauthenticatedDetail',
    next: 'unauthenticatedNext',
  },
  'authorization-pending': {
    badge: 'pendingBadge',
    tone: 'warn',
    title: 'pendingTitle',
    detail: 'pendingDetail',
    next: 'pendingNext',
  },
  // Absence, revocation and mismatch are indistinguishable by policy (ADR-0002): never say which.
  'authorization-denied': {
    badge: 'deniedBadge',
    tone: 'bad',
    title: 'deniedTitle',
    detail: 'deniedDetail',
    next: 'deniedNext',
  },
  error: {
    badge: 'errorBadge',
    tone: 'bad',
    title: 'errorTitle',
    detail: 'errorDetail',
    next: 'errorNext',
  },
};

export function SessionNotice({ kind }: { readonly kind: BlockedSessionKind }) {
  const t = useTranslation('session');
  const notice = notices[kind];
  return (
    <Panel className="session-notice" aria-labelledby="session-notice-title" aria-live="polite">
      <PanelHeader>
        <Eyebrow>{t('session')}</Eyebrow>
        <Badge tone={notice.tone}>{t(notice.badge)}</Badge>
      </PanelHeader>
      <h2 id="session-notice-title" className="ao-ui-heading">{t(notice.title)}</h2>
      <p className="ao-ui-description">{t(notice.detail)}</p>
      <p className="ao-ui-description session-notice__next">{t(notice.next)}</p>
    </Panel>
  );
}
