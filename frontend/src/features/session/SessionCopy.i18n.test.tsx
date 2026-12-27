import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { SessionNotice } from './SessionNotice';
import { SessionPage } from './SessionPage';
import type { BlockedSessionKind, SessionState } from './session';

const presentation: SessionState = {
  kind: 'authorized',
  space: { spaceKey: 'example', displayName: 'Espaço de exemplo', budget: { currency: 'BRL', limitMinor: 125_050 } },
};
const page = (locale: unknown) => <MemoryRouter><LocaleProvider locale={locale}><SessionPage session={presentation} /></LocaleProvider></MemoryRouter>;

const notices: readonly {
  kind: BlockedSessionKind;
  pt: readonly string[];
  en: readonly string[];
}[] = [
  {
    kind: 'unavailable',
    pt: ['Indisponível', 'Sessão ainda indisponível', 'Esta versão do Agent Office ainda não oferece acesso a contas nem a Spaces.', 'Você pode navegar pela estrutura do escritório. Não informe senhas ou chaves em nenhuma tela.'],
    en: ['Unavailable', 'Session not available yet', 'This version of Agent Office does not yet offer access to accounts or Spaces.', 'You can navigate the office layout. Do not enter passwords or keys on any screen.'],
  },
  {
    kind: 'unauthenticated',
    pt: ['Não autenticada', 'Você não está autenticado', 'Nenhuma identidade foi confirmada, por isso nenhum Space foi carregado.', 'O acesso precisa ser iniciado pelo provedor de identidade, quando ele estiver disponível.'],
    en: ['Not authenticated', 'You are not authenticated', 'No identity has been confirmed, so no Space has been loaded.', 'Access must be initiated by the identity provider when it becomes available.'],
  },
  {
    kind: 'authorization-pending',
    pt: ['Pendente', 'Autorização pendente', 'Seu acesso ao Space ainda não foi confirmado.', 'Nenhum dado será exibido até a confirmação.'],
    en: ['Pending', 'Authorization pending', 'Your access to the Space has not been confirmed yet.', 'No data will be displayed until confirmation.'],
  },
  {
    kind: 'authorization-denied',
    pt: ['Negada', 'Acesso não autorizado', 'Não foi possível liberar o Space solicitado para esta sessão.', 'Se você esperava ter acesso, fale com quem administra o Space.'],
    en: ['Denied', 'Access not authorized', 'The requested Space could not be made available for this session.', 'If you expected access, contact whoever administers the Space.'],
  },
  {
    kind: 'error',
    pt: ['Erro', 'Não foi possível verificar a sessão', 'Ocorreu uma falha na verificação. Isso não significa que seu acesso foi negado.', 'Recarregue a página para tentar novamente. Nenhum dado foi carregado.'],
    en: ['Error', 'Could not verify the session', 'An error occurred during verification. This does not mean your access was denied.', 'Reload the page to try again. No data has been loaded.'],
  },
];

describe('AO064 direct presentation copy', () => {
  it('preserves Portuguese display labels and literal example data', () => {
    render(page('pt-BR'));
    const region = within(screen.getByRole('region', { name: 'Espaço de exemplo' }));
    for (const value of ['SPACE', 'Autorizado', 'Contexto, acesso e memória ficam separados por Space.', 'Limite de orçamento']) {
      expect(region.getByText(value)).toBeVisible();
    }
    expect(region.getByText(/R\$\s1\.250,50/)).toBeVisible();
    expect(region.getByRole('link', { name: 'Ver orçamento' })).toHaveAttribute('href', '/orcamento');
  });

  it.each(notices)('preserves Portuguese static notice: $kind', ({ kind, pt }) => {
    render(<LocaleProvider locale="pt-BR"><SessionNotice kind={kind} /></LocaleProvider>);
    const region = within(screen.getByRole('region', { name: pt[1] }));
    expect(region.getByText('SESSÃO')).toBeVisible();
    for (const value of pt) expect(region.getByText(value)).toBeVisible();
  });
});

describe('AO064 localized presentation', () => {
  it('renders English labels while preserving example text and formatting', () => {
    render(page('en-US'));
    const region = within(screen.getByRole('region', { name: 'Espaço de exemplo' }));
    for (const value of ['SPACE', 'Authorized', 'Context, access and memory are separated by Space.', 'Budget limit']) {
      expect(region.getByText(value)).toBeVisible();
    }
    expect(region.getByText(/R\$\s1\.250,50/)).toBeVisible();
    expect(region.getByRole('link', { name: 'View budget' })).toHaveAttribute('href', '/orcamento');
  });

  it.each(notices)('renders English static notice: $kind', ({ kind, en }) => {
    render(<LocaleProvider locale="en-US"><SessionNotice kind={kind} /></LocaleProvider>);
    const region = within(screen.getByRole('region', { name: en[1] }));
    expect(region.getByText('SESSION')).toBeVisible();
    for (const value of en) expect(region.getByText(value)).toBeVisible();
  });

  it('changes link text without replacing or moving focus from the link', () => {
    const view = render(page('pt-BR'));
    const link = screen.getByRole('link', { name: 'Ver orçamento' });
    link.focus();
    view.rerender(page('en-US'));
    expect(screen.getByRole('link', { name: 'View budget' })).toBe(link);
    expect(link).toHaveFocus();
    expect(link).toHaveAttribute('href', '/orcamento');
    view.rerender(page('unsupported'));
    expect(screen.getByRole('link', { name: 'Ver orçamento' })).toBe(link);
    expect(link).toHaveFocus();
  });

  it('changes notice copy without replacing the existing live region', () => {
    const view = render(<LocaleProvider locale="pt-BR"><SessionNotice kind="unavailable" /></LocaleProvider>);
    const region = screen.getByRole('region', { name: 'Sessão ainda indisponível' });
    view.rerender(<LocaleProvider locale="en-US"><SessionNotice kind="unavailable" /></LocaleProvider>);
    expect(screen.getByRole('region', { name: 'Session not available yet' })).toBe(region);
    expect(region).toHaveAttribute('aria-live', 'polite');
    view.rerender(<LocaleProvider locale="unsupported"><SessionNotice kind="unavailable" /></LocaleProvider>);
    expect(screen.getByRole('region', { name: 'Sessão ainda indisponível' })).toBe(region);
  });
});
