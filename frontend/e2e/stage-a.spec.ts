import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
const dev = 'http://127.0.0.1:4174/e2e/harness/app-theme.html';
const routes = [
  ['/','Mesa de prioridades'], ['/feed','Feed'], ['/chat','Chat'], ['/agentes','Agentes'],
  ['/whiteboard','Whiteboard'], ['/specs','Especificações'], ['/projetos','Projetos'],
  ['/execucoes','Mission Control'], ['/aprovacoes','Aprovações'], ['/conhecimento','Biblioteca'],
  ['/configuracoes','Configurações gerais'], ['/sessao','Sessão e Space'], ['/orcamento','Orçamento'],
] as const;

async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}
async function expectFocusContrast(page: Page) {
  const cta=page.getByRole('link',{name:'Explorar escritório'});
  await cta.focus();
  // Native keyboard navigation makes the CTA's focus indicator visible.
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(cta).toBeFocused();
  const measure=await cta.evaluate(node=>{
    const parse=(color:string)=>(color.match(/[\d.]+/g)??[]).slice(0,3).map(Number);
    const lum=(rgb:number[])=>rgb.map(v=>{const s=v/255;return s<=.04045?s/12.92:((s+.055)/1.055)**2.4;}).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
    const style=getComputedStyle(node);
    const parent=node.closest('.welcome');
    if(!parent) throw new Error('CTA container missing');
    const a=lum(parse(style.outlineColor)),b=lum(parse(getComputedStyle(parent).backgroundColor));
    return {contrast:(Math.max(a,b)+.05)/(Math.min(a,b)+.05),width:Number.parseFloat(style.outlineWidth),offset:Number.parseFloat(style.outlineOffset)};
  });
  expect(measure.width).toBeGreaterThanOrEqual(2);
  expect(measure.offset).toBeGreaterThanOrEqual(2);
  expect(measure.contrast).toBeGreaterThanOrEqual(3);
}
async function contrastOfMigratedShell(page: Page) {
  const failed = await page.evaluate(() => {
    function color(value: string) {
      const nums = value.match(/[\d.]+/g)?.map(Number) ?? [];
      return [nums[0] ?? 0, nums[1] ?? 0, nums[2] ?? 0, nums[3] ?? 1];
    }
    function background(node: Element | null): number[] {
      if (!node) return [255,255,255,1];
      const c = color(getComputedStyle(node).backgroundColor);
      if (c[3] === 1) return c;
      const parent = background(node.parentElement);
      return c.slice(0,3).map((value,index) => value*c[3]+parent[index]*(1-c[3])).concat(1);
    }
    function linear(value: number) { const s=value/255; return s<=.04045?s/12.92:((s+.055)/1.055)**2.4; }
    function luminance(rgb: number[]) { return rgb.slice(0,3).reduce((sum,v,i)=>sum+linear(v)*[.2126,.7152,.0722][i],0); }
    const selectors = '.rail-link,.rail-footer,.sidebar-link,.sidebar h2,.page-heading h1,.page-heading p,.breadcrumb,.connection__label,.connection__detail,.welcome .ao-ui-heading,.welcome .ao-ui-description,.welcome .ao-ui-button,.home-grid .ao-ui-heading,.home-grid .ao-ui-description,.home-grid .ao-ui-link';
    return [...document.querySelectorAll(selectors)].filter(node=>(node as HTMLElement).getClientRects().length>0).filter(node=>{
      const style=getComputedStyle(node);
      const a=luminance(color(style.color)),b=luminance(background(node));
      const minimum=Number.parseFloat(style.fontSize)>=24||(Number.parseFloat(style.fontSize)>=18.66&&Number.parseInt(style.fontWeight)>=700)?3:4.5;
      return (Math.max(a,b)+.05)/(Math.min(a,b)+.05)<minimum;
    }).map(node=>node.className);
  });
  expect(failed).toEqual([]);
}
test('AO026 A3/A4 actual production shell uses approved brand and preserves all routes', async ({page}, testInfo) => {
  await page.goto('/#/');
  const brand = page.getByRole('link', {name:'Agent Office — início'});
  await expect(brand.locator('svg')).toHaveAttribute('aria-hidden','true');
  await expect(brand.locator('path')).toHaveAttribute('d','M100 38 L167 151 H33 Z');
  await expect(page.locator('.ao-ui').first()).toHaveAttribute('data-ao-theme','light');
  await expect(page.getByRole('region',{name:'Nenhuma prioridade carregada'})).toHaveClass('ao-ui-empty');
  for (const width of [280,360,700,701,1040,1041,1440]) {
    await page.setViewportSize({width,height:900});
    await noOverflow(page);
    if (width === 360) {
      await contrastOfMigratedShell(page);
      await page.screenshot({path:testInfo.outputPath('home-mobile-migrated.png'),fullPage:true});
    }
  }
  await contrastOfMigratedShell(page);
  await expectFocusContrast(page);
  await page.screenshot({path:testInfo.outputPath('home-migrated.png'),fullPage:true});
  for (const [path,label] of routes) {
    await page.goto('/#'+path);
    await expect(page.getByRole('heading',{level:1,name:label,exact:true})).toBeVisible();
    await expect(page).toHaveTitle(label+' | Agent Office');
    await noOverflow(page);
  }
  await page.goto('/#/unknown');
  await expect(page.getByRole('region',{name:'Endereço não encontrado'})).toHaveClass('ao-ui-empty');
  await page.getByRole('link',{name:'Voltar para Hoje'}).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading',{level:1,name:'Mesa de prioridades'})).toBeFocused();
  await page.getByRole('link',{name:'Ir para o conteúdo'}).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading',{level:1,name:'Mesa de prioridades'})).toBeFocused();
  await expect(page.getByText('Modo local')).toBeVisible();
  await expect(page.getByText('Modo demonstração.')).toHaveCount(0);
});
test('AO026 A2 explicit dark/custom startup preview only migrated shell/Home, invalid has no shell', async ({page},testInfo)=>{
  const observed:string[]=[];
  page.on('request',request=>{if(request.method()!=='GET'||['xhr','fetch','eventsource','ping'].includes(request.resourceType()))observed.push(request.resourceType());});
  for(const [mode,theme,primary] of [['dark','dark','#97BBFF'],['custom','light','#194DAB']] as const) {
    await page.goto(dev+'?theme='+mode+'#/');
    await expect(page.locator('.ao-ui').first()).toHaveAttribute('data-ao-theme',theme);
    await expect(page.getByRole('heading',{name:'Organize, acompanhe e construa.'})).toBeVisible();
    expect(await page.locator('.ao-ui').first().evaluate(el=>getComputedStyle(el).getPropertyValue('--ao-ui-primary').trim())).toBe(primary);
    for(const width of [280,360,700,1040,1440]) { await page.setViewportSize({width,height:900}); await noOverflow(page); }
    await contrastOfMigratedShell(page);
    await expectFocusContrast(page);
    await page.screenshot({path:testInfo.outputPath('home-'+mode+'-synthetic.png'),fullPage:true});
  }
  for (const rejected of ['invalid','invisible-focus']) {
    await page.goto(dev+'?theme='+rejected+'#/');
    await expect(page.getByRole('alert')).toContainText('Configuração visual inválida');
    await expect(page.getByRole('main')).toHaveCount(0);
    await expect(page.getByRole('navigation')).toHaveCount(0);
  }
  expect(observed).toEqual([]);
  expect(await page.evaluate(()=>[localStorage.length,sessionStorage.length,document.cookie])).toEqual([0,0,'']);
});
