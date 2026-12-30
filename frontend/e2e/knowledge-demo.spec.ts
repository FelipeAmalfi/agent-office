import { expect, test } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';

const origin = 'http://127.0.0.1:4174';
const url = origin + '/demo.html?vista=conhecimento';
const sampleTexts = [
  'Guia da biblioteca Aurora fictícia', 'Revisão 2', 'Documento local inventado',
  'Amostra de atualização', 'Capítulo fictício 1, seção 2',
  'A biblioteca de exemplo agrupa livros por assunto.',
];

test('AO036 source preview is isolated, accessible, themed and responsive without API effects', async ({ page }) => {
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
  await expect(page.getByRole('heading', { level: 1, name: 'Conhecimento · demonstração' })).toBeVisible();
  await expect(page.getByText('Prévia local — fontes fictícias; sem busca ou acesso real.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Catálogo de fontes' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Detalhe de referência fictícia' })).toBeVisible();
  await expect(page.getByText('Conhecimento informa; memória sugere; propostas não autorizam ações.')).toBeVisible();
  for (const text of sampleTexts) await expect(page.getByText(text, { exact: true })).toBeVisible();
  await expect(page.getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('link')).toHaveCount(0);
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(page.getByRole('combobox')).toHaveCount(2);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie])).toEqual([0, 0, '']);
  const scenario = page.getByRole('combobox', { name: 'Cenário da prévia' });
  const theme = page.getByRole('combobox', { name: 'Tema da prévia' });
  await scenario.focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('heading', { name: 'Nenhuma fonte fictícia' })).toBeVisible();
  for (const text of sampleTexts) await expect(page.getByText(text, { exact: true })).toHaveCount(0);
  await page.keyboard.press('Tab');
  await expect(theme).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.ao-ui')).toHaveAttribute('data-ao-theme', 'dark');
  await expect(page.getByRole('heading', { name: 'Nenhuma fonte fictícia' })).toBeVisible();
  await scenario.focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('alert')).toContainText('Prévia indisponível');
  for (const text of sampleTexts) await expect(page.getByText(text, { exact: true })).toHaveCount(0);
  await page.keyboard.press('Home');
  for (const text of sampleTexts) await expect(page.getByText(text, { exact: true })).toBeVisible();
  for (const mode of ['light', 'dark']) {
    await theme.selectOption(mode);
    await expect(page.locator('.ao-ui')).toHaveAttribute('data-ao-theme', mode);
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
  }
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie])).toEqual([0, 0, '']);
  expect(unexpected).toEqual([]);
  expect(errors).toEqual([]);
});

test('AO036 production bundle excludes the preview and retains Biblioteca placeholder', async ({ page }) => {
  expect(readdirSync('dist')).not.toContain('demo.html');
  const assets = readdirSync('dist/assets').filter(file => file.endsWith('.js'));
  expect(assets.length).toBeGreaterThan(0);
  for (const asset of assets) {
    expect(readFileSync('dist/assets/' + asset, 'utf8')).not.toContain(sampleTexts[0]);
  }
  await page.goto('/?vista=conhecimento#/conhecimento');
  await expect(page.getByRole('heading', { name: 'Biblioteca em preparação' })).toBeVisible();
  await expect(page.getByText(sampleTexts[0])).toHaveCount(0);
});

test('AO036 exact singleton selector preserves existing default and Whiteboard', async ({ page }) => {
  for (const search of ['', '?vista=invalid', '?vista=conhecimento&vista=conhecimento', '?vista=whiteboard&vista=conhecimento', '?vista=conhecimento&vista=whiteboard']) {
    await page.goto(origin + '/demo.html' + search + '#/conhecimento');
    await expect(page.getByRole('heading', { name: 'Biblioteca em preparação' })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Estado', exact: true })).toBeVisible();
    await expect(page.getByText(sampleTexts[0])).toHaveCount(0);
  }
  await page.goto(origin + '/demo.html?vista=whiteboard#/whiteboard');
  await expect(page.getByRole('heading', { name: 'Whiteboard · Projeto Atlas fictício' })).toBeVisible();
  await expect(page.getByText(sampleTexts[0])).toHaveCount(0);
});
