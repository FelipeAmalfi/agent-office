import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const demo = (state: string, runs = 'unavailable') => `http://127.0.0.1:4174/demo.html?estado=${state}&execucoes=${runs}#/chat`;
const draft = (page: Page) => page.getByRole('textbox', { name: 'Texto do rascunho' });
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

async function capture(page: Page, path: string) {
  await page.evaluate(() => { window.scrollTo(0, 0); });
  await page.screenshot({ path, fullPage: true });
}

/** Records writes, XHR/fetch, streams and beacons; loading the page itself is allowed. */
function watchRequests(page: Page) {
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'GET' || ['xhr', 'fetch', 'eventsource', 'ping'].includes(request.resourceType())) {
      requests.push(`${request.method()} ${request.resourceType()}`);
    }
  });
  return requests;
}

async function expectNoTrace(page: Page, text: string) {
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie])).toEqual([0, 0, '']);
  expect(await page.evaluate(async () => (await indexedDB.databases()).length)).toBe(0);
  expect(decodeURIComponent(page.url())).not.toContain(text);
  expect(await page.evaluate(() => JSON.stringify(history.state))).not.toContain(text);
}

test('AO-209 production Chat is a local scratch that a reload discards', async ({ page }, testInfo) => {
  const requests = watchRequests(page);
  const messages: string[] = [];
  page.on('console', (message) => messages.push(message.text()));

  await test.step('Given the built app without a session source', async () => {
    await page.goto('/#/chat');
    await expect(page.getByRole('region', { name: 'Rascunho local' })).toContainText(/sem login/i);
    await expect(page.getByRole('region', { name: 'Contexto do Space' })).toHaveCount(0);
    await expect(page.getByText('Modo demonstração.')).toHaveCount(0);
  });

  await test.step('When text is typed with Enter, then a newline is inserted and nothing is sent', async () => {
    await draft(page).focus();
    await page.keyboard.type('canario');
    await page.keyboard.press('Enter');
    await page.keyboard.type('linha');
    await expect(draft(page)).toHaveValue('canario\nlinha');
    const counter = page.getByRole('region', { name: 'Rascunho local' }).getByRole('status');
    await expect(counter).toHaveText('13 de 2.000 caracteres');
    await expect(counter).toHaveAttribute('aria-live', 'polite');
    await expect(counter).toHaveAttribute('aria-atomic', 'true');
    await expect(page.getByText('Rascunhe localmente e consulte o contexto do Space, sem enviar mensagens.')).toBeVisible();
    await expect(page.locator('main').getByRole('button')).toHaveCount(1);
    expect(await noOverflow(page)).toBe(true);
    await capture(page, testInfo.outputPath('scratch.png'));
    await expectNoTrace(page, 'canario');
  });

  await test.step('When the page reloads, then the draft is gone', async () => {
    await page.reload();
    await expect(draft(page)).toHaveValue('');
    expect(requests).toEqual([]);
    expect(messages).toEqual([]);
  });
});

test('AO-209 draft is limited, cleared and navigated by keyboard', async ({ page }, testInfo) => {
  const requests = watchRequests(page);
  await page.goto(demo('authorized', 'ready'));
  await expect(page.getByText('Modo demonstração.')).toBeVisible();

  await test.step('Given exactly 2000 astral code points, when one more is typed, then it is refused', async () => {
    await draft(page).fill('😀'.repeat(2000));
    await expect(page.getByText('2.000 de 2.000 caracteres')).toBeVisible();
    await draft(page).press('End');
    await page.keyboard.type('x');
    await expect(page.getByRole('alert')).toContainText('Limite de 2.000 caracteres; alteração não aplicada.');
    await expect(draft(page)).toHaveAttribute('aria-invalid', 'true');
    await expect(draft(page)).toHaveValue('😀'.repeat(2000));
    expect(await noOverflow(page)).toBe(true);
    await capture(page, testInfo.outputPath('refused.png'));
  });

  await test.step('When Tab reaches Clear and Space presses it, then the field is empty and focused', async () => {
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Limpar rascunho' })).toBeFocused();
    await page.keyboard.press('Space');
    await expect(draft(page)).toHaveValue('');
    await expect(draft(page)).toBeFocused();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(draft(page)).not.toHaveAttribute('aria-invalid', 'true');
  });

  await test.step('When an unbroken text and markup are typed, then the layout holds and markup stays text', async () => {
    await draft(page).fill(`<img src=x onerror=alert(1)>${'w'.repeat(400)}`);
    await expect(page.locator('main img')).toHaveCount(0);
    expect(await noOverflow(page)).toBe(true);
  });

  await test.step('When Mission Control is followed, then the draft is not in the address and does not return', async () => {
    await draft(page).fill('canario');
    await expect(page.getByRole('region', { name: 'Contexto do Space' })).toContainText('As execuções exibidas já existem e não estão ligadas a este rascunho.');
    await capture(page, testInfo.outputPath('context.png'));
    await page.getByRole('region', { name: 'Contexto do Space' }).getByRole('link').press('Enter');
    await expect(page).toHaveURL(/#\/execucoes$/);
    await expectNoTrace(page, 'canario');
    await page.goBack();
    await expect(draft(page)).toHaveValue('');
    expect(requests).toEqual([]);
  });
});

test('AO-209 changing Space or losing access discards the draft', async ({ page }) => {
  await page.goto(demo('authorized', 'ready'));
  const state = page.getByLabel('Estado');
  await draft(page).fill('somente A');
  await state.selectOption('authorized-second');
  await expect(draft(page)).toHaveValue('');
  for (const kind of ['authorization-denied', 'authorization-pending', 'unauthenticated', 'error']) {
    await test.step(`When the session becomes ${kind}, then only the notice remains`, async () => {
      await draft(page).fill('somente B');
      await state.selectOption(kind);
      await expect(page.locator('main').getByRole('region')).toHaveCount(1);
      await expect(page.getByRole('textbox')).toHaveCount(0);
      await expect(page.locator('main').getByRole('button')).toHaveCount(0);
      await state.selectOption('authorized-second');
      await expect(draft(page)).toHaveValue('');
    });
  }
});

for (const [runs, message] of [
  ['unavailable', 'Execuções indisponíveis'],
  ['empty', 'Nenhuma execução neste Space'],
  ['error', 'Não foi possível carregar as execuções'],
  ['mismatch', 'Execuções indisponíveis'],
] as const) {
  test(`AO-209 context reports runs ${runs} without counts`, async ({ page }) => {
    await page.goto(demo('authorized', runs));
    const context = page.getByRole('region', { name: 'Contexto do Space' });
    await expect(context).toContainText(message);
    await expect(context.getByRole('definition')).toHaveCount(0);
    expect(await noOverflow(page)).toBe(true);
  });
}
