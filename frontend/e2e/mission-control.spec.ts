import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const demo = (state: string, runs: string) => `http://127.0.0.1:4174/demo.html?estado=${state}&execucoes=${runs}#/execucoes`;
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const detail = (page: Page) => page.getByRole('region', { name: 'Detalhe da execução' });
const firstRun = (page: Page) => page.getByRole('button', { name: /^Execução fictícia 1/ });

async function capture(page: Page, path: string) {
  await page.evaluate(() => { window.scrollTo(0, 0); });
  await page.screenshot({ path, fullPage: true });
}

/** Records anything beyond loading the page itself: writes, XHR/fetch and streams. */
function watchRequests(page: Page) {
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'GET' || ['xhr', 'fetch', 'eventsource'].includes(request.resourceType())) {
      requests.push(`${request.method()} ${request.resourceType()}`);
    }
  });
  return requests;
}

async function expectNoBrowserState(page: Page) {
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie])).toEqual([0, 0, '']);
  expect(decodeURIComponent(page.url())).not.toMatch(/demo-run|demo-a|demo-b|fictícia/);
}

test('production build keeps Mission Control unavailable and ships no fixture', async ({ page }) => {
  const requests = watchRequests(page);
  for (const url of ['/#/execucoes', '/demo.html?estado=authorized&execucoes=ready#/execucoes']) {
    await page.goto(url);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Mission Control' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Sessão ainda indisponível' })).toBeVisible();
    await expect(page.getByText(/fictícia/)).toHaveCount(0);
    expect(await noOverflow(page)).toBe(true);
  }
  const sources = await page.locator('script[src]').evaluateAll((nodes) => nodes.map((node) => (node as HTMLScriptElement).src));
  const scripts = await Promise.all(sources.map(async (src) => (await page.request.get(src)).text()));
  expect(scripts.length).toBeGreaterThan(0);
  expect(scripts.join('\n')).not.toMatch(/Evidência fictícia|demo-run-|Modo demonstração/);
  expect(requests).toEqual([]);
  await expectNoBrowserState(page);
});

for (const [runs, title] of [
  ['unavailable', 'Execuções indisponíveis'],
  ['empty', 'Nenhuma execução neste Space'],
  ['error', 'Não foi possível carregar as execuções'],
  ['mismatch', 'Execuções indisponíveis'],
] as const) {
  test(`demo shows runs state ${runs} without run data`, async ({ page }, testInfo) => {
    await page.goto(demo('authorized', runs));
    await expect(page.getByRole('region', { name: title })).toBeVisible();
    await expect(page.getByRole('button')).toHaveCount(0);
    await expect(page.getByText(/Execução fictícia/)).toHaveCount(0);
    expect(await noOverflow(page)).toBe(true);
    await capture(page, testInfo.outputPath(`${runs}.png`));
  });
}

test('runs are selected by keyboard, stay out of the URL and are cleared by a reload', async ({ page }, testInfo) => {
  const requests = watchRequests(page);

  await test.step('Given an authorized Space with runs and none selected', async () => {
    await page.goto(demo('authorized', 'ready'));
    await expect(detail(page)).toContainText('Nenhuma execução selecionada');
    await capture(page, testInfo.outputPath('list.png'));
  });

  await test.step('When Enter is pressed on a run, then its evidence appears and focus stays', async () => {
    await firstRun(page).focus();
    await page.keyboard.press('Enter');
    await expect(detail(page)).toContainText('Evidência fictícia A de análise');
    await expect(firstRun(page)).toBeFocused();
    await expect(firstRun(page)).toHaveAttribute('aria-pressed', 'true');
    expect(await noOverflow(page)).toBe(true);
    await capture(page, testInfo.outputPath('detail.png'));
  });

  await test.step('When Space is pressed on the next run, then only its evidence remains', async () => {
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: /^Execução fictícia 2/ })).toBeFocused();
    await page.keyboard.press('Space');
    await expect(detail(page)).toContainText('Evidência fictícia A parcial');
    await expect(detail(page)).not.toContainText('Evidência fictícia A de análise');
    await expectNoBrowserState(page);
  });

  await test.step('When the page reloads, then no selection or evidence survives', async () => {
    await page.reload();
    await expect(detail(page)).toContainText('Nenhuma execução selecionada');
    await expect(page.getByText(/Evidência fictícia/)).toHaveCount(0);
    expect(requests).toEqual([]);
  });
});

test('switching Space or losing access removes evidence of an identical run', async ({ page }) => {
  await test.step('Given a run selected in Space A', async () => {
    await page.goto(demo('authorized', 'ready'));
    await firstRun(page).click();
    await expect(detail(page)).toContainText('Evidência fictícia A de pesquisa');
  });

  await test.step('When Space B opens with the same name and run key, then nothing of A remains', async () => {
    await page.getByLabel('Estado').selectOption('authorized-second');
    await expect(detail(page)).toContainText('Nenhuma execução selecionada');
    await expect(page.getByText(/Evidência fictícia A/)).toHaveCount(0);
    await firstRun(page).click();
    await expect(detail(page)).toContainText('Evidência fictícia B de pesquisa');
  });

  for (const state of ['authorization-denied', 'authorization-pending', 'unauthenticated', 'error', 'unavailable']) {
    await test.step(`When the session becomes ${state}, then runs disappear and the selection is not restored`, async () => {
      await page.getByLabel('Estado').selectOption(state);
      await expect(page.getByText(/fictícia/)).toHaveCount(0);
      await page.getByLabel('Estado').selectOption('authorized');
      await expect(detail(page)).toContainText('Nenhuma execução selecionada');
      await firstRun(page).click();
      await expect(detail(page)).toContainText('Evidência fictícia A de pesquisa');
    });
  }

  await test.step('When reading runs fails, then evidence disappears and the selection is not restored', async () => {
    const runs = page.getByRole('combobox', { name: 'Execuções' });
    await runs.selectOption('error');
    await expect(page.getByText(/Evidência fictícia/)).toHaveCount(0);
    await runs.selectOption('ready');
    await expect(detail(page)).toContainText('Nenhuma execução selecionada');
  });
});
