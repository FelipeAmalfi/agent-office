import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
const gallery = 'http://127.0.0.1:4174/e2e/harness/design-system.html';
function watch(page: Page) {
  const effects: string[] = [];
  page.on('request', request => {
    if(request.method() !== 'GET' || new URL(request.url()).origin !== 'http://127.0.0.1:4174' || ['xhr','fetch','eventsource','ping'].includes(request.resourceType())) effects.push(request.resourceType());
  });
  page.on('websocket', socket=>{if(new URL(socket.url()).origin!=='ws://127.0.0.1:4174') effects.push('websocket');});
  page.on('pageerror',()=>effects.push('pageerror'));
  return effects;
}
async function expectNoStorage(page: Page) {
  expect(await page.evaluate(()=>[localStorage.length,sessionStorage.length,document.cookie])).toEqual([0,0,'']);
  expect(await page.evaluate(async()=> (await indexedDB.databases()).length)).toBe(0);
}
test('AO020 G1/G2/G4/G6 actual states, icons, brand, labels, responsive layout and computed contrast',async({page},testInfo)=>{
  const effects=watch(page);
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto(gallery);
  await expect(page.getByRole('heading',{name:'Galeria de componentes'})).toBeVisible();
  await expect(page.getByRole('region',{name:'Sem itens'})).toBeVisible();
  await expect(page.getByRole('alert')).toHaveText('Erro recuperável de exemplo');
  await expect(page.getByRole('status').filter({hasText:'Carregando exemplo'})).toHaveAttribute('aria-live','polite');
  await expect(page.getByTestId('icon-gallery').locator('svg')).toHaveCount(9);
  for(const name of ['Ícone Agent Office','Marca clara','Marca escura','Agent Office']) await expect(page.getByRole('img',{name,exact:true})).toBeVisible();
  await expect(page.getByRole('textbox',{name:'Valor'})).toHaveAccessibleDescription('Informe um número.');
  await expect(page.getByRole('textbox',{name:'Texto inválido'})).toHaveAccessibleDescription('Erro de exemplo.');
  await expect(page.getByRole('textbox',{name:'Texto inválido'})).toHaveAttribute('aria-invalid','true');
  await expect(page.getByRole('textbox',{name:'Campo desativado'})).toBeDisabled();
  await page.getByRole('textbox',{name:'Valor'}).fill('42');
  await expect(page.getByRole('textbox',{name:'Valor'})).toHaveValue('42');
  await page.getByRole('combobox',{name:'Cor'}).selectOption('white');
  await expect(page.getByRole('combobox',{name:'Cor'})).toHaveValue('white');
  const measure=()=>page.evaluate(()=>{
    function rgb(value:string){const values=value.match(/[\d.]+/g)?.map(Number)??[];if(values.length<3)throw new Error('Unexpected computed color');return values;}
    function lum(value:string){const [r,g,b]=rgb(value).slice(0,3).map(v=>{const s=v/255;return s<=.04045?s/12.92:((s+.055)/1.055)**2.4;});return .2126*r+.7152*g+.0722*b;}
    function ratio(a:string,b:string){const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
    function background(node:Element|null):string {if(!node)throw new Error('No opaque gallery background');const color=getComputedStyle(node).backgroundColor;return (rgb(color)[3]??1)===0?background(node.parentElement):color;}
    const text=Array.from(document.querySelectorAll('h1,.ao-ui-heading,.ao-ui-eyebrow,.ao-ui-description,.ao-ui-badge,.ao-ui-button:enabled,.ao-ui-link,.ao-ui-label,.ao-ui-help,.ao-ui-error,.ao-ui-feedback,.ao-ui-input:enabled,.ao-ui-select:enabled,.ao-ui-textarea:enabled,.ao-ui-facts dt,.ao-ui-facts dd,.ao-ui-brand-dark p'));
    const badText=text.filter(node=>{const s=getComputedStyle(node),size=Number.parseFloat(s.fontSize),weight=Number.parseInt(s.fontWeight);return ratio(s.color,background(node))<(size>=24||(size>=18.66&&weight>=700)?3:4.5);}).map(node=>node.className);
    const controls=Array.from(document.querySelectorAll('.ao-ui-input:enabled,.ao-ui-select:enabled,.ao-ui-textarea:enabled,.ao-ui-button--quiet:enabled'));
    return {badText,badControls:controls.filter(node=>ratio(getComputedStyle(node).borderTopColor,background(node.parentElement))<3).map(node=>node.className),checked:text.length};
  });
  for(const mode of ['light','dark']){
    const contrast=await measure();
    expect(contrast.checked).toBeGreaterThan(25);
    expect(contrast.badText).toEqual([]);expect(contrast.badControls).toEqual([]);
    expect(await page.locator('.ao-ui').first().getAttribute('data-ao-theme')).toBe(mode);
    expect(await page.locator('.ao-ui').last().getAttribute('data-ao-theme')).toBe(mode==='light'?'dark':'light');
    if(mode==='light') await page.getByRole('button',{name:'Alternar tema escuro'}).click();
  }
  // Same class outside opted-in scope must not inherit the UI border or font.
  expect(await page.evaluate(()=>{const el=document.createElement('button');el.className='ao-ui-button ao-ui-button--primary';document.body.append(el);const scoped=getComputedStyle(document.querySelector('.ao-ui-button') as Element);const different=getComputedStyle(el).backgroundColor!==scoped.backgroundColor;el.remove();return different;})).toBe(true);
  for(const mode of ['dark','light']){
    expect(await page.locator('.ao-ui').first().getAttribute('data-ao-theme')).toBe(mode);
    for(const width of [280,360,700,1040]){await page.setViewportSize({width,height:800});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}
    await page.screenshot({path:testInfo.outputPath('gallery-'+mode+'-synthetic.png'),fullPage:true});
    if(mode==='dark') await page.getByRole('button',{name:'Alternar tema escuro'}).click();
  }

  expect(effects).toEqual([]);await expectNoStorage(page);
});
test('AO020 G3 native keyboard, focus indicator and default button never submit',async({page})=>{
  await page.goto(gallery);await page.keyboard.press('Tab');const button=page.getByRole('button',{name:'Primário'});await expect(button).toBeFocused();
  const measureFocus=()=>button.evaluate(node=>{
    const s=getComputedStyle(node),rgb=(v:string)=>(v.match(/[\d.]+/g)??[]).slice(0,3).map(Number);
    const lum=(v:string)=>rgb(v).map(x=>{const a=x/255;return a<=.04045?a/12.92:((a+.055)/1.055)**2.4;}).reduce((sum,x,i)=>sum+x*[.2126,.7152,.0722][i],0);
    const panel=node.closest('.ao-ui-panel');if(!panel)throw new Error('No panel');
    const a=lum(s.outlineColor),b=lum(getComputedStyle(panel).backgroundColor);
    return {width:Number.parseFloat(s.outlineWidth),offset:Number.parseFloat(s.outlineOffset),contrast:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)};
  });
  const checkFocus=async()=>{
    const focus=await measureFocus();
    expect(focus.width).toBeGreaterThanOrEqual(2);expect(focus.offset).toBeGreaterThanOrEqual(2);expect(focus.contrast).toBeGreaterThanOrEqual(3);
  };
  await checkFocus();
  await page.keyboard.press('Enter');await page.keyboard.press('Space');
  await expect(page.getByRole('status').filter({hasText:'Ações:'})).toHaveText('Ações: 2; envios: 0');
  for(const name of ['Secundário','Texto','Envio local']){await page.keyboard.press('Tab');await expect(page.getByRole('button',{name,exact:true})).toBeFocused();}
  await page.keyboard.press('Enter');await expect(page.getByRole('status').filter({hasText:'Ações:'})).toHaveText('Ações: 2; envios: 1');
  await page.getByRole('button',{name:'Alternar tema escuro'}).click();
  await button.focus();
  await page.keyboard.press('Tab');await page.keyboard.press('Shift+Tab');
  await expect(button).toBeFocused();
  await checkFocus();
});
test('AO026 production build includes approved DS but never the isolated gallery',async({page})=>{
  const all=await readdir('dist',{recursive:true});
  expect(all.some(file=>/gallery|harness|demo/i.test(file))).toBe(false);
  const assets=all.filter(file=>/\.(?:js|css|html)$/.test(file));expect(assets.length).toBeGreaterThan(0);
  const compiled = (await Promise.all(assets.map(file => readFile(join('dist',file),'utf8')))).join('\n');
  expect(compiled).toContain('ao-ui-panel');
  expect(compiled).toContain('data-ao-theme');
  expect(compiled).toContain('M100 38 L167 151 H33 Z');
  expect(compiled).not.toMatch(/Galeria de componentes|AO-020 · demonstração|Evidência fictícia|demo-run-|Harness sintético AO026/);
  await page.goto('/e2e/harness/design-system.html');
  await expect(page.getByRole('heading',{level:1,name:'Mesa de prioridades'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Galeria de componentes'})).toHaveCount(0);await expectNoStorage(page);
});
