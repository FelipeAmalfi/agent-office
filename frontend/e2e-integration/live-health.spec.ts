import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { BackendProcess, FRONTEND_ORIGIN, HEALTH_URL } from './backend-process';

async function assertBrowserHealth(page: Page, action: () => Promise<unknown>) {
  // Observe the real cross-origin request from the production bundle, not a route mock.
  const [response] = await Promise.all([
    page.waitForResponse((response) => response.url() === HEALTH_URL && response.request().method() === 'GET'),
    action(),
  ]);
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ status: 'ok' });
  expect(response.headers()['cache-control']).toBe('no-store');
  expect(response.headers()['content-type']).toContain('application/json');
  expect(response.headers()['access-control-allow-origin']).toBe(FRONTEND_ORIGIN);
  expect(response.headers()['access-control-allow-credentials']).toBeUndefined();
  const headers = await response.request().allHeaders();
  expect(headers.origin).toBe(FRONTEND_ORIGIN);
  expect(headers.authorization).toBeUndefined();
  expect(headers.cookie).toBeUndefined();
  const status = page.getByRole('status');
  await expect(status).toContainText('API respondeu');
  await expect(status).toContainText('Liveness não comprova prontidão');
}

test('production shell observes real API liveness, outage and recovery', async ({ page, request }) => {
  const backend = new BackendProcess();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await backend.start();
    await assertBrowserHealth(page, () => page.goto('/'));

    // An unrelated origin may reach the public endpoint but cannot read it via browser CORS.
    const disallowed = await request.get(HEALTH_URL, { headers: { Origin: 'http://127.0.0.1:9999' } });
    expect(disallowed.status()).toBe(200);
    expect(disallowed.headers()['access-control-allow-origin']).toBeUndefined();
    expect(disallowed.headers()['access-control-allow-credentials']).toBeUndefined();

    await backend.stop();
    await expect(fetch(HEALTH_URL, { signal: AbortSignal.timeout(1000) })).rejects.toThrow();
    const [failed] = await Promise.all([
      page.waitForEvent('requestfailed', { predicate: (request) => request.url() === HEALTH_URL }),
      page.reload(),
    ]);
    expect(failed.method()).toBe('GET');
    await expect(page.getByRole('status')).toContainText('API indisponível');
    await expect(page.getByText('API respondeu')).toHaveCount(0);

    await backend.start();
    await assertBrowserHealth(page, () => page.getByRole('button', { name: 'Tentar verificar API novamente' }).click());
    await expect(page.getByRole('button', { name: 'Tentar verificar API novamente' })).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await backend.stop();
  }
});
