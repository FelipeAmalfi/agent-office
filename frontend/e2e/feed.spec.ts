import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const demo = (state: string, runs = 'ready') => `http://127.0.0.1:4174/demo.html?estado=${state}&execucoes=${runs}#/feed`;
const main = (page: Page) => page.locator('main');
const cards = (page: Page) => main(page).getByRole('article');
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

function watchEffects(page: Page) {
  const observed: string[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'GET' || ['xhr', 'fetch', 'eventsource', 'ping'].includes(request.resourceType())) observed.push(`${request.method()} ${request.resourceType()}`);
  });
  page.on('websocket', (socket) => {
    // Vite's development-only HMR connection is not a feature effect.
    if (new URL(socket.url()).origin !== 'ws://127.0.0.1:4174') observed.push('websocket');
  });
  page.on('pageerror', () => observed.push('pageerror'));
  return observed;
}

async function expectNoStorage(page: Page) {
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie])).toEqual([0, 0, '']);
  expect(await page.evaluate(async () => (await indexedDB.databases()).length)).toBe(0);
  expect(decodeURIComponent(page.url())).not.toMatch(/demo-run|demo-a|demo-b|Evidência fictícia/);
}

test('AO210 F1 real built Feed has no source or synthetic fixture', async ({ page }) => {
  const observed = watchEffects(page);
  for (const url of ['/#/feed', '/demo.html?estado=authorized&execucoes=ready#/feed']) {
    await page.goto(url);
    await page.reload();
    await expect(main(page).getByRole('heading', { level: 1, name: 'Feed' })).toBeVisible();
    await expect(main(page).getByRole('region', { name: 'Sessão ainda indisponível' })).toBeVisible();
    await expect(cards(page)).toHaveCount(0);
    await expect(page.getByText('Modo demonstração.')).toHaveCount(0);
    expect(await noOverflow(page)).toBe(true);
  }
  const sources = await page.locator('script[src]').evaluateAll((nodes) => nodes.map((node) => (node as HTMLScriptElement).src));
  const scripts = await Promise.all(sources.map(async (src) => (await page.request.get(src)).text()));
  expect(scripts.length).toBeGreaterThan(0);
  expect(scripts.join('\n')).not.toMatch(/Evidência fictícia|demo-run-|Modo demonstração/);
  expect(observed).toEqual([]);
  await expectNoStorage(page);
});

test('AO210 F2/F3 synthetic completed result only, honest status and read-only CTA', async ({ page }, testInfo) => {
  const observed = watchEffects(page);
  await page.goto(demo('authorized'));
  await expect(page.getByText('Modo demonstração.')).toBeVisible();
  await expect(main(page).getByRole('region', { name: 'Resultados de execuções' })).toContainText(/Nenhuma fonte de notícias está conectada/i);
  await expect(cards(page)).toHaveCount(1);
  await expect(cards(page).first()).toContainText('Execução fictícia 1');
  await expect(cards(page).first()).toContainText('Evidência fictícia A de pesquisa');
  await expect(cards(page).first()).toContainText('Evidência fictícia A de análise');
  await expect(main(page).getByText(/Evidência fictícia A parcial|antes da falha|Execução fictícia [2-5]/)).toHaveCount(0);
  await expect(main(page).getByRole('button')).toHaveCount(0);
  expect(await noOverflow(page)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('completed.png'), fullPage: true });
  const cta = main(page).getByRole('link', { name: 'Ver Mission Control' });
  await cta.focus();
  await page.keyboard.press('Enter');
  await expect(main(page).getByRole('heading', { level: 1, name: 'Mission Control' })).toBeFocused();
  await page.goBack();
  await expect(cards(page)).toHaveCount(1);
  await expectNoStorage(page);
  expect(observed).toEqual([]);
});

test('AO210 F4 current scope and access transitions clear all prior result evidence', async ({ page }) => {
  await page.goto(demo('authorized'));
  await expect(cards(page)).toHaveCount(1);
  const state = page.getByRole('combobox', { name: 'Estado' });
  const runs = page.getByRole('combobox', { name: 'Execuções' });
  await state.selectOption('authorized-second');
  await expect(main(page).getByRole('region', { name: 'Nenhum resultado concluído nesta lista' })).toBeVisible();
  await expect(cards(page)).toHaveCount(0);
  await expect(main(page).getByText(/Evidência fictícia A|Evidência fictícia B/)).toHaveCount(0);
  await runs.selectOption('mismatch');
  await expect(main(page).getByRole('region', { name: 'Resultados indisponíveis' })).toBeVisible();
  await expect(cards(page)).toHaveCount(0);
  for (const blocked of ['unavailable', 'unauthenticated', 'authorization-pending', 'authorization-denied', 'error']) {
    await state.selectOption(blocked);
    await expect(cards(page)).toHaveCount(0);
    await expect(main(page).getByRole('link', { name: 'Ver Mission Control' })).toHaveCount(0);
  }
  await state.selectOption('authorized');
  for (const [key, title] of [['empty', 'Nenhuma execução neste Space'], ['error', 'Não foi possível carregar os resultados'], ['unavailable', 'Resultados indisponíveis']] as const) {
    await runs.selectOption(key);
    await expect(main(page).getByRole('region', { name: title })).toBeVisible();
    await expect(cards(page)).toHaveCount(0);
  }
  await runs.selectOption('ready');
  await expect(cards(page)).toHaveCount(1);
  await page.reload();
  await expect(cards(page)).toHaveCount(1);
  expect(await noOverflow(page)).toBe(true);
  await expectNoStorage(page);
});

test('AO210 F5/F6 long synthetic evidence remains text, no overflow or external link', async ({ page }) => {
  const observed = watchEffects(page);
  await page.goto('http://127.0.0.1:4174/e2e/harness/feed.html#/feed');
  await expect(cards(page)).toHaveCount(1);
  await expect(cards(page).first()).toContainText('w'.repeat(120));
  await expect(cards(page).first()).toContainText('x'.repeat(1024));
  await expect(cards(page).first()).toContainText('<img src=x onerror=alert(1)>');
  await expect(main(page).locator('img')).toHaveCount(0);
  await expect(main(page).locator('a[href^="http"]')).toHaveCount(0);
  expect(await noOverflow(page)).toBe(true);
  expect(await main(page).evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await expectNoStorage(page);
  expect(observed).toEqual([]);
});
