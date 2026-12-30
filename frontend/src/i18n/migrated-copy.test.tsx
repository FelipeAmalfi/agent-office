import { render, screen, within, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LIGHT_THEME, ThemeScope } from '@agent-office/design-system';
import { describe, expect, it, vi } from 'vitest';
import { Home } from '../features/home/Home';
import { ConnectionStatus } from '../features/connectivity/ConnectionStatus';
import type { Connection } from '../features/connectivity/useConnection';

describe('AO054 baseline presentation characterization', () => {
  it('preserves Home copy, headings, links and classes in default Portuguese', () => {
    render(<MemoryRouter><ThemeScope theme={LIGHT_THEME}><Home /></ThemeScope></MemoryRouter>);
    for (const label of ['SEU ESCRITÓRIO', 'Organize, acompanhe e construa.', 'Um espaço para trabalhar com agentes de IA, mantendo suas decisões e aprovações no centro.', 'MESA', 'Base visual', 'Prioridades', 'Nenhuma prioridade carregada', 'As prioridades serão exibidas quando o domínio de execução estiver disponível.', 'Execuções', 'O painel de acompanhamento ainda não está conectado.', 'Planejamento', 'Explore o espaço reservado ao whiteboard e às especificações.']) {
      expect(screen.getByText(label)).toBeVisible();
    }
    expect(screen.getAllByText('Em preparação')).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'Explorar escritório' })).toHaveAttribute('href', '/chat');
    expect(screen.getByRole('link', { name: 'Ver Mission Control' })).toHaveAttribute('href', '/execucoes');
    expect(screen.getByRole('link', { name: 'Ver whiteboard' })).toHaveAttribute('href', '/whiteboard');
  });

  const cases: readonly [Connection, string, string, boolean][] = [
    ['local', 'Modo local', 'A URL da API não foi configurada.', false],
    ['checking', 'Verificando API', 'Aguardando a resposta de saúde.', false],
    ['online', 'API respondeu', 'Liveness não comprova prontidão, autenticação ou disponibilidade dos recursos do escritório.', false],
    ['unavailable', 'API indisponível', 'Não foi possível verificar a API. Confirme a URL e tente novamente.', true],
    ['timeout', 'Tempo limite da API', 'Não houve resposta dentro de cinco segundos.', true],
    ['response', 'Resposta inválida', 'A API respondeu fora do contrato de saúde esperado.', true],
    ['configuration', 'URL de API inválida', 'A URL configurada deve usar HTTP ou HTTPS, sem credenciais.', true],
  ];
  it.each(cases)('preserves status %s copy, live region and retry contract in default Portuguese', (status, label, detail, retry) => {
    const onRetry = vi.fn();
    render(<ThemeScope theme={LIGHT_THEME}><ConnectionStatus status={status} onRetry={onRetry} /></ThemeScope>);
    const region = screen.getByRole('status');
    expect(region).toHaveAttribute('aria-live', 'polite');
    expect(region).toHaveAttribute('aria-atomic', 'true');
    expect(within(region).getByText(label)).toHaveClass('connection__label--' + status);
    expect(within(region).getByText(detail)).toBeVisible();
    if (retry) {
      const button = screen.getByRole('button', { name: 'Tentar verificar API novamente' });
      expect(button).toHaveTextContent('Tentar novamente');
      fireEvent.click(button);
      expect(onRetry).toHaveBeenCalledOnce();
    } else {
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
      expect(onRetry).not.toHaveBeenCalled();
    }
  });
});
