import { expect, test } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';

const url = 'http://127.0.0.1:4174/demo.html?vista=whiteboard';
const origin = 'http://127.0.0.1:4174';

test('AO035 preview is read-only, accessible, themed and responsive without API effects', async ({ page }) => {
  const unexpected: string[] = [];
  const errors: string[] = [];
  page.on('request', request => {
    const target = new URL(request.url());
    if (target.origin !== origin || request.method() !== 'GET' ||
      ['xhr', 'fetch', 'eventsource', 'ping'].includes(request.resourceType()) ||
      target.pathname.startsWith('/api/')) unexpected.push(request.resourceType());
  });
  page.on('websocket', socket => {
    if (new URL(socket.url()).host !== new URL(origin).host) unexpected.push('websocket');
  });
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(url);
  await expect(page.getByRole('heading', { level: 1, name: 'Whiteboard · Projeto Atlas fictício' })).toBeVisible();
  await expect(page.getByText('Prévia local — dados fictícios; sem editar ou executar.')).toBeVisible();
  const flow = page.getByRole('list', { name: 'Fluxo de planejamento' });
  await expect(flow.getByRole('listitem')).toHaveText(['Definir objetivo', 'Organizar requisitos', 'Documentar decisões']);
  await expect(page.getByRole('button')).toHaveCount(0);
  const description = page.getByRole('region', { name: 'Descrição' });
  const markdown = page.getByRole('region', { name: 'Prévia de especificação Markdown' });
  await expect(description.getByText('Revisão 3', { exact: true })).toBeVisible();
  await expect(markdown.getByText('Versão de origem: Revisão 3', { exact: true })).toBeVisible();
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  const scenario = page.getByRole('combobox', { name: 'Cenário da prévia' });
  const theme = page.getByRole('combobox', { name: 'Tema da prévia' });
  await scenario.focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('heading', { name: 'Nenhum fluxo fictício' })).toBeVisible();
  await expect(flow).toHaveCount(0);
  await expect(description).toHaveCount(0);
  await expect(markdown).toHaveCount(0);
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('alert')).toContainText('Prévia indisponível');
  await expect(page.getByText('Revisão 3')).toHaveCount(0);
  await expect(description).toHaveCount(0);
  await expect(markdown).toHaveCount(0);
  await page.keyboard.press('Home');
  await expect(flow).toBeVisible();
  await expect(description.getByText('Revisão 3', { exact: true })).toBeVisible();
  await expect(markdown.getByText('Versão de origem: Revisão 3', { exact: true })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(theme).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.ao-ui')).toHaveAttribute('data-ao-theme', 'dark');
  await expect(description.getByText('Revisão 3', { exact: true })).toBeVisible();
  await expect(markdown.getByText('Versão de origem: Revisão 3', { exact: true })).toBeVisible();
  await expect(flow.getByRole('listitem')).toHaveText(['Definir objetivo', 'Organizar requisitos', 'Documentar decisões']);
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie])).toEqual([0, 0, '']);
  expect(unexpected).toEqual([]);
  expect(errors).toEqual([]);
});

test('AO035 production build excludes the preview and retains existing Whiteboard placeholder', async ({ page }) => {
  const dist = readdirSync('dist');
  expect(dist).not.toContain('demo.html');
  const assets = readdirSync('dist/assets').filter(file => file.endsWith('.js'));
  expect(assets.length).toBeGreaterThan(0);
  for (const asset of assets) {
    const contents = readFileSync('dist/assets/' + asset, 'utf8');
    for (const marker of ['Projeto Atlas fictício', 'atlas-example', 'atlas-step-objective', 'atlas-question-categories', 'Prévia de especificação Markdown', 'Comparação ilustrativa de revisões', 'atlas-step-summary', 'Versão seguinte: Revisão 4']) {
      expect(contents).not.toContain(marker);
    }
  }
  await page.goto('/?vista=whiteboard#/whiteboard');
  await expect(page.getByRole('heading', { name: 'Whiteboard em preparação' })).toBeVisible();
  await expect(page.getByText('Prévia local — dados fictícios; sem editar ou executar.')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Prévia de especificação Markdown' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Comparação ilustrativa de revisões' })).toHaveCount(0);
  for (const [view, title] of [
    ['conhecimento', 'Conhecimento · demonstração'],
    ['projetos', 'Projetos · demonstração'],
    ['agentes', 'Agentes · demonstração'],
    ['aprovacoes', 'Aprovações · demonstração'],
    ['configuracoes', 'Configurações · demonstração'],
  ]) {
    await page.goto(origin + '/demo.html?vista=' + view);
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Prévia de especificação Markdown' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Comparação ilustrativa de revisões' })).toHaveCount(0);
  }
});

