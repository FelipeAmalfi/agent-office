import { describe, expect, it, vi } from 'vitest';
import { API, jsonResponse, problemResponse, SPACE_A, SPACE_B, spaceBody, TOKEN_A } from '../test/space-fixtures';
import { MAX_BODY_BYTES, MAX_LIMIT_MINOR, parseSpace, readSpace, spaceUrl } from './space';

function stubFetch(response?: Response | Error) {
  const mock = vi.fn<typeof fetch>();
  if (response instanceof Error) mock.mockRejectedValue(response);
  else if (response) mock.mockResolvedValue(response);
  vi.stubGlobal('fetch', mock);
  return mock;
}

function read({ baseUrl = API, spaceId = SPACE_A, token = TOKEN_A }: { baseUrl?: string; spaceId?: string; token?: string } = {}, signal = new AbortController().signal) {
  return readSpace({ baseUrl }, { spaceId, accessToken: token, signal });
}

/** Records what the client does with a body. No chunk is produced until it is asked for. */
function streamed(chunks: Iterable<Uint8Array<ArrayBuffer>>, init: { status?: number; headers?: Record<string, string> } = {}) {
  const source = chunks[Symbol.iterator]();
  const seen = { pulls: 0, cancelled: false };
  const body = new ReadableStream<Uint8Array<ArrayBuffer>>({
    pull(controller) {
      seen.pulls++;
      const next = source.next();
      if (next.done) controller.close();
      else controller.enqueue(next.value);
    },
    cancel() { seen.cancelled = true; },
  }, { highWaterMark: 0 });
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...init.headers };
  return { seen, response: new Response(body, { status: init.status ?? 200, headers }) };
}
const bytes = (text: string) => new TextEncoder().encode(text);
const KIB = bytes(' '.repeat(1024));
function* endless() { for (;;) yield KIB; }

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

  it.each(['', 'opaque', 'a.b', 'a.b.c.d', 'a.b.c\r\nX-Evil: 1', 'Bearer a.b.c', 'a.b.ç', `a.b.${'c'.repeat(8189)}`])(
    'sends nothing without a well-formed token (%#)', async (token) => {
      const fetchMock = stubFetch(jsonResponse(spaceBody()));
      await expect(read({ token })).resolves.toEqual({ kind: 'failed' });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it('sends nothing when the destination or id is invalid', async () => {
    const fetchMock = stubFetch(jsonResponse(spaceBody()));
    await expect(read({ baseUrl: 'http://api.example.test' })).resolves.toEqual({ kind: 'failed' });
    await expect(read({ spaceId: 'demo-a' })).resolves.toEqual({ kind: 'failed' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('verifies the id captured at the start even if the request object changes later', async () => {
    let respond: (response: Response) => void = () => undefined;
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => { respond = resolve; })));
    const request = { spaceId: SPACE_A, accessToken: TOKEN_A, signal: new AbortController().signal };
    const result = readSpace({ baseUrl: API }, request);
    request.spaceId = SPACE_B;
    respond(jsonResponse(spaceBody(SPACE_B)));
    await expect(result).resolves.toEqual({ kind: 'failed' });
  });

  it.each([
    [401, { kind: 'rejected', conformant: true }], [404, { kind: 'not-available' }],
    [400, { kind: 'failed' }], [403, { kind: 'failed' }], [500, { kind: 'failed' }], [503, { kind: 'failed' }],
  ])('maps a contract %i without retrying, and cancels its body unread', async (status, result) => {
    const { response, seen } = streamed(endless(), {
      status, headers: { 'Content-Type': 'application/problem+json', 'WWW-Authenticate': 'Bearer' },
    });
    const fetchMock = stubFetch(response);
    await expect(read()).resolves.toEqual(result);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(seen).toEqual({ pulls: 0, cancelled: true });
  });

  it.each<[string, Record<string, string>]>([
    ['cacheable', { 'Cache-Control': 'private' }], ['no challenge', { 'WWW-Authenticate': '' }],
    ['other challenge', { 'WWW-Authenticate': 'Basic realm="x"' }], ['HTML', { 'Content-Type': 'text/html' }],
  ])('still reports a rejected session for a non-conformant 401: %s', async (_label, headers) => {
    stubFetch(problemResponse(401, headers));
    await expect(read()).resolves.toEqual({ kind: 'rejected', conformant: false });
  });

  it.each<[string, Record<string, string>]>([
    ['cacheable', { 'Cache-Control': 'max-age=60' }], ['HTML', { 'Content-Type': 'text/html' }],
  ])('turns a non-conformant 404 into a generic failure: %s', async (_label, headers) => {
    stubFetch(problemResponse(404, headers));
    await expect(read()).resolves.toEqual({ kind: 'failed' });
  });

  it.each<[string, Response]>([
    ['another Space', jsonResponse(spaceBody(SPACE_B))],
    ['open payload', jsonResponse({ ...spaceBody(), token: 'x' })],
    ['broken JSON', jsonResponse('{"id":')],
    ['trailing data', jsonResponse(`${JSON.stringify(spaceBody())}{}`)],
    ['empty body', new Response(null, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })],
    ['another success status', jsonResponse(spaceBody(), { status: 201 })],
    ['cacheable response', jsonResponse(spaceBody(), { headers: { 'Cache-Control': 'max-age=60' } })],
    ['HTML response', jsonResponse(spaceBody(), { headers: { 'Content-Type': 'text/html' } })],
    ['missing headers', new Response(JSON.stringify(spaceBody()))],
  ])('rejects %s as a generic failure', async (_label, response) => {
    stubFetch(response);
    await expect(read()).resolves.toEqual({ kind: 'failed' });
  });

  it('drops the cause of network errors and logs nothing', async () => {
    const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => vi.spyOn(console, level));
    try {
      stubFetch(new TypeError(`failed with ${TOKEN_A}`));
      await expect(read()).resolves.toEqual({ kind: 'failed' });
      for (const log of logs) expect(log).not.toHaveBeenCalled();
    } finally {
      for (const log of logs) log.mockRestore();
    }
  });
});

