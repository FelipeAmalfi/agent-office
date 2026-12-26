import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

const harness = 'http://127.0.0.1:4174/e2e/harness/app-theme.html';
async function contrast(locator: Locator, part: 'text' | 'border' | 'focus') {
  const ratio = await locator.evaluate((node, part) => {
    const rgb = (color: string) => (color.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    const luminance = (r: number[]) => r.map(v => {
      const s = v / 255;
      return s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4;
    }).reduce((a, v, i) => a + v * [.2126, .7152, .0722][i], 0);
    const style = getComputedStyle(node);
    let background: Element | null = part === 'focus' ? node.parentElement : node;
    while (background && getComputedStyle(background).backgroundColor === 'rgba(0, 0, 0, 0)') background = background.parentElement;
    if (!background) throw new Error('No opaque background');
    const a = luminance(rgb(part === 'focus' ? style.outlineColor : part === 'border' ? style.borderColor : style.color));
    const b = luminance(rgb(getComputedStyle(background).backgroundColor));
    if (part === 'focus' && Number.parseFloat(style.outlineWidth) < 2) throw new Error('Focus outline missing');
    return (Math.max(a,b) + .05) / (Math.min(a,b) + .05);
  }, part);
  expect(ratio).toBeGreaterThanOrEqual(part === 'text' ? 4.5 : 3);
}
async function widths(page: Page) {
  const original=page.viewportSize();
  for (const width of [280,360,700,1040,1440]) {
    await page.setViewportSize({width,height:900});
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  if (original) await page.setViewportSize(original);
}
async function keyboardFocus(page: Page, control: Locator) {
  await control.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(control).toBeFocused();
  await contrast(control,'focus');
}
const blocked = [
  ['unavailable','Sessão ainda indisponível','Indisponível'],
  ['unauthenticated','Você não está autenticado','Não autenticada'],
  ['authorization-pending','Autorização pendente','Pendente'],
  ['authorization-denied','Acesso não autorizado','Negada'],
  ['error','Não foi possível verificar a sessão','Erro'],
] as const;
for (const mode of ['light','dark','custom']) {
  test('AO027 B1–B7 session notices and authorized details: '+mode, async ({page},testInfo) => {
    for (const [state,title,badge] of blocked) {
      await page.goto(harness+'?session='+state+'&theme='+mode+'#/sessao');
      const panel=page.getByRole('region',{name:title,exact:true});
      await expect(panel).toHaveClass(/ao-ui-panel/);
      await expect(panel).toHaveAttribute('aria-live','polite');
      await contrast(panel.getByRole('heading',{name:title,exact:true}),'text');
      await contrast(panel.getByText(badge,{exact:true}),'text');
      for (const description of await panel.locator('.ao-ui-description').all()) await contrast(description,'text');
      await expect(panel.getByRole('link',{name:'Ver orçamento'})).toHaveCount(0);
      await widths(page);
    }
    await page.goto(harness+'?session=authorized&theme='+mode+'#/sessao');
    const panel=page.getByRole('region',{name:'Space fictício de demonstração',exact:true});
    await expect(panel).toHaveClass('ao-ui-panel');
    await contrast(panel.getByText('Autorizado',{exact:true}),'text');
    await contrast(panel.getByText('Limite de orçamento',{exact:true}),'text');
    await contrast(panel.locator('dd'),'text');
    const link=panel.getByRole('link',{name:'Ver orçamento',exact:true});
    await contrast(link,'text');
    await keyboardFocus(page,link);
    await widths(page);
    await page.setViewportSize({width:testInfo.project.name === 'mobile' ? 360 : 1440,height:900});
    await page.screenshot({path:testInfo.outputPath('session-'+mode+'.png'),fullPage:true});
  });
  test('AO027 B1–B7 budget native fields and contrast: '+mode, async ({page},testInfo) => {
    await page.goto(harness+'?session=authorized&theme='+mode+'#/orcamento');
    const input=page.getByRole('textbox',{name:'Limite',exact:true});
    const currency=page.getByRole('combobox',{name:'Moeda',exact:true});
    await expect(input).toHaveClass('ao-ui-input');
    await expect(currency).toHaveClass('ao-ui-select');
    await expect(input).toHaveValue('150,00');
    await expect(currency).toHaveValue('BRL');
    for (const control of [currency,input]) {
      await contrast(control,'text');
      await contrast(control,'border');
      await keyboardFocus(page,control);
    }
    await currency.selectOption('USD');
    await expect(input).toHaveValue('150,00');
    const message=page.locator('#budget-draft-message');
    await expect(message).toHaveAttribute('aria-live','polite');
    await contrast(message,'text');
    await contrast(page.locator('#budget-draft-help'),'text');
    await contrast(page.getByText('Não será salvo',{exact:true}),'text');
    await input.fill('10.50');
    await expect(input).toHaveAttribute('aria-invalid','true');
    await contrast(message,'text');
    await contrast(input,'border');
    await input.fill('0');
    await expect(message).toContainText('Zero bloqueia');
    await widths(page);
    await page.setViewportSize({width:testInfo.project.name === 'mobile' ? 360 : 1440,height:900});
    await page.screenshot({path:testInfo.outputPath('budget-'+mode+'.png'),fullPage:true});
  });
  test('AO027 B1–B7 scratch refusal, context and clear: '+mode, async ({page},testInfo) => {
    await page.goto(harness+'?session=authorized&runs=ready&theme='+mode+'#/chat');
    const panel=page.getByRole('region',{name:'Rascunho local',exact:true});
    const context=page.getByRole('region',{name:'Contexto do Space',exact:true});
    const scratch=panel.getByRole('textbox',{name:'Texto do rascunho',exact:true});
    await expect(scratch).toHaveClass('ao-ui-textarea');
    await scratch.fill('linha 1\nlinha 2');
    await expect(scratch).toHaveValue('linha 1\nlinha 2');
    await contrast(scratch,'text');
    await contrast(scratch,'border');
    await keyboardFocus(page,scratch);
    const status=panel.locator('#chat-draft-status');
    await expect(status).toHaveAttribute('aria-live','polite');
    await contrast(status,'text');
    await scratch.fill('😀'.repeat(2001));
    await expect(scratch).toHaveValue('linha 1\nlinha 2');
    await expect(scratch).toHaveAttribute('aria-invalid','true');
    const alert=panel.getByRole('alert');
    await expect(alert).toContainText('alteração não aplicada');
    await contrast(alert,'text');
    await contrast(scratch,'border');
    const clear=panel.getByRole('button',{name:'Limpar rascunho',exact:true});
    await contrast(clear,'text');
    await keyboardFocus(page,clear);
    await clear.click();
    await expect(scratch).toBeFocused();
    await expect(scratch).toHaveValue('');
    await expect(alert).toHaveCount(0);
    await expect(status).toContainText('Rascunho vazio');
    await contrast(panel.getByText('Não será enviado',{exact:true}),'text');
    await expect(context.getByText('Space fictício de demonstração',{exact:true})).toBeVisible();
    await expect(context.locator('dd')).toHaveText(['5','2','3']);
    for (const value of await context.locator('dt, dd, .ao-ui-description').all()) await contrast(value,'text');
    const link=context.getByRole('link',{name:'Ver Mission Control',exact:true});
    await contrast(link,'text');
    await keyboardFocus(page,link);
    await widths(page);
    await page.setViewportSize({width:testInfo.project.name === 'mobile' ? 360 : 1440,height:900});
    await page.screenshot({path:testInfo.outputPath('chat-'+mode+'.png'),fullPage:true});
  });
}
