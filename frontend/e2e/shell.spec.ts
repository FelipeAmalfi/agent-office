import { expect, test } from '@playwright/test';

test('loads the built app, navigates and reloads a deep link', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Mesa de prioridades' })).toBeVisible();
  await expect(page.getByText('Modo local')).toBeVisible();
  await expect(page.getByText('Nenhuma prioridade carregada')).toBeVisible();
  await page.getByRole('link', { name: 'Escritório', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Chat' })).toBeFocused();
  await page.getByRole('link', { name: 'Agentes', exact: true }).click();
  await expect(page).toHaveURL(/#\/agentes$/);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Agentes' })).toBeVisible();
  await expect(page.getByText('Agentes em preparação')).toBeVisible();
  await page.goto('/#/Agentes/');
  await expect(page.getByRole('heading', { level: 1, name: 'Agentes' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Agentes', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page).toHaveTitle('Agentes | Agent Office');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});
