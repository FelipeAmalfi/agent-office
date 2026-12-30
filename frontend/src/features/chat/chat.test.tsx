import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../app/App';
import { ConnectedApp } from '../../app/ConnectedApp';
import { demoSessions } from '../../demo/fixtures';
import { demoReadyA, demoReadyB } from '../../demo/run-fixtures';
import { API, contextFor, fakePort, jsonResponse, SPACE_A, SPACE_B, spaceBody } from '../../test/space-fixtures';
import { resolveRuns, type RunsState } from '../mission-control/model';
import type { SessionState } from '../session/session';
import { countCharacters } from './draft';

vi.mock('../mission-control/model', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../mission-control/model')>();
  return { ...actual, resolveRuns: vi.fn(actual.resolveRuns) };
});

const LIMIT = 2000;
const spaceA = demoSessions.authorized.session;
const spaceB = demoSessions['authorized-second'].session;
const unavailable: SessionState = { kind: 'unavailable' };
const blocked = [
  ['unauthenticated', 'Você não está autenticado'],
  ['authorization-pending', 'Autorização pendente'],
  ['authorization-denied', 'Acesso não autorizado'],
  ['error', 'Não foi possível verificar a sessão'],
] as const;

const tree = (session?: SessionState, runs?: RunsState) => (
  <MemoryRouter initialEntries={['/chat']}><App session={session} runs={runs} /></MemoryRouter>
);
const main = () => within(screen.getByRole('main'));
const draft = () => main().getByRole<HTMLTextAreaElement>('textbox', { name: 'Texto do rascunho' });
const clearButton = () => main().getByRole('button', { name: 'Limpar rascunho' });
const context = () => main().getByRole('region', { name: 'Contexto do Space' });
const type = (value: string) => { fireEvent.change(draft(), { target: { value } }); };

const effects = {
  fetch: vi.fn(),
  EventSource: vi.fn(),
  WebSocket: vi.fn(),
  XMLHttpRequest: vi.fn(),
};
const storageWrite = vi.spyOn(Storage.prototype, 'setItem');
const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) => vi.spyOn(console, method));

beforeEach(() => {
  vi.mocked(resolveRuns).mockClear();
  storageWrite.mockClear();
  for (const log of logs) log.mockClear();
  for (const [name, effect] of Object.entries(effects)) {
    effect.mockReset();
    vi.stubGlobal(name, effect);
  }
});

// Holds for every scenario: the page never stores or logs anything.
afterEach(() => {
  expect(storageWrite).not.toHaveBeenCalled();
  expect([localStorage.length, sessionStorage.length, document.cookie]).toEqual([0, 0, '']);
  for (const log of logs) expect(log).not.toHaveBeenCalled();
});

function expectNoRequest() {
  for (const effect of Object.values(effects)) expect(effect).not.toHaveBeenCalled();
}

