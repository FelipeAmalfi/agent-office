import { describe, expect, it, vi } from 'vitest';
import { API, jsonResponse, SPACE_A, SPACE_B, spaceBody, TOKEN_A } from '../test/space-fixtures';
import { MAX_LIMIT_MINOR, parseSpace, readSpace, spaceUrl } from './space';

function stubFetch(response?: Response | Error) {
  const mock = vi.fn<typeof fetch>();
  if (response instanceof Error) mock.mockRejectedValue(response);
  else if (response) mock.mockResolvedValue(response);
  vi.stubGlobal('fetch', mock);
  return mock;
}

function read({ baseUrl = API, spaceId = SPACE_A, token = TOKEN_A }: { baseUrl?: string; spaceId?: string; token?: string | null } = {}) {
  return readSpace({ baseUrl }, { spaceId, accessToken: () => token, signal: new AbortController().signal });
}

describe('Space URL', () => {
  it('builds only the contract path on the configured origin', () => {
    expect(spaceUrl({ baseUrl: API }, SPACE_A)?.href).toBe(`${API}/api/v1/spaces/${SPACE_A}`);
    expect(spaceUrl({ baseUrl: `${API}/` }, SPACE_A)?.href).toBe(`${API}/api/v1/spaces/${SPACE_A}`);
  });

  it.each([
    '', '/local', 'http://api.example.test', 'ftp://api.example.test', 'javascript:alert(1)', `${API}/gateway`,
    'https://user:pass@api.example.test', `${API}?next=x`, `${API}?`, `${API}#`,
  ])('rejects the base %j', (baseUrl) => {
    expect(spaceUrl({ baseUrl, allowLoopbackHttp: true }, SPACE_A)).toBeNull();
  });

  it('allows plain HTTP only on loopback and only when explicitly enabled', () => {
    for (const baseUrl of ['http://localhost:8000', 'http://127.0.0.1:8000', 'http://[::1]:8000']) {
      expect(spaceUrl({ baseUrl }, SPACE_A)).toBeNull();
      expect(spaceUrl({ baseUrl, allowLoopbackHttp: true }, SPACE_A)?.origin).toBe(baseUrl);
    }
    for (const baseUrl of ['http://localhost.example.test', 'http://127.0.0.1.example.test', 'http://192.168.0.1']) {
      expect(spaceUrl({ baseUrl, allowLoopbackHttp: true }, SPACE_A)).toBeNull();
    }
  });

  it.each([
    '', 'demo-a', '../health', `${SPACE_A}/..`, `${SPACE_A}\n`, ` ${SPACE_A}`,
    'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA', '11111111-1111-1111-8111-111111111111', '11111111-1111-4111-7111-111111111111',
  ])('rejects the non-canonical id %j', (spaceId) => {
    expect(spaceUrl({ baseUrl: API }, spaceId)).toBeNull();
  });
});

describe('Space payload', () => {
  it('accepts contract bounds', () => {
    for (const limitMinor of [0, MAX_LIMIT_MINOR]) {
      for (const currency of ['BRL', 'USD'] as const) {
        const body = spaceBody(SPACE_A, { budget: { currency, limitMinor } });
        expect(parseSpace(body)).toEqual(body);
      }
    }
    for (const displayName of ['a', 'é'.repeat(120), '🟦'.repeat(120)]) {
      expect(parseSpace(spaceBody(SPACE_A, { displayName }))?.displayName).toBe(displayName);
    }
  });

  const { id, displayName, budget } = spaceBody();
  it.each<[string, unknown]>([
    ['null', null], ['array', [spaceBody()]], ['string', 'space'], ['empty', {}],
    ['extra field', { ...spaceBody(), role: 'admin' }],
    ['missing id', { displayName, budget }],
    ['swapped field', { id, name: displayName, budget }],
    ['bad id', { id: 'demo-a', displayName, budget }],
    ['uppercase id', { id: id.replace('8111', 'A111'), displayName, budget }],
    ['empty name', { id, displayName: '', budget }],
    ['long name', { id, displayName: 'a'.repeat(121), budget }],
    ['numeric name', { id, displayName: 1, budget }],
    ['null budget', { id, displayName, budget: null }],
    ['extra budget field', { id, displayName, budget: { ...budget, spent: 1 } }],
    ['missing currency', { id, displayName, budget: { limitMinor: 1 } }],
    ['other currency', { id, displayName, budget: { currency: 'EUR', limitMinor: 1 } }],
    ['lowercase currency', { id, displayName, budget: { currency: 'brl', limitMinor: 1 } }],
    ['negative limit', { id, displayName, budget: { currency: 'BRL', limitMinor: -1 } }],
    ['fractional limit', { id, displayName, budget: { currency: 'BRL', limitMinor: 1.5 } }],
    ['string limit', { id, displayName, budget: { currency: 'BRL', limitMinor: '1' } }],
    ['overflow limit', { id, displayName, budget: { currency: 'BRL', limitMinor: MAX_LIMIT_MINOR + 1 } }],
    ['null limit', { id, displayName, budget: { currency: 'BRL', limitMinor: null } }],
  ])('rejects %s', (_label, value) => {
    expect(parseSpace(value)).toBeNull();
  });
});