describe('Space body limits', () => {
  const body = JSON.stringify(spaceBody(SPACE_A, { displayName: 'Espaço 🟦' }));

  it.each<[string, Record<string, string>]>([
    ['missing', {}], ['too small', { 'Content-Length': '1' }], ['malformed', { 'Content-Length': 'abc' }], ['negative', { 'Content-Length': '-5' }],
  ])('reads a small body split mid-character when Content-Length is %s', async (_label, headers) => {
    const { response } = streamed(Array.from(bytes(body), (byte) => Uint8Array.of(byte)), { headers });
    stubFetch(response);
    await expect(read()).resolves.toMatchObject({ kind: 'space', space: { displayName: 'Espaço 🟦' } });
  });

  it('accepts exactly the limit and rejects one byte more', async () => {
    const exact = new Uint8Array(MAX_BODY_BYTES).fill(32);
    exact.set(bytes(body));
    stubFetch(streamed([exact]).response);
    await expect(read()).resolves.toMatchObject({ kind: 'space' });
    stubFetch(streamed([exact, bytes(' ')]).response);
    await expect(read()).resolves.toEqual({ kind: 'failed' });
  });

  it.each<[string, Record<string, string>]>([
    ['missing', {}], ['understated', { 'Content-Length': '10' }], ['malformed', { 'Content-Length': '1e9' }],
  ])('stops an endless body at the limit when Content-Length is %s', async (_label, headers) => {
    const { response, seen } = streamed(endless(), { headers });
    stubFetch(response);
    await expect(read()).resolves.toEqual({ kind: 'failed' });
    expect(seen).toEqual({ pulls: MAX_BODY_BYTES / 1024 + 1, cancelled: true });
  });

  it.each<[string, Record<string, string>]>([
    ['an oversized Content-Length', { 'Content-Length': String(MAX_BODY_BYTES + 1) }],
    ['a huge Content-Length', { 'Content-Length': '9'.repeat(400) }],
    ['a cacheable response', { 'Cache-Control': 'max-age=60' }],
    ['a wrong media type', { 'Content-Type': 'text/html' }],
  ])('cancels without reading for %s', async (_label, headers) => {
    const { response, seen } = streamed([bytes(body)], { headers });
    stubFetch(response);
    await expect(read()).resolves.toEqual({ kind: 'failed' });
    expect(seen).toEqual({ pulls: 0, cancelled: true });
  });

  it('rejects invalid UTF-8', async () => {
    stubFetch(streamed([bytes(body.slice(0, 60)), Uint8Array.of(0xff), bytes(body.slice(60))]).response);
    await expect(read()).resolves.toEqual({ kind: 'failed' });
  });

  it('cancels a stalled body on abort, even if what arrived was already valid', async () => {
    let cancelled = false;
    const stalled = new ReadableStream({
      start(controller) { controller.enqueue(bytes(body)); },
      cancel() { cancelled = true; },
    });
    stubFetch(new Response(stalled, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } }));
    const controller = new AbortController();
    const result = read({}, controller.signal);
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    controller.abort();
    await expect(result).resolves.toEqual({ kind: 'failed' });
    expect(cancelled).toBe(true);
  });

  it('cancels a response that arrives after the abort', async () => {
    const { response, seen } = streamed([bytes(body)]);
    stubFetch(response);
    const controller = new AbortController();
    controller.abort();
    await expect(read({}, controller.signal)).resolves.toEqual({ kind: 'failed' });
    expect(seen).toEqual({ pulls: 0, cancelled: true });
  });
});

describe('Space payload own data (AO-208)', () => {
  it.each(['id', 'displayName', 'budget', 'currency', 'limitMinor'] as const)('rejects a %s accessor without running it', (key) => {
    const body = spaceBody();
    const target = key === 'currency' || key === 'limitMinor' ? body.budget : body;
    const original = Object.getOwnPropertyDescriptor(target, key)?.value as unknown;
    const getter = vi.fn(() => original);
    Object.defineProperty(target, key, { get: getter, enumerable: true });
    expect(parseSpace(body)).toBeNull();
    expect(getter).not.toHaveBeenCalled();
  });

  it('rejects an instance or inherited payload and accepts exact null-prototype data', () => {
    class Payload {
      readonly id = SPACE_A;
      readonly displayName = 'Space sintético';
      readonly budget = { currency: 'BRL', limitMinor: 15_000 };
    }
    expect(parseSpace(new Payload())).toBeNull();
    expect(parseSpace(Object.create(spaceBody()) as unknown)).toBeNull();
    const body = spaceBody();
    Object.setPrototypeOf(body, null);
    Object.setPrototypeOf(body.budget, null);
    expect(parseSpace(body)).toStrictEqual(spaceBody());
  });
});

describe('Space payload exact enumerable fields (AO-208 rework)', () => {
  it.each(['id', 'limitMinor'] as const)('rejects nonenumerable %s replaced by an extra enumerable field', (key) => {
    const body = spaceBody();
    const target = key === 'id' ? body : body.budget;
    Object.defineProperty(target, key, { enumerable: false });
    Object.defineProperty(target, 'extra', { value: 'synthetic-extra', enumerable: true });
    expect(parseSpace(body)).toBeNull();
  });
});
