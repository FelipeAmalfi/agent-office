import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { SpaceHarness } from './harness/space-session';

// Real browser and HTTP (CORS preflight, redirects), but a synthetic server: not the FastAPI backend.
const HARNESS = 'http://127.0.0.1:4174';
const SPACE_A = '11111111-1111-4111-8111-111111111111';
const SPACE_B = '22222222-2222-4222-9222-222222222222';
const TOKEN = 'synthetic.token.e2e';

interface Seen { readonly method: string; readonly path: string; readonly authorization?: string; readonly cookie?: string }
type Reply = (response: ServerResponse, request: IncomingMessage) => void;

let server: Server;
let origin: string;
let seen: Seen[];
let replies: Record<string, Reply>;

const space = (id: string, displayName: string): Reply => (response) => {
  response.writeHead(200, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify({ id, displayName, budget: { currency: 'BRL', limitMinor: 15_000 } }));
};
const problem = (status: number): Reply => (response) => {
  response.writeHead(status, { 'Content-Type': 'application/problem+json' });
  response.end(JSON.stringify({ type: 'about:blank', title: 'server detail', status, code: 'X' }));
};
const pathOf = (id: string) => `/api/v1/spaces/${id}`;

test.beforeEach(async () => {
  seen = [];
  replies = {};
  server = createServer((request, response) => {
    response.setHeader('Access-Control-Allow-Origin', HARNESS);
    response.setHeader('Cache-Control', 'no-store');
    const path = request.url ?? '';
    if (request.method === 'OPTIONS') {
      response.writeHead(200, { 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Allow-Headers': 'Authorization' });
      response.end();
      return;
    }
    if (path !== '/health') {
      seen.push({ method: request.method ?? '', path, authorization: request.headers.authorization, cookie: request.headers.cookie });
    }
    (replies[path] ?? problem(404))(response, request);
  });
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('no port');
  origin = `http://127.0.0.1:${String(address.port)}`;
});

test.afterEach(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => { server.close(() => { resolve(); }); });
});

async function open(page: Page) {
  await page.goto(`${HARNESS}/e2e/harness/space-session.html#/orcamento`);
  await page.waitForFunction(() => 'spaceHarness' in window);
  await page.evaluate((base) => { (window as unknown as { spaceHarness: SpaceHarness }).spaceHarness.start(base); }, origin);
  await expect(page.getByRole('region', { name: 'Você não está autenticado' })).toBeVisible();
}

async function setContext(page: Page, spaceId: string | null, sessionKey = 's1', token: string | null = TOKEN) {
  await page.evaluate((next) => { (window as unknown as { spaceHarness: SpaceHarness }).spaceHarness.setContext(next); },
    spaceId === null ? null : { principalKey: 'p1', sessionKey, spaceId, token });
}

test('reads the Space over CORS, isolates drafts and purges on logout', async ({ page, context }) => {
  replies[pathOf(SPACE_A)] = space(SPACE_A, 'Space sintético A');
  replies[pathOf(SPACE_B)] = space(SPACE_B, 'Space sintético B');
  await open(page);
  expect(seen).toEqual([]);
  await setContext(page, SPACE_A, 's0', null);
  await expect(page.getByRole('region', { name: 'Você não está autenticado' })).toBeVisible();
  expect(seen).toEqual([]);

  await setContext(page, SPACE_A);
  const limit = page.getByLabel('Limite', { exact: true });
  await expect(limit).toHaveValue('150,00');
  expect(seen).toEqual([{ method: 'GET', path: pathOf(SPACE_A), authorization: `Bearer ${TOKEN}`, cookie: undefined }]);
  await limit.fill('99');
  await setContext(page, SPACE_B);
  await expect(limit).toHaveValue('150,00');

  expect(page.url()).not.toContain(TOKEN);
  expect(await page.content()).not.toContain(TOKEN);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
  expect(await context.cookies()).toEqual([]);
  await setContext(page, null);
  await expect(page.getByRole('region', { name: 'Você não está autenticado' })).toBeVisible();
  await expect(limit).toHaveCount(0);
  expect(seen).toHaveLength(2);
});

for (const [status, title] of [
  [401, 'Você não está autenticado'], [404, 'Acesso não autorizado'], [400, 'Não foi possível verificar a sessão'], [503, 'Não foi possível verificar a sessão'],
] as const) {
  test(`shows a fixed message for ${String(status)} and does not retry`, async ({ page }) => {
    replies[pathOf(SPACE_A)] = problem(status);
    await open(page);
    await setContext(page, SPACE_A);
    await expect.poll(() => seen.length).toBe(1);
    await expect(page.getByRole('region', { name: title })).toBeVisible();
    await expect(page.getByText('server detail')).toHaveCount(0);
    expect(seen).toHaveLength(1);
  });
}

test('does not follow a redirect, so the token never reaches another path', async ({ page }) => {
  replies[pathOf(SPACE_A)] = (response) => { response.writeHead(307, { Location: pathOf(SPACE_B) }).end(); };
  replies[pathOf(SPACE_B)] = space(SPACE_A, 'Destino do redirect');
  await open(page);
  await setContext(page, SPACE_A);
  await expect(page.getByRole('region', { name: 'Não foi possível verificar a sessão' })).toBeVisible();
  expect(seen.map(({ path }) => path)).toEqual([pathOf(SPACE_A)]);
});

test('closes the previous request when the Space changes', async ({ page }) => {
  let closed = false;
  replies[pathOf(SPACE_A)] = (response) => { response.on('close', () => { closed = true; }); };
  replies[pathOf(SPACE_B)] = space(SPACE_B, 'Space sintético B');
  await open(page);
  await setContext(page, SPACE_A);
  await expect.poll(() => seen.length).toBe(1);
  await expect(page.getByRole('region', { name: 'Autorização pendente' })).toBeVisible();
  await setContext(page, SPACE_B);
  await expect(page.getByLabel('Limite', { exact: true })).toHaveValue('150,00');
  await expect.poll(() => closed).toBe(true);
});
