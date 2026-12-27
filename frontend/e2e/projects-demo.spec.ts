import { expect, test } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';

const origin = 'http://127.0.0.1:4174';
const url = origin + '/demo.html?vista=projetos';
const heading = 'Projetos · demonstração';
const horizon = 'Projeto Horizonte (exemplo)';
const farol = 'Projeto Farol (exemplo)';

test('AO039 local project catalogue selection, responsive theme and isolation', async ({ page }) => {
  const unexpected: string[] = [];
  const errors: string[] = [];
  page.on('request', request => {
    const destination = new URL(request.url());
    if (destination.origin !== origin || request.method() !== 'GET' ||
      ['xhr', 'fetch', 'eventsource', 'ping'].includes(request.resourceType()) ||
      destination.pathname.startsWith('/api/')) unexpected.push(request.resourceType());
  });
  page.on('websocket', socket => {
    if (new URL(socket.url()).host !== new URL(origin).host) unexpected.push('websocket');
  });
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(url);
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  await expect(page.getByText('Prévia local — projetos fictícios; sem acesso real.')).toBeVisible();
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie])).toEqual([0, 0, '']);
  const first = page.getByRole('button', { name: `Selecionar ${horizon} — projeto 1 de 2` });
  const second = page.getByRole('button', { name: `Selecionar ${farol} — projeto 2 de 2` });
  const detail = page.getByRole('region', { name: 'Detalhe do projeto fictício' });
  const scenario = page.getByRole('combobox', { name: 'Cenário da prévia' });
  const theme = page.getByRole('combobox', { name: 'Tema da prévia' });
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await expect(first).toContainText('Selecionado');
  await first.focus();
  await page.keyboard.press('Tab');
  await expect(second).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(second).toHaveAttribute('aria-pressed', 'true');
  await expect(first).toHaveAttribute('aria-pressed', 'false');
  await expect(detail.getByText('Inventário de exemplo')).toBeVisible();
  await expect(detail.getByText('15/01/2027')).toBeVisible();
  await expect(detail.getByText('Revisar glossário')).toHaveCount(0);
  await scenario.selectOption('duplicates');
  const duplicate = page.getByRole('button', { name: `Selecionar ${horizon} — projeto 2 de 2` });
  await duplicate.click();
  await expect(duplicate).toHaveAttribute('aria-pressed', 'true');
  await expect(detail.getByRole('list').getByText('Revisar glossário')).toBeVisible();
  await expect(detail.getByRole('list').getByText('Rascunho')).toBeVisible();
  await expect(detail.getByRole('list').getByText('02/02/2027')).toBeVisible();
  await expect(detail.getByRole('list').getByText('Não informado')).toHaveCount(0);
  await expect(detail.getByText('Classificar acervos fictícios por categoria.')).toBeVisible();
  await expect(detail.getByText('Categorias ilustrativas de outro acervo.')).toBeVisible();
  await expect(detail.getByText('Organizar os termos da biblioteca fictícia.')).toHaveCount(0);
  await expect(detail.getByText('Glossário e classificação ilustrativos.')).toHaveCount(0);
  await scenario.selectOption('no-milestones');
  await expect(detail.getByText('Nenhum marco informado')).toBeVisible();
  await expect(detail.getByText('Não informado')).toBeVisible();
  await expect(detail.getByRole('list')).toHaveCount(0);
  for (const [value, label] of [
    ['loading', 'Carregando prévia local'],
    ['empty', 'Nenhum projeto fictício'],
    ['unavailable', 'Prévia indisponível'],
  ]) {
    await scenario.selectOption(value);
    if (value === 'loading') await expect(page.getByRole('status')).toHaveText(label);
    else if (value === 'unavailable') await expect(page.getByRole('alert')).toHaveText(label);
    else await expect(page.getByRole('heading', { name: label })).toBeVisible();
    await expect(detail).toHaveCount(0);
    await expect(page.getByText(horizon, { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button')).toHaveCount(0);
  }
  await scenario.selectOption('populated');
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  for (const mode of ['light', 'dark']) {
    await theme.selectOption(mode);
    await expect(page.locator('.ao-ui')).toHaveAttribute('data-ao-theme', mode);
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const catalogueBox = await page.getByRole('region', { name: 'Catálogo de projetos' }).boundingBox();
      const detailBox = await detail.boundingBox();
      if (!catalogueBox || !detailBox) throw new Error('Missing project panels');
      if (width === 390) expect(detailBox.y).toBeGreaterThanOrEqual(catalogueBox.y + catalogueBox.height);
      else expect(detailBox.x).toBeGreaterThanOrEqual(catalogueBox.x + catalogueBox.width);
    }
  }
  await second.click();
  expect(page.url()).toBe(url);
  await page.reload();
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.ao-ui')).toHaveAttribute('data-ao-theme', 'light');
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie])).toEqual([0, 0, '']);
  expect(page.url()).toBe(url);
  expect(unexpected).toEqual([]);
  expect(errors).toEqual([]);
});

test('AO039 production excludes invented project catalogue and keeps existing views', async ({ page }) => {
  expect(readdirSync('dist')).not.toContain('demo.html');
  const assets = readdirSync('dist/assets').filter(file => file.endsWith('.js'));
  expect(assets.length).toBeGreaterThan(0);
  for (const asset of assets) expect(readFileSync('dist/assets/' + asset, 'utf8')).not.toContain(horizon);
  await page.goto('/?vista=projetos#/projetos');
  await expect(page.getByText(horizon)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Projetos em preparação' })).toBeVisible();
  await expect(page.getByRole('heading', { name: heading })).toHaveCount(0);
  for (const search of ['', '?vista=Projetos', '?vista=projetos&vista=projetos', '?vista=whiteboard&vista=projetos']) {
    await page.goto(origin + '/demo.html' + search + '#/projetos');
    await expect(page.getByRole('combobox', { name: 'Estado', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: heading })).toHaveCount(0);
  }
  await page.goto(origin + '/demo.html?vista=whiteboard');
  await expect(page.getByRole('heading', { name: 'Whiteboard · Projeto Atlas fictício' })).toBeVisible();
  await page.goto(origin + '/demo.html?vista=conhecimento');
  await expect(page.getByRole('heading', { name: 'Conhecimento · demonstração' })).toBeVisible();
});
