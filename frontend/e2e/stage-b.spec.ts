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
  for (const width of [280,360,700,1040,1440]) {
    await page.setViewportSize({width,height:900});
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
}
test('AO027 B1–B7 migrated session, budget and scratch preserve native behavior and contrast', async ({page},testInfo) => {
  for (const mode of ['light','dark','custom']) {
    await page.goto(harness+'?session=authorized&theme='+mode+'#/sessao');
    await expect(page.getByRole('region',{name:'Space fictício de demonstração'})).toHaveClass('ao-ui-panel');
    await contrast(page.getByRole('link',{name:'Ver orçamento'}),'text');
    await widths(page);
    await page.getByRole('link',{name:'Ver orçamento'}).click();
    const input=page.getByLabel('Limite');
    await expect(input).toHaveClass('ao-ui-input');
    await expect(input).toHaveValue('150,00');
    await contrast(input,'text');
    await contrast(input,'border');
    await input.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(input).toBeFocused();
    await contrast(input,'focus');
    await input.fill('10.50');
    await expect(input).toHaveAttribute('aria-invalid','true');
    await contrast(page.locator('#budget-draft-message'),'text');
    await contrast(input,'border');
    await input.fill('0');
    await expect(page.locator('#budget-draft-message')).toContainText('Zero bloqueia');
    await widths(page);
    await page.screenshot({path:testInfo.outputPath('budget-'+mode+'.png'),fullPage:true});
    await page.goto(harness+'?session=authorized&theme='+mode+'#/chat');
    const scratch=page.getByLabel('Texto do rascunho');
    await expect(scratch).toHaveClass('ao-ui-textarea');
    await scratch.fill('linha 1\nlinha 2');
    await expect(scratch).toHaveValue('linha 1\nlinha 2');
    await contrast(scratch,'text');
    await contrast(scratch,'border');
    await scratch.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(scratch).toBeFocused();
    await contrast(scratch,'focus');
    await page.getByRole('button',{name:'Limpar rascunho'}).click();
    await expect(scratch).toBeFocused();
    await expect(scratch).toHaveValue('');
    await widths(page);
    await page.screenshot({path:testInfo.outputPath('chat-'+mode+'.png'),fullPage:true});
  }
});
