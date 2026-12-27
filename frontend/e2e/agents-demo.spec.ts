import { expect, test } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';

const origin = 'http://127.0.0.1:4174';
const url = origin + '/demo.html?vista=agentes';
const heading = 'Agentes · demonstração';
const aurora = 'Agente Aurora (exemplo)';
const brisa = 'Agente Brisa (exemplo)';
const banner = 'Prévia local — agentes fictícios; sem configuração, execução ou acesso real.';

test('AO040 local agent catalogue selection, responsive theme and isolation', async ({ page }) => {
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
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie])).toEqual([0, 0, '']);
  const first = page.getByRole('button', { name: `Selecionar ${aurora} — agente 1 de 2` });
  const second = page.getByRole('button', { name: `Selecionar ${brisa} — agente 2 de 2` });
  const detail = page.getByRole('region', { name: 'Detalhe do agente fictício' });
  const catalogue = page.getByRole('region', { name: 'Catálogo de agentes' });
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
  await expect(detail.getByText('Catálogo de categorias inventadas.')).toBeVisible();
  await expect(detail.getByText('Não informado')).toBeVisible();
  await expect(detail.getByText('Agrupamento de referências fictícias.')).toHaveCount(0);
  await scenario.selectOption('duplicates');
  await expect(catalogue.getByText('Organização de referências', { exact: true })).toHaveCount(2);
  await expect(catalogue.getByText('Exemplo de perfil para documentação.', { exact: true })).toHaveCount(2);
  const duplicate = page.getByRole('button', { name: `Selecionar ${aurora} — agente 2 de 2` });
  await duplicate.click();
  await expect(duplicate).toHaveAttribute('aria-pressed', 'true');
  await expect(first).toHaveAttribute('aria-pressed', 'false');
  await expect(detail.getByText('Ordenação de verbetes ilustrativos.')).toBeVisible();
  await expect(detail.getByText('Glossário de outro acervo inventado.')).toBeVisible();
  await expect(detail.getByText('Vocabulário de uma biblioteca inventada.')).toHaveCount(0);
  for (const [value, label] of [
    ['loading', 'Carregando prévia local'],
    ['empty', 'Nenhum agente fictício'],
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
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const catalogueBox = await catalogue.boundingBox();
      const detailBox = await detail.boundingBox();
      if (!catalogueBox || !detailBox) throw new Error('Missing agent panels');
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

test('AO040 production excludes invented agent catalogue and preserves other views', async ({ page }) => {
  expect(readdirSync('dist')).not.toContain('demo.html');
  const assets = readdirSync('dist/assets').filter(file => file.endsWith('.js'));
  expect(assets.length).toBeGreaterThan(0);
  for (const asset of assets) {
    const contents = readFileSync('dist/assets/' + asset, 'utf8');
    for (const marker of [aurora, brisa, 'example-agent-a', banner]) expect(contents).not.toContain(marker);
  }
  await page.goto('/?vista=agentes#/agentes');
  await expect(page.getByText(aurora)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Agentes em preparação' })).toBeVisible();
  await expect(page.getByRole('heading', { name: heading })).toHaveCount(0);
  for (const search of ['', '?vista=Agentes', '?vista=invalid', '?vista=agentes&vista=agentes', '?vista=whiteboard&vista=agentes', '?vista=agentes&vista=projetos']) {
    await page.goto(origin + '/demo.html' + search + '#/agentes');
    await expect(page.getByRole('combobox', { name: 'Estado', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: heading })).toHaveCount(0);
  }
  await page.goto(origin + '/demo.html?vista=whiteboard');
  await expect(page.getByRole('heading', { name: 'Whiteboard · Projeto Atlas fictício' })).toBeVisible();
  await page.goto(origin + '/demo.html?vista=conhecimento');
  await expect(page.getByRole('heading', { name: 'Conhecimento · demonstração' })).toBeVisible();
  await page.goto(origin + '/demo.html?vista=projetos');
  await expect(page.getByRole('heading', { name: 'Projetos · demonstração' })).toBeVisible();
});
