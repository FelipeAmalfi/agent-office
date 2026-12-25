import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const demo = (state: string, route: string) => `http://127.0.0.1:4174/demo.html?estado=${state}#${route}`;
async function capture(page: Page, path: string) {
  await page.evaluate(() => { window.scrollTo(0, 0); });
  await page.screenshot({ path, fullPage: true });
}
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test('production build reports an unavailable session and ships no demo', async ({ page }) => {
  for (const route of ['sessao', 'orcamento']) {
    await page.goto(`/#/${route}`);
    await expect(page.getByRole('region', { name: 'Sessão ainda indisponível' })).toBeVisible();
    await expect(page.getByRole('textbox')).toHaveCount(0);
    expect(await noOverflow(page)).toBe(true);
  }
  await page.goto('/demo.html?estado=authorized#/sessao');
  await expect(page.getByRole('region', { name: 'Sessão ainda indisponível' })).toBeVisible();
  await expect(page.getByText('Modo demonstração.')).toHaveCount(0);
  await expect(page.getByText(/fictício/)).toHaveCount(0);
});

for (const [state, title] of [
  ['unauthenticated', 'Você não está autenticado'],
  ['authorization-pending', 'Autorização pendente'],
  ['authorization-denied', 'Acesso não autorizado'],
  ['error', 'Não foi possível verificar a sessão'],
] as const) {
  test(`demo labels synthetic state ${state}`, async ({ page }, testInfo) => {
    await page.goto(demo(state, '/sessao'));
    await expect(page.getByText('Modo demonstração.')).toBeVisible();
    await expect(page.getByRole('region', { name: title })).toBeVisible();
    expect(await noOverflow(page)).toBe(true);
    await capture(page, testInfo.outputPath(`${state}.png`));
  });
}

test('demo budget draft works by keyboard and disappears when access is denied', async ({ page }, testInfo) => {
  await page.goto(demo('authorized', '/sessao'));
  await expect(page.getByRole('region', { name: 'Space fictício de demonstração' })).toBeVisible();
  await capture(page, testInfo.outputPath('space.png'));
  await page.getByRole('link', { name: 'Ver orçamento' }).click();
  await page.getByLabel('Moeda').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Limite', { exact: true })).toBeFocused();
  await page.getByLabel('Limite', { exact: true }).fill('10.50');
  await expect(page.getByText(/vírgula para os centavos/)).toBeVisible();
  await capture(page, testInfo.outputPath('budget-invalid.png'));
  await page.getByLabel('Limite', { exact: true }).fill('1.250,50');
  await expect(page.getByText(/Limite do rascunho: R\$\s1\.250,50/)).toBeVisible();
  expect(await noOverflow(page)).toBe(true);
  await capture(page, testInfo.outputPath('budget.png'));
  await page.getByLabel('Estado').selectOption('authorization-denied');
  await expect(page.getByLabel('Limite', { exact: true })).toHaveCount(0);
  await expect(page).toHaveURL(/estado=authorization-denied#\/orcamento$/);
});


test('demo switches identical authorized Spaces without carrying a local budget draft', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => {
    if (!['GET', 'HEAD'].includes(request.method()) || ['xhr', 'fetch'].includes(request.resourceType())) {
      requests.push(request.method());
    }
  });
  await page.goto(demo('authorized', '/orcamento'));
  await page.getByLabel('Limite', { exact: true }).fill('99');
  await page.getByLabel('Moeda').selectOption('USD');
  await page.getByLabel('Estado').selectOption('authorized-second');
  await expect(page.getByLabel('Limite', { exact: true })).toHaveValue('150,00');
  await expect(page.getByLabel('Moeda')).toHaveValue('BRL');
  await page.getByLabel('Limite', { exact: true }).fill('11');
  await page.getByLabel('Estado').selectOption('authorized');
  await expect(page.getByLabel('Limite', { exact: true })).toHaveValue('150,00');
  await expect(page.getByLabel('Moeda')).toHaveValue('BRL');
  await expect(page.getByRole('button')).toHaveCount(0);
  expect(requests).toEqual([]);
});