test('AO035 invalid or repeated demo query leaves the original viewer unchanged', async ({ page }) => {
  for (const search of ['vista=invalid', 'vista=whiteboard&vista=whiteboard']) {
    await page.goto(origin + '/demo.html?' + search + '#/whiteboard');
    await expect(page.getByRole('heading', { name: 'Whiteboard em preparação' })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Estado', exact: true })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Cenário da prévia' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Comparação ilustrativa de revisões' })).toHaveCount(0);
  }
});

test('AO044 Markdown preview is literal ordered text only, responsive and isolated', async ({ page }) => {
  const unexpected: string[] = [];
  const errors: string[] = [];
  page.on('request', request => {
    const target = new URL(request.url());
    if (target.origin !== origin || request.method() !== 'GET' ||
      ['xhr', 'fetch', 'eventsource', 'ping'].includes(request.resourceType()) ||
      target.pathname.startsWith('/api/')) unexpected.push(request.resourceType());
  });
  page.on('websocket', socket => {
    if (new URL(socket.url()).host !== new URL(origin).host) unexpected.push('websocket');
  });
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(url);
  const panel = page.getByRole('region', { name: 'Prévia de especificação Markdown' });
  const boundary = 'Amostra fictícia, não aprovada, somente leitura.';
  const lines = [
    boundary,
    '# Projeto Atlas fictício',
    'Fonte ilustrativa: atlas-example',
    'Versão de origem: Revisão 3',
    '## Objetivo',
    'Planejamento de uma biblioteca de livros fictícia: organizar as ideias antes de detalhar o projeto.',
    '## Etapas',
    '1. atlas-step-objective — Definir objetivo',
    '2. atlas-step-requirements — Organizar requisitos',
    '3. atlas-step-decisions — Documentar decisões',
    '## Pendências',
    '- atlas-question-categories — Quais categorias de livros serão incluídas no exemplo?',
  ];
  await expect(panel.locator('p')).toHaveText(lines);
  await expect(page.getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('link')).toHaveCount(0);
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(page.getByRole('combobox')).toHaveCount(2);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie])).toEqual([0, 0, '']);
  const scenario = page.getByRole('combobox', { name: 'Cenário da prévia' });
  const theme = page.getByRole('combobox', { name: 'Tema da prévia' });
  for (const mode of ['light', 'dark']) {
    await theme.selectOption(mode);
    await expect(page.locator('.ao-ui')).toHaveAttribute('data-ao-theme', mode);
    await scenario.focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('heading', { name: 'Nenhum fluxo fictício' })).toBeVisible();
    await expect(panel).toHaveCount(0);
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('alert')).toContainText('Prévia indisponível');
    await expect(panel).toHaveCount(0);
    await expect(page.getByText('Fonte ilustrativa: atlas-example')).toHaveCount(0);
    await page.keyboard.press('Home');
    await expect(panel.locator('p')).toHaveText(lines);
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const panelBox = await panel.boundingBox();
      if (!panelBox) throw new Error('Missing Markdown panel');
      const paragraphs = await panel.locator('p').all();
      for (const paragraph of paragraphs) {
        const box = await paragraph.boundingBox();
        if (!box) throw new Error('Missing Markdown line');
        expect(box.x + box.width).toBeLessThanOrEqual(panelBox.x + panelBox.width);
      }
    }
  }
  expect(page.url()).toBe(url);
  await page.reload();
  await expect(panel.locator('p')).toHaveText(lines);
  await expect(page.locator('.ao-ui')).toHaveAttribute('data-ao-theme', 'light');
  expect(page.url()).toBe(url);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie])).toEqual([0, 0, '']);
  expect(unexpected).toEqual([]);
  expect(errors).toEqual([]);
});

