import { readFileSync, lstatSync } from 'node:fs';
import { createServer } from 'node:http';
import { expect, test } from '@playwright/test';
import type { Page, BrowserContext } from '@playwright/test';
import type { SpaceHarness } from '../../e2e/harness/space-session';

const A = '33333333-3333-4333-8333-333333333333';
const B = '44444444-4444-4444-8444-444444444444';
const UNKNOWN = '55555555-5555-4555-8555-555555555555';
const ALLOWED = 'http://127.0.0.1:4174';
interface Fixture {
  readonly api: string;
  readonly tokens: Record<'alice' | 'rotated' | 'bob' | 'inactive' | 'expired', string>;
}
function readFixture(): Fixture {
  const file = process.env.AO_BROWSER_FIXTURE;
  if (!file) throw new Error('Browser fixture path missing');
  const stat = lstatSync(file);
  if (!stat.isFile() || (stat.mode & 0o777) !== 0o600) throw new Error('Browser fixture is not private');
  const value = JSON.parse(readFileSync(file, 'utf8')) as Fixture;
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(value.api)) throw new Error('Invalid fixture API origin');
  return value;
}
const fixture = readFixture();
const path = (id: string) => `${fixture.api}/api/v1/spaces/${id}`;
const unauthenticated = (page: Page) => page.getByRole('region', { name: 'Você não está autenticado' });
const limit = (page: Page) => page.getByLabel('Limite', { exact: true });
type Next = Parameters<SpaceHarness['setContext']>[0];

async function open(page: Page, origin = ALLOWED) {
  await page.goto(`${origin}/e2e/harness/space-session.html#/orcamento`);
  await page.waitForFunction(() => 'spaceHarness' in window);
}
async function start(page: Page) {
  await open(page);
  await page.evaluate((api) => { (window as unknown as { spaceHarness: SpaceHarness }).spaceHarness.start(api); }, fixture.api);
  await expect(unauthenticated(page)).toBeVisible();
}
async function setContext(page: Page, spaceId: string, sessionKey: string, token: string | null, principalKey = 'alice') {
  const next: Next = { spaceId, sessionKey, token, principalKey };
  await page.evaluate((value) => { (window as unknown as { spaceHarness: SpaceHarness }).spaceHarness.setContext(value); }, next);
}
function observeSpaceRequests(page: Page) {
  const paths: string[] = [];
  page.on('request', (req) => {
    if (req.method() === 'GET' && req.url().startsWith(`${fixture.api}/api/v1/spaces/`)) paths.push(new URL(req.url()).pathname);
  });
  return paths;
}

async function raw(page: Page, id: string, token: string | null, expected: unknown) {
  // Return only fixed status/header values and a boolean comparison. No raw body or credential in assertions.
  return page.evaluate(async ({ url, token, expected }) => {
    const response = await fetch(url, {
      headers: token === null ? {} : { Authorization: `Bearer ${token}` },
      credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
    });
    const challenge = response.headers.get('WWW-Authenticate');
    const cache = response.headers.get('Cache-Control');
    const media = response.headers.get('Content-Type');
    const body = await response.json() as unknown;
    function same(a: unknown, b: unknown): boolean {
      if (a === b) return true;
      if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) || Array.isArray(b)) return false;
      const left = a as Record<string, unknown>;
      const right = b as Record<string, unknown>;
      return Object.keys(left).length === Object.keys(right).length && Object.keys(right).every((key) => Object.hasOwn(left, key) && same(left[key], right[key]));
    }
    return {
      status: response.status, challenge: challenge === null || challenge === 'Bearer' ? challenge : 'unexpected',
      noStore: cache === 'no-store', problem: media === 'application/problem+json',
      exactBody: same(body, expected),
    };
  }, { url: path(id), token, expected });
}
const authProblem = { type: 'about:blank', title: 'Authentication required', status: 401, code: 'AUTHENTICATION_REQUIRED' };
const missingProblem = { type: 'about:blank', title: 'Space unavailable', status: 404, code: 'SPACE_NOT_FOUND' };
const aDTO = { id: A, displayName: 'Space A', budget: { currency: 'BRL', limitMinor: 15000 } };
const bDTO = { id: B, displayName: 'Space B', budget: { currency: 'USD', limitMinor: 27550 } };

async function noBrowserRetention(page: Page, context: BrowserContext) {
  const values = Object.values(fixture.tokens);
  const safe = await page.evaluate((tokens) => localStorage.length === 0 && sessionStorage.length === 0
    && tokens.every((value) => !document.documentElement.outerHTML.includes(value) && !location.href.includes(value)), values);
  expect(safe).toBe(true);
  expect((await context.cookies()).length).toBe(0);
}