describe('AO-209 chat availability', () => {
  it('Given no session source, when Chat opens, then a scratch says it has no login, Space, sending, saving or history', () => {
    render(tree());
    const scratch = main().getByRole('region', { name: 'Rascunho local' });
    expect(scratch).toHaveTextContent(/sem login/i);
    expect(scratch).toHaveTextContent(/sem Space/i);
    expect(scratch).toHaveTextContent(/não é enviado/i);
    expect(scratch).toHaveTextContent(/não é salvo/i);
    expect(scratch).toHaveTextContent(/não gera histórico/i);
    expect(scratch).toHaveTextContent(/descartado ao navegar para outra tela do Office ou recarregar/i);
    expect(main().getByText('Rascunhe localmente e consulte o contexto do Space, sem enviar mensagens.')).toBeVisible();
    expect(main().queryByText(/Converse com o orquestrador/i)).not.toBeInTheDocument();
    expect(draft()).toHaveValue('');
    expect(main().queryByText('Chat em preparação')).not.toBeInTheDocument();
    expect(main().queryByRole('region', { name: 'Contexto do Space' })).not.toBeInTheDocument();
    expectNoRequest();
  });

  it('Given no session source but supplied runs, when Chat opens, then runs are neither resolved nor shown', () => {
    render(tree(unavailable, demoReadyA));
    expect(draft()).toBeVisible();
    expect(resolveRuns).not.toHaveBeenCalled();
    expect(main().queryByText(/execuç/i)).not.toBeInTheDocument();
    expect(main().queryByRole('link')).not.toBeInTheDocument();
  });

  it.each(blocked)('Given a session %s with supplied runs, when Chat opens, then only its notice appears', (kind, title) => {
    render(tree({ kind }, demoReadyA));
    expect(main().getByRole('region', { name: title })).toBeVisible();
    expect(main().getAllByRole('region')).toHaveLength(1);
    expect(main().queryByRole('textbox')).not.toBeInTheDocument();
    expect(main().queryByRole('button')).not.toBeInTheDocument();
    expect(main().queryByRole('link')).not.toBeInTheDocument();
    expect(main().queryByText(/fictíci|execuç/i)).not.toBeInTheDocument();
    expect(resolveRuns).not.toHaveBeenCalled();
    expectNoRequest();
  });

  it('Given an authorized Space, when Chat opens, then it offers no way to submit and no transcript', () => {
    const { container } = render(tree(spaceA, demoReadyA));
    expect(draft()).toBeVisible();
    expect(main().getAllByRole('button')).toEqual([clearButton()]);
    expect(clearButton()).toHaveAttribute('type', 'button');
    expect(container.querySelector('form')).toBeNull();
    expect(main().queryByRole('log')).not.toBeInTheDocument();
    expect(main().queryByRole('button', { name: /enviar|salvar|criar|iniciar/i })).not.toBeInTheDocument();
    expect(main().getByRole('region', { name: 'Rascunho local' })).not.toHaveTextContent(/sem login/i);
  });
});