describe('Space request', () => {
  it('sends one hardened GET with the token only in the header', async () => {
    const fetchMock = stubFetch(jsonResponse(spaceBody()));
    await expect(read()).resolves.toEqual({ kind: 'space', space: spaceBody() });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toEqual(new URL(`${API}/api/v1/spaces/${SPACE_A}`));
    expect(init).toMatchObject({
      method: 'GET', credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
      headers: { Accept: 'application/json', Authorization: `Bearer ${TOKEN_A}` },
    });
    expect(init).not.toHaveProperty('body');
  });

  it.each([null, '', 'opaque', 'a.b', 'a.b.c.d', 'a.b.c\r\nX-Evil: 1', 'Bearer a.b.c', 'a.b.ç', `a.b.${'c'.repeat(8189)}`])(
    'sends nothing without a well-formed token (%#)', async (token) => {
      const fetchMock = stubFetch(jsonResponse(spaceBody()));
      await expect(read({ token })).resolves.toEqual({ kind: 'unauthenticated' });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it('does not even read the token when the destination or id is invalid', async () => {
    const fetchMock = stubFetch(jsonResponse(spaceBody()));
    const accessToken = vi.fn(() => TOKEN_A);
    const signal = new AbortController().signal;
    await expect(readSpace({ baseUrl: 'http://api.example.test' }, { spaceId: SPACE_A, accessToken, signal })).resolves.toEqual({ kind: 'failed' });
    await expect(readSpace({ baseUrl: API }, { spaceId: 'demo-a', accessToken, signal })).resolves.toEqual({ kind: 'failed' });
    expect(accessToken).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [401, 'unauthenticated'], [404, 'not-available'], [400, 'failed'], [403, 'failed'], [500, 'failed'], [503, 'failed'], [201, 'failed'],
  ])('maps %i to %s, without retrying or reading the error body', async (status, kind) => {
    const response = jsonResponse({ title: 'server detail' }, { status });
    const fetchMock = stubFetch(response);
    await expect(read()).resolves.toEqual({ kind });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(response.bodyUsed).toBe(false);
  });

  it.each<[string, Response]>([
    ['another Space', jsonResponse(spaceBody(SPACE_B))],
    ['open payload', jsonResponse({ ...spaceBody(), token: 'x' })],
    ['broken JSON', jsonResponse('{"id":')],
    ['cacheable response', jsonResponse(spaceBody(), { headers: { 'Cache-Control': 'max-age=60' } })],
    ['HTML response', jsonResponse(spaceBody(), { headers: { 'Content-Type': 'text/html' } })],
    ['missing headers', new Response(JSON.stringify(spaceBody()))],
  ])('rejects %s as a generic failure', async (_label, response) => {
    stubFetch(response);
    await expect(read()).resolves.toEqual({ kind: 'failed' });
  });

  it('drops the cause of network errors and of a throwing token source, and logs nothing', async () => {
    const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => vi.spyOn(console, level));
    try {
      stubFetch(new TypeError(`failed with ${TOKEN_A}`));
      await expect(read()).resolves.toEqual({ kind: 'failed' });
      const accessToken = () => { throw new Error(TOKEN_A); };
      await expect(readSpace({ baseUrl: API }, { spaceId: SPACE_A, accessToken, signal: new AbortController().signal })).resolves.toEqual({ kind: 'failed' });
      for (const log of logs) expect(log).not.toHaveBeenCalled();
    } finally {
      for (const log of logs) log.mockRestore();
    }
  });
});