test('signed expired JWT: approved browser can read exact WWW-Authenticate challenge', async ({ page }) => {
  await open(page);
  const expired = await raw(page, A, fixture.tokens.expired, authProblem);
  expect(expired.status).toBe(401);
  expect(expired.noStore && expired.problem && expired.exactBody).toBe(true);
  // RED at this line on unmodified backend: Fetch hides the non-safelisted response header.
  expect(expired.challenge).toBe('Bearer');
  for (const token of [null, fixture.tokens.inactive]) {
    const response = await raw(page, A, token, authProblem);
    expect(response).toEqual(expired);
  }
});

test('authorized Space budget, isolation, no token, and 404 does not poison session', async ({ page, context }) => {
  const seen = observeSpaceRequests(page);
  await start(page);
  await setContext(page, A, 'signed-out', null);
  await expect(unauthenticated(page)).toBeVisible();
  expect(seen.length).toBe(0);
  const alice = fixture.tokens.alice;
  await setContext(page, A, 's1', alice);
  await expect(limit(page)).toHaveValue('150,00');
  await page.evaluate(() => { location.hash = '/sessao'; });
  await expect(page.getByRole('region', { name: 'Space A' })).toBeVisible();
  await page.evaluate(() => { location.hash = '/orcamento'; });
  await expect(limit(page)).toHaveValue('150,00');
  const rawA = await raw(page, A, alice, aDTO);
  expect(rawA.status === 200 && rawA.exactBody && rawA.noStore).toBe(true);
  await setContext(page, B, 's1', alice);
  await expect(page.getByRole('region', { name: 'Acesso não autorizado' })).toBeVisible();
  await expect(limit(page)).toHaveCount(0);
  const cross = await raw(page, B, alice, missingProblem);
  const absent = await raw(page, UNKNOWN, alice, missingProblem);
  expect(cross).toEqual({ status: 404, challenge: null, noStore: true, problem: true, exactBody: true });
  expect(absent).toEqual(cross);
  await setContext(page, A, 's1', alice);
  await expect(limit(page)).toHaveValue('150,00');
  await limit(page).fill('99');
  const count = seen.length;
  await setContext(page, A, 's1', null);
  await expect(unauthenticated(page)).toBeVisible();
  await expect(limit(page)).toHaveCount(0);
  expect(seen.length).toBe(count);
  await setContext(page, B, 'bob-s1', fixture.tokens.bob, 'bob');
  await expect(limit(page)).toHaveValue('275,50');
  await expect(page.getByLabel('Moeda')).toHaveValue('USD');
  const rawB = await raw(page, B, fixture.tokens.bob, bDTO);
  expect(rawB.status === 200 && rawB.exactBody && rawB.noStore).toBe(true);
  await setContext(page, A, 'bob-s1', fixture.tokens.bob, 'bob');
  await expect(page.getByRole('region', { name: 'Acesso não autorizado' })).toBeVisible();
  await expect(limit(page)).toHaveCount(0);
  await noBrowserRetention(page, context);
});

test('expired session purges draft and latches across Space, rotation and remount', async ({ page, context }) => {
  const seen = observeSpaceRequests(page);
  await start(page);
  await setContext(page, A, 's0', fixture.tokens.alice);
  await expect(limit(page)).toHaveValue('150,00');
  await limit(page).fill('99');
  await setContext(page, A, 's1', fixture.tokens.expired);
  await expect(unauthenticated(page)).toBeVisible();
  await expect(limit(page)).toHaveCount(0);
  const count = seen.length;
  expect(count).toBe(2);
  await setContext(page, B, 's1', fixture.tokens.rotated);
  await setContext(page, A, 's1', fixture.tokens.alice);
  await page.evaluate(() => { (window as unknown as { spaceHarness: SpaceHarness }).spaceHarness.remount(); });
  await expect(unauthenticated(page)).toBeVisible();
  expect(seen.length).toBe(count);
  await setContext(page, A, 's2', fixture.tokens.rotated);
  await expect(limit(page)).toHaveValue('150,00');
  expect(seen.length).toBe(count + 1);
  await noBrowserRetention(page, context);
});

test('another actual browser origin cannot read protected response', async ({ page }) => {
  // Distinct real loopback origin, no second Vite cache or existing service.
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<!doctype html><title>Untrusted synthetic origin</title>');
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  try {
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('No untrusted origin');
    await page.goto(`http://127.0.0.1:${String(address.port)}`);
    const denied = await page.evaluate(async ({ url, token }) => {
      try {
        await fetch(url, { headers: { Authorization: `Bearer ${token}` }, credentials: 'omit', redirect: 'error' });
        return false;
      } catch { return true; }
    }, { url: path(A), token: fixture.tokens.alice });
    expect(denied).toBe(true);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => {
      server.close((error) => { if (error) reject(error); else resolve(); });
    });
  }
});
