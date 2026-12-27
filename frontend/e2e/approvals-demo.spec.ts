import { expect, test } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';

const origin = 'http://127.0.0.1:4174';
const url = origin + '/demo.html?vista=aprovacoes';
const heading = 'Aprovações · demonstração';
const aurora = 'Solicitação Aurora (exemplo)';
const brisa = 'Solicitação Brisa (exemplo)';
const banner = 'Prévia local — solicitações fictícias; sem decisão, autorização ou ação real.';

test('AO041 local fictional request catalogue selection, responsive theme and isolation', async ({ page }) => {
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
  await expect(page.getByText(banner)).toBeVisible();
  await expect(page.getByText('Somente leitura', { exact: true })).toBeVisible();
  await expect(page.getByText('Nenhuma decisão pode ser registrada nesta prévia.')).toBeVisible();
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie])).toEqual([0, 0, '']);
  const first = page.getByRole('button', { name: `Selecionar ${aurora} — solicitação 1 de 2` });
  const second = page.getByRole('button', { name: `Selecionar ${brisa} — solicitação 2 de 2` });
  const detail = page.getByRole('region', { name: 'Detalhe da solicitação fictícia' });
  const catalogue = page.getByRole('region', { name: 'Solicitações fictícias' });
  const scenario = page.getByRole('combobox', { name: 'Cenário da prévia' });
  const theme = page.getByRole('combobox', { name: 'Tema da prévia' });
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await expect(first).toContainText('Selecionado');
  await expect(page.getByRole('button')).toHaveCount(2);
  await expect(page.getByRole('link')).toHaveCount(0);
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await first.focus();
  await page.keyboard.press('Tab');
  await expect(second).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(second).toHaveAttribute('aria-pressed', 'true');
  await expect(first).toHaveAttribute('aria-pressed', 'false');
  await expect(detail.getByText('Conferência de categorias inventadas.')).toBeVisible();
  await expect(detail.getByText('Não informado')).toBeVisible();
  await expect(detail.getByText('Revisão de um índice inventado.')).toHaveCount(0);
  await scenario.selectOption('duplicates');
  await expect(catalogue.getByText('Em revisão textual', { exact: true })).toHaveCount(2);
  await expect(catalogue.getByText('Exemplo de registro documental.', { exact: true })).toHaveCount(2);
  const duplicate = page.getByRole('button', { name: `Selecionar ${aurora} — solicitação 2 de 2` });
  await duplicate.click();
  await expect(duplicate).toHaveAttribute('aria-pressed', 'true');
  await expect(first).toHaveAttribute('aria-pressed', 'false');
  await expect(detail.getByText('Catalogação de verbetes fictícios.')).toBeVisible();
  await expect(detail.getByText('Nota de outro acervo inventado.')).toBeVisible();
  await expect(detail.getByText('Revisão 2 (exemplo)')).toBeVisible();
  await expect(detail.getByText('Revisão 1 (exemplo)')).toHaveCount(0);
  await expect(detail.getByText('Nota de uma biblioteca fictícia.')).toHaveCount(0);
  for (const [value, label] of [
    ['loading', 'Carregando prévia local'],
    ['empty', 'Nenhuma solicitação fictícia'],
    ['unavailable', 'Prévia indisponível'],
  ]) {
    await scenario.selectOption(value);
    if (value === 'loading') await expect(page.getByRole('status')).toHaveText(label);
    else if (value === 'unavailable') await expect(page.getByRole('alert')).toHaveText(label);
    else await expect(page.getByRole('heading', { name: label })).toBeVisible();
    await expect(detail).toHaveCount(0);
    await expect(catalogue).toHaveCount(0);
    await expect(page.getByText(aurora, { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button')).toHaveCount(0);
  }
  await scenario.selectOption('populated');
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  for (const mode of ['light', 'dark']) {
    await theme.selectOption(mode);
    await expect(page.locator('.ao-ui')).toHaveAttribute('data-ao-theme', mode);
    await first.focus();
    await page.keyboard.press('Tab');
    await expect(second).toBeFocused();
    await page.keyboard.press('Space');
    await expect(second).toHaveAttribute('aria-pressed', 'true');
    await first.focus();
    await page.keyboard.press('Enter');
    await expect(first).toHaveAttribute('aria-pressed', 'true');
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const catalogueBox = await catalogue.boundingBox();
      const detailBox = await detail.boundingBox();
      if (!catalogueBox || !detailBox) throw new Error('Missing request panels');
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

test('AO041 production excludes invented approval catalogue and preserves other views', async ({ page }) => {
  expect(readdirSync('dist')).not.toContain('demo.html');
  const assets = readdirSync('dist/assets').filter(file => file.endsWith('.js'));
  expect(assets.length).toBeGreaterThan(0);
  for (const asset of assets) {
    const contents = readFileSync('dist/assets/' + asset, 'utf8');
    for (const marker of [aurora, brisa, 'example-request-a', banner]) expect(contents).not.toContain(marker);
  }
  await page.goto('/?vista=aprovacoes#/aprovacoes');
  await expect(page.getByText(aurora)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Aprovações em preparação' })).toBeVisible();
  await expect(page.getByRole('heading', { name: heading })).toHaveCount(0);
  for (const search of ['', '?vista=Aprovacoes', '?vista=Aprovações', '?vista=invalid', '?vista=aprovacoes&vista=aprovacoes', '?vista=whiteboard&vista=aprovacoes', '?vista=aprovacoes&vista=projetos', '?vista=aprovacoes&vista=agentes']) {
    await page.goto(origin + '/demo.html' + search + '#/aprovacoes');
    await expect(page.getByRole('combobox', { name: 'Estado', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: heading })).toHaveCount(0);
  }
  await page.goto(origin + '/demo.html?vista=whiteboard');
  await expect(page.getByRole('heading', { name: 'Whiteboard · Projeto Atlas fictício' })).toBeVisible();
  await page.goto(origin + '/demo.html?vista=conhecimento');
  await expect(page.getByRole('heading', { name: 'Conhecimento · demonstração' })).toBeVisible();
  await page.goto(origin + '/demo.html?vista=projetos');
  await expect(page.getByRole('heading', { name: 'Projetos · demonstração' })).toBeVisible();
  await page.goto(origin + '/demo.html?vista=agentes');
  await expect(page.getByRole('heading', { name: 'Agentes · demonstração' })).toBeVisible();
});
