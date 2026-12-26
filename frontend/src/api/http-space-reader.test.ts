import { describe, expect, it, vi } from 'vitest';
import { API, jsonResponse, problemResponse, SPACE_A, SPACE_B, spaceBody, TOKEN_A } from '../test/space-fixtures';
import { createHttpSpaceReader } from './http-space-reader';

function readWith(fetchMock: () => Promise<Response>, controller = new AbortController()) {
  const mock = vi.fn(fetchMock);
  vi.stubGlobal('fetch', mock);
  const outcome = createHttpSpaceReader({ baseUrl: API }).read({ spaceId: SPACE_A, accessToken: TOKEN_A, signal: controller.signal });
  return { mock, outcome };
}

describe('HTTP adapter of the Space reading port', () => {
  it('returns the view without the DTO id', async () => {
    const { mock, outcome } = readWith(() => Promise.resolve(jsonResponse(spaceBody())));
    expect(await outcome).toEqual({
      kind: 'available', space: { displayName: 'Space sintético', budget: { currency: 'BRL', limitMinor: 15_000 } },
    });
    expect(mock).toHaveBeenCalledTimes(1);
  });

  it.each<[string, () => Response, unknown]>([
    ['a valid 401', () => problemResponse(401), { kind: 'session-rejected', confirmed: true }],
    ['a 401 with a hidden challenge', () => problemResponse(401, { 'WWW-Authenticate': '' }), { kind: 'session-rejected', confirmed: false }],
    ['a 401 with another challenge', () => problemResponse(401, { 'WWW-Authenticate': 'Basic' }), { kind: 'session-rejected', confirmed: false }],
    ['a 404', () => problemResponse(404), { kind: 'not-available' }],
    ['a 404 outside the contract', () => jsonResponse({}, { status: 404 }), { kind: 'failed' }],
    ['a 400', () => problemResponse(400), { kind: 'failed' }],
    ['a 503', () => problemResponse(503), { kind: 'failed' }],
    ['another Space', () => jsonResponse(spaceBody(SPACE_B)), { kind: 'failed' }],
  ])('maps %s to a closed outcome', async (_label, response, expected) => {
    expect(await readWith(() => Promise.resolve(response())).outcome).toEqual(expected);
  });

  it('drops the cause of a network failure', async () => {
    expect(await readWith(() => Promise.reject(new Error(TOKEN_A))).outcome).toEqual({ kind: 'failed' });
  });

  it('does not deliver data once aborted', async () => {
    const controller = new AbortController();
    const { outcome } = readWith(() => { controller.abort(); return Promise.resolve(jsonResponse(spaceBody())); }, controller);
    expect(await outcome).toEqual({ kind: 'failed' });
  });

  it('accepts only a well-formed token, without sending anything', () => {
    const mock = vi.fn();
    vi.stubGlobal('fetch', mock);
    const { acceptsToken } = createHttpSpaceReader({ baseUrl: API });
    expect([TOKEN_A, 'opaque', '', null, undefined, 1].map((token) => acceptsToken(token))).toEqual([true, false, false, false, false, false]);
    expect(mock).not.toHaveBeenCalled();
  });
});
