import { describe, expect, it, vi } from 'vitest';
import { createHttpHealthReader } from './http-health-reader';

const BASE = 'https://example.test/gateway/';
const read = (baseUrl = BASE, signal = new AbortController().signal) => createHttpHealthReader(baseUrl).read(signal);

describe('HTTP health reader', () => {
  it('sends the anonymous health request with the signal it was given', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: 'ok' })));
    vi.stubGlobal('fetch', fetchMock);
    const { signal } = new AbortController();
    await expect(read(BASE, signal)).resolves.toStrictEqual({ status: 'available' });
    expect(fetchMock.mock.calls).toEqual([[new URL('https://example.test/gateway/health'), {
      method: 'GET', headers: { Accept: 'application/json' }, credentials: 'omit', cache: 'no-store', redirect: 'error', signal,
    }]]);
  });

  it.each([
    ['HTTP 503', () => new Response('{"detail":"private-cause"}', { status: 503 }), 'unavailable'],
    ['HTTP 201', () => new Response('{"status":"ok"}', { status: 201 }), 'unavailable'],
    ['an extra field', () => new Response('{"status":"ok","extra":"private-cause"}'), 'response'],
    ['invalid JSON', () => new Response('private-cause'), 'response'],
  ])('reports %s by status only', async (_, respond, status) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respond()));
    await expect(read()).resolves.toStrictEqual({ status });
  });

  it('reports a network failure by status only', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('private-cause')));
    await expect(read()).resolves.toStrictEqual({ status: 'unavailable' });
  });

  it.each(['file:///tmp/a', 'https://user:synthetic-secret@example.test', 'not a url', ''])('refuses the base URL "%s" without a request', async (baseUrl) => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(read(baseUrl)).resolves.toStrictEqual({ status: 'configuration' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('settles as unavailable when aborted, before or while reading the body', async () => {
    const controller = new AbortController();
    vi.stubGlobal('fetch', vi.fn((_url: URL, { signal }: RequestInit) => {
      if (signal?.aborted) return Promise.reject(new DOMException('private-cause', 'AbortError'));
      const response = new Response('{"status":"ok"}');
      vi.spyOn(response, 'json').mockImplementation(() => {
        controller.abort();
        return Promise.reject(new DOMException('private-cause', 'AbortError'));
      });
      return Promise.resolve(response);
    }));
    await expect(read(BASE, controller.signal)).resolves.toStrictEqual({ status: 'unavailable' });
    await expect(read(BASE, controller.signal)).resolves.toStrictEqual({ status: 'unavailable' });
  });
});
