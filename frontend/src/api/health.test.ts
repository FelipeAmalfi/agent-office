import { describe, expect, it, vi } from 'vitest';
import { fetchHealth, healthUrl } from './health';

describe('health client', () => {
  it('builds the liveness URL and rejects unsafe schemes or credentials', () => {
    expect(healthUrl('https://example.test/').href).toBe('https://example.test/health');
    expect(healthUrl('https://example.test/gateway/').href).toBe('https://example.test/gateway/health');
    for (const invalid of ['javascript:alert(1)', 'https://user:secret@example.test/', '/local', 'https://example.test/?token=123', 'https://example.test/?', 'https://example.test/#']) {
      expect(() => healthUrl(invalid)).toThrow('URL de API inválida');
    }
  });

  it('validates the contract and never sends browser credentials', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: 'ok' })));
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();
    await expect(fetchHealth('http://localhost:8000', controller.signal)).resolves.toEqual({ status: 'ok' });
    expect(fetchMock).toHaveBeenCalledWith(new URL('http://localhost:8000/health'), expect.objectContaining({ credentials: 'omit', method: 'GET', signal: controller.signal, redirect: 'error' }));
  });

  it('rejects non-successful HTTP and malformed response bodies', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('{}', { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ status: 'ok' }), { status: 201 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ status: 'ready' })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ status: 'ok', extra: true })))
      .mockResolvedValueOnce(new Response(JSON.stringify([{ status: 'ok' }])))
      .mockResolvedValueOnce(new Response('null'))
      .mockResolvedValueOnce(new Response('not-json'));
    vi.stubGlobal('fetch', fetchMock);
    for (let iteration = 0; iteration < 2; iteration++) {
      await expect(fetchHealth('https://example.test')).rejects.toMatchObject({ kind: 'unavailable' });
    }
    for (let iteration = 0; iteration < 5; iteration++) {
      await expect(fetchHealth('https://example.test')).rejects.toMatchObject({ kind: 'response' });
    }
  });
});