describe('AO-209 scratch editing', () => {
  it('Given an empty scratch, when text is typed, then the counter follows it and nothing is requested', () => {
    render(tree(spaceA));
    expect(draft()).toHaveAccessibleDescription(/0 de 2\.000 caracteres/);
    const counter = within(main().getByRole('region', { name: 'Rascunho local' })).getByRole('status');
    expect(counter).toHaveAttribute('aria-live', 'polite');
    expect(counter).toHaveAttribute('aria-atomic', 'true');
    expect(counter).toHaveTextContent(/0 de 2\.000 caracteres/);
    expect(draft()).not.toHaveAttribute('aria-invalid', 'true');
    type('olá\nmundo');
    expect(draft()).toHaveValue('olá\nmundo');
    expect(draft()).toHaveAccessibleDescription(/9 de 2\.000 caracteres/);
    expect(counter).toHaveTextContent(/9 de 2\.000 caracteres/);
    expectNoRequest();
  });

  it.each([
    ['ASCII', 'a'],
    ['astral code points', '😀'],
  ])('Given %s, when the text reaches 2000 code points, then it is accepted whole', (_label, character) => {
    render(tree(spaceA));
    const text = character.repeat(LIMIT);
    type(text);
    expect(draft()).toHaveValue(text);
    expect(draft()).toHaveAccessibleDescription(/2\.000 de 2\.000 caracteres/);
    expect(main().queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each([
    ['one code point over', 'a'.repeat(LIMIT + 1)],
    ['one astral code point over', '😀'.repeat(LIMIT + 1)],
    ['a large paste', 'b'.repeat(50_000)],
  ])('Given a draft, when a change is %s, then the whole change is refused and explained', (_label, change) => {
    render(tree(spaceA));
    type('texto anterior');
    type(change);
    expect(draft()).toHaveValue('texto anterior');
    expect(main().getByRole('alert')).toHaveTextContent('Limite de 2.000 caracteres; alteração não aplicada. O rascunho anterior foi mantido.');
    expect(draft()).toHaveAttribute('aria-invalid', 'true');
    expect(draft()).toHaveAttribute('aria-describedby', 'chat-draft-status chat-draft-error');
    expect(main().getByRole('alert')).toHaveTextContent(/anterior foi mantido/i);
    expect(draft()).toHaveAccessibleDescription(/anterior foi mantido/i);
    type('texto novo');
    expect(draft()).toHaveValue('texto novo');
    expect(main().queryByRole('alert')).not.toBeInTheDocument();
    expect(draft()).not.toHaveAttribute('aria-invalid', 'true');
    expect(draft()).toHaveAttribute('aria-describedby', 'chat-draft-status');
  });

  it('Given a refused edit, when it is corrected or cleared, then invalid state is removed and focus is preserved', () => {
    render(tree(spaceA));
    type('original');
    type('a'.repeat(LIMIT + 1));
    expect(draft()).toHaveAttribute('aria-invalid', 'true');
    expect(draft()).toHaveAttribute('aria-describedby', 'chat-draft-status chat-draft-error');
    expect(draft()).toHaveValue('original');
    type('valid');
    expect(draft()).not.toHaveAttribute('aria-invalid', 'true');
    expect(main().queryByRole('alert')).not.toBeInTheDocument();
    type('😀'.repeat(LIMIT + 1));
    expect(draft()).toHaveAttribute('aria-invalid', 'true');
    fireEvent.click(clearButton());
    expect(draft()).not.toHaveAttribute('aria-invalid', 'true');
    expect(draft()).toHaveAttribute('aria-describedby', 'chat-draft-status');
    expect(draft()).toHaveFocus();
    expect(draft()).toHaveValue('');
    expectNoRequest();
  });

  it('Given huge Unicode text, when counting, then no more than the saturated limit is visited', () => {
    const text = '😀'.repeat(50_000);
    const iterate = String.prototype[Symbol.iterator];
    let visits = 0;
    const spy = vi.spyOn(String.prototype, Symbol.iterator).mockImplementation(function (this: string) {
      const iterator = iterate.call(this);
      if (this === text) {
        const next = iterator.next.bind(iterator);
        iterator.next = () => { visits += 1; return next(); };
      }
      return iterator;
    });
    let result: number;
    try { result = countCharacters(text); } finally { spy.mockRestore(); }
    expect(visits).toBe(LIMIT + 1);
    expect(result).toBe(LIMIT + 1);
  });

  it.each([
    ['nothing', ''],
    ['spaces and newlines', ' \n\t \n'],
    ['Unicode spaces', '\u00a0\u2003\u3000'],
  ])('Given %s, then the scratch is reported as empty', (_label, text) => {
    render(tree(spaceA));
    if (text) type(text);
    expect(draft()).toHaveValue(text);
    expect(draft()).toHaveAccessibleDescription(/rascunho vazio/i);
  });

  it('Given invisible characters that are not whitespace, then the scratch is not reported as empty', () => {
    render(tree(spaceA));
    type('\u200b');
    expect(draft()).toHaveAccessibleDescription(/1 de 2\.000 caracteres/);
    expect(draft()).not.toHaveAccessibleDescription(/rascunho vazio/i);
  });

  it.each([{}, { ctrlKey: true }, { metaKey: true }])('Given text, when Enter is pressed with %o, then the page does not intercept it', (modifier) => {
    render(tree(spaceA, demoReadyA));
    type('linha');
    // fireEvent returns false when a handler prevented the native newline.
    expect(fireEvent.keyDown(draft(), { key: 'Enter', ...modifier })).toBe(true);
    expect(draft()).toHaveValue('linha');
    expect(main().getAllByRole('textbox')).toHaveLength(1);
    expectNoRequest();
  });

  it('Given text and a refusal, when it is cleared, then both disappear and focus returns to the field', () => {
    render(tree(spaceA));
    expect(clearButton()).toBeDisabled();
    type('apagar');
    type('a'.repeat(LIMIT + 1));
    fireEvent.click(clearButton());
    expect(draft()).toHaveValue('');
    expect(draft()).toHaveFocus();
    expect(main().queryByRole('alert')).not.toBeInTheDocument();
    expect(clearButton()).toBeDisabled();
    expect(draft()).not.toHaveAttribute('aria-invalid', 'true');
    expect(draft()).toHaveAttribute('aria-describedby', 'chat-draft-status');
  });

  it('Given markup, when it is typed, then it stays text in the field and nowhere else', () => {
    const markup = '<img src=x onerror="alert(1)"><script>alert(2)</script>';
    const { container } = render(tree(spaceA, demoReadyA));
    type(markup);
    expect(draft()).toHaveValue(markup);
    expect(container.querySelector('img, script')).toBeNull();
    for (const link of container.querySelectorAll('a')) expect(link.href).not.toMatch(/img|alert/);
    expect(document.title).toBe('Chat | Agent Office');
  });

  it('keeps browser help that could store or transmit the draft off', () => {
    render(tree(spaceA));
    expect(draft()).toHaveAttribute('autocomplete', 'off');
    expect(draft()).toHaveAttribute('spellcheck', 'false');
  });
});

describe('AO-209 scratch lifecycle', () => {
  it('Given a draft in Space A, when an identical-looking Space B opens, then neither draft crosses', () => {
    const view = render(tree(spaceA, demoReadyA));
    type('somente A');
    type('a'.repeat(LIMIT + 1));
    view.rerender(tree(spaceB, demoReadyB));
    expect(draft()).toHaveValue('');
    expect(main().queryByRole('alert')).not.toBeInTheDocument();
    type('somente B');
    view.rerender(tree(spaceA, demoReadyA));
    expect(draft()).toHaveValue('');
  });

  it.each(blocked)('Given a draft, when access becomes %s and returns, then the draft is gone', (kind) => {
    const view = render(tree(spaceA));
    type('rascunho antigo');
    view.rerender(tree({ kind }));
    expect(main().queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByDisplayValue('rascunho antigo')).not.toBeInTheDocument();
    view.rerender(tree(spaceA));
    expect(draft()).toHaveValue('');
  });

  it.each(['unavailable', '["unavailable"]', 'null', '__proto__'])('Given a draft without session, when a Space keyed %s opens, then it does not inherit the draft', (spaceKey) => {
    const view = render(tree(unavailable));
    type('sem sessão');
    view.rerender(tree({ kind: 'authorized', space: { ...spaceA.space, spaceKey } }));
    expect(draft()).toHaveValue('');
    type('com Space');
    view.rerender(tree(unavailable));
    expect(draft()).toHaveValue('');
  });

  it('Given a draft, when only runs or Space details change, then the draft stays', () => {
    const view = render(tree(spaceA, demoReadyA));
    type('mesmo escopo');
    view.rerender(tree(spaceA, { kind: 'error', scopeKey: 'demo-a' }));
    view.rerender(tree({ kind: 'authorized', space: { ...spaceA.space, displayName: 'Outro nome fictício' } }, demoReadyA));
    expect(draft()).toHaveValue('mesmo escopo');
  });

  it('Given a draft, when the user leaves Chat or it unmounts, then it does not come back', async () => {
    const view = render(tree(spaceA));
    type('não guardar');
    fireEvent.click(screen.getByRole('link', { name: 'Agentes' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Agentes' })).toHaveFocus();
    fireEvent.click(screen.getByRole('link', { name: 'Chat' }));
    await screen.findByRole('heading', { level: 1, name: 'Chat' });
    expect(draft()).toHaveValue('');
    type('não guardar');
    view.unmount();
    render(tree(spaceA));
    expect(draft()).toHaveValue('');
  });

  it.each([
    ['principal', { principalKey: 'principal-b' }],
    ['session', { sessionKey: 'session-b' }],
    ['Space', { spaceId: SPACE_B }],
  ] as const)('Given a draft in the composed app, when the %s changes, then the draft is gone', async (_label, change) => {
    effects.fetch.mockImplementation((url: URL) => Promise.resolve(
      jsonResponse(String(url).includes('/spaces/') ? spaceBody(String(url).includes(SPACE_B) ? SPACE_B : SPACE_A) : { status: 'ok' }),
    ));
    const session = fakePort(contextFor());
    render(<MemoryRouter initialEntries={['/chat']}><ConnectedApp apiBaseUrl={API} sessionPort={session.port} /></MemoryRouter>);
    await waitFor(() => { expect(draft()).toBeVisible(); });
    type('rascunho-canario');
    act(() => { session.set(contextFor(change)); });
    expect(main().queryByRole('textbox')).not.toBeInTheDocument();
    await waitFor(() => { expect(draft()).toHaveValue(''); });
    expect(JSON.stringify(effects.fetch.mock.calls)).not.toContain('rascunho-canario');
  });
});

describe('AO-209 authorized context', () => {
  const messages = {
    unavailable: /execuções indisponíveis/i,
    empty: /nenhuma execução neste space/i,
    error: /não foi possível carregar as execuções/i,
    ready: /execuções na lista/i,
  };

  function expectOnly(kind: keyof typeof messages) {
    const shown = Object.entries(messages).filter(([, message]) => message.test(context().textContent)).map(([name]) => name);
    expect(shown).toEqual([kind]);
  }

  it.each([
    ['unavailable', { kind: 'unavailable' }, 'unavailable'],
    ['empty', { kind: 'empty', scopeKey: 'demo-a' }, 'empty'],
    ['error', { kind: 'error', scopeKey: 'demo-a' }, 'error'],
    ['ready', demoReadyA, 'ready'],
    // The strict resolver answers a foreign scope as unavailable, never as empty or failed.
    ['another scope (ready)', demoReadyB, 'unavailable'],
    ['another scope (empty)', { kind: 'empty', scopeKey: 'demo-b' }, 'unavailable'],
    ['another scope (error)', { kind: 'error', scopeKey: 'demo-b' }, 'unavailable'],
  ] as const)('Given runs %s, when Chat opens, then the context reports exactly that state', (_label, runs, expected) => {
    render(tree(spaceA, runs));
    expectOnly(expected);
    expect(context()).toHaveTextContent('Space fictício de demonstração');
    expect(context()).toHaveTextContent('As execuções exibidas já existem e não estão ligadas a este rascunho.');
    expect(within(context()).getByRole('link', { name: /Mission Control/ })).toHaveAttribute('href', '/execucoes');
    expectNoRequest();
  });

  it('Given a list, then only counts are shown, without run names, keys or evidence', () => {
    const { container } = render(tree(spaceA, demoReadyA));
    const facts = within(context()).getAllByRole('definition').map((item) => item.textContent);
    // Total, still open (queued or running), final (completed, failed or canceled).
    expect(facts).toEqual(['5', '2', '3']);
    expect(container.innerHTML).not.toMatch(/demo-run|demo-a|Execução fictícia|Evidência/);
  });

  it('Given an authorized Space, when the user types, then runs are resolved once and for that Space only', () => {
    render(tree(spaceA, demoReadyA));
    type('um');
    type('dois');
    expect(resolveRuns).toHaveBeenCalledTimes(1);
    expect(resolveRuns).toHaveBeenCalledWith(demoReadyA, 'demo-a');
  });

  it.each([
    ['a list that is not an array', { kind: 'ready', scopeKey: 'demo-a', runs: 'x' }],
    ['an unknown kind', { kind: 'other', scopeKey: 'demo-a' }],
    ['a class instance as run', { ...demoReadyA, runs: [Object.assign(new (class Run { readonly name = ''; })(), demoReadyA.runs[0])] }],
    ['an inherited run', { ...demoReadyA, runs: [Object.create(demoReadyA.runs[0] ?? null)] }],
    ['repeated run keys', { ...demoReadyA, runs: [demoReadyA.runs[0], demoReadyA.runs[0]] }],
  ])('Given %s, then the context fails without partial counts', (_label, runs) => {
    render(tree(spaceA, runs as unknown as RunsState));
    expectOnly('error');
    expect(within(context()).queryByRole('definition')).not.toBeInTheDocument();
    expect(draft()).toBeEnabled();
  });

  it('Given an accessor instead of run data, then it is never executed', () => {
    const getter = vi.fn(() => demoReadyA.runs);
    render(tree(spaceA, Object.defineProperty({ kind: 'ready', scopeKey: 'demo-a' }, 'runs', { enumerable: true, get: getter }) as unknown as RunsState));
    expectOnly('error');
    expect(getter).not.toHaveBeenCalled();
  });

  it('Given an authorized Space, then every id is unique and every reference resolves', () => {
    const { container } = render(tree(spaceA, demoReadyA));
    type('a'.repeat(LIMIT + 1));
    const ids = [...container.querySelectorAll('[id]')].map((node) => node.id);
    expect(new Set(ids).size).toBe(ids.length);
    const references = [...container.querySelectorAll('[aria-describedby], [aria-labelledby]')]
      .flatMap((node) => `${node.getAttribute('aria-describedby') ?? ''} ${node.getAttribute('aria-labelledby') ?? ''}`.trim().split(/\s+/));
    expect(references.length).toBeGreaterThan(0);
    for (const reference of references) expect(ids).toContain(reference);
  });
});