test('AO047 comparison is literal, ordered, accessible and isolated in both themes and viewport sizes', async ({ page }) => {
  const unexpected: string[] = [];
  const errors: string[] = [];
  page.on('request', request => {
    const target = new URL(request.url());
    if (target.origin !== origin || request.method() !== 'GET' ||
      ['xhr', 'fetch', 'eventsource', 'ping'].includes(request.resourceType()) ||
      target.pathname.startsWith('/api/')) unexpected.push(request.resourceType());
  });
  page.on('websocket', socket => {
    if (new URL(socket.url()).host !== new URL(origin).host) unexpected.push('websocket');
  });
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(url);
  const comparison = page.getByRole('region', { name: 'Comparação ilustrativa de revisões' });
  const markdown = page.getByRole('region', { name: 'Prévia de especificação Markdown' });
  const description = page.getByRole('region', { name: 'Descrição' });
  const flow = page.getByRole('list', { name: 'Fluxo de planejamento' });
  const lines = [
    'Duas revisões fictícias, não aprovadas; não representa histórico real.',
    'Fonte ilustrativa: atlas-example',
    'Versão anterior: Revisão 3',
    'Versão seguinte: Revisão 4',
    'Objetivo anterior: Planejamento de uma biblioteca de livros fictícia: organizar as ideias antes de detalhar o projeto.',
    'Objetivo seguinte: Organizar as ideias da biblioteca fictícia e registrar sua revisão documental.',
    'Etapa removida: atlas-step-decisions — Documentar decisões',
    'Etapa alterada: atlas-step-objective — Definir objetivo → Refinar objetivo',
    'Etapa adicionada: atlas-step-summary — Registrar resumo',
    'Ordem relativa anterior: atlas-step-objective, atlas-step-requirements',
    'Ordem relativa seguinte: atlas-step-requirements, atlas-step-objective',
    'Pendência anterior: atlas-question-categories — Quais categorias de livros serão incluídas no exemplo? (Etapa: Não informada)',
    'Pendência seguinte: atlas-question-categories — Quais categorias de livros serão incluídas no exemplo? (Etapa: atlas-step-requirements)',
  ];
  await expect(comparison.locator('p')).toHaveText(lines);
  await expect(comparison.getByText('Somente leitura', { exact: true })).toBeVisible();
  await expect(comparison.locator('p > *')).toHaveCount(0);
  await expect(markdown.getByText('Versão de origem: Revisão 3', { exact: true })).toBeVisible();
  await expect(description.getByText('Revisão 3', { exact: true })).toBeVisible();
  await expect(flow.getByRole('listitem')).toHaveText(['Definir objetivo', 'Organizar requisitos', 'Documentar decisões']);
  const comparisonBox = await comparison.boundingBox();
  const markdownBox = await markdown.boundingBox();
  if (!comparisonBox || !markdownBox) throw new Error('Missing documentary panels');
  expect(comparisonBox.y).toBeGreaterThanOrEqual(markdownBox.y + markdownBox.height);
  await expect(page.getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('link')).toHaveCount(0);
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(page.getByRole('combobox')).toHaveCount(2);
  const scenario = page.getByRole('combobox', { name: 'Cenário da prévia' });
  const theme = page.getByRole('combobox', { name: 'Tema da prévia' });
  for (const mode of ['light', 'dark']) {
    await theme.selectOption(mode);
    await expect(page.locator('.ao-ui')).toHaveAttribute('data-ao-theme', mode);
    await scenario.focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('heading', { name: 'Nenhum fluxo fictício' })).toBeVisible();
    await expect(comparison).toHaveCount(0);
    await expect(markdown).toHaveCount(0);
    await expect(description).toHaveCount(0);
    await expect(flow).toHaveCount(0);
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('alert')).toContainText('Prévia indisponível');
    await expect(comparison).toHaveCount(0);
    await expect(markdown).toHaveCount(0);
    await expect(description).toHaveCount(0);
    await expect(flow).toHaveCount(0);
    for (const line of lines) await expect(page.getByText(line, { exact: true })).toHaveCount(0);
    await page.keyboard.press('Home');
    await expect(comparison.locator('p')).toHaveText(lines);
    await expect(markdown.getByText('Versão de origem: Revisão 3', { exact: true })).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(theme).toBeFocused();
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const panelBox = await comparison.boundingBox();
      if (!panelBox) throw new Error('Missing comparison panel');
      for (const paragraph of await comparison.locator('p').all()) {
        const box = await paragraph.boundingBox();
        if (!box) throw new Error('Missing comparison line');
        expect(box.x + box.width).toBeLessThanOrEqual(panelBox.x + panelBox.width);
      }
    }
  }
  expect(page.url()).toBe(url);
  await page.reload();
  await expect(comparison.locator('p')).toHaveText(lines);
  await expect(page.locator('.ao-ui')).toHaveAttribute('data-ao-theme', 'light');
  expect(page.url()).toBe(url);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie])).toEqual([0, 0, '']);
  expect(unexpected).toEqual([]);
  expect(errors).toEqual([]);
});
